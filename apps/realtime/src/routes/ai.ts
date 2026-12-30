import { Router, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { SystemConfig } from '../models/SystemConfig.js';
import { Teacher } from '../models/Teacher.js';
import { extractDocumentContent, detectMaterialKind } from '../services/documentExtractor.js';
import { resolvePlatformAiGatewayConfig } from '../services/aiConfigHelper.js';
import { alixLoadBalancer, formatBrandModelName } from '../services/loadBalancer.js';
import { syncAndHealModels } from '../services/modelAutoHealer.js';
import { dispatchN8nEvent } from '../services/n8nBridge.js';
import { PLATFORM_ADMIN_EMAIL, sendAiAccessRequestEmail } from '../services/mailer.js';

const router = Router();
const JWT_SECRET = process.env.JWT_SECRET || 'alix-edtech-secret-jwt-key-2026';

async function verifyAiEntitlement(req: Request, hasCustomKey: boolean): Promise<{ authorized: boolean; teacherId?: string }> {
  if (hasCustomKey) {
    return { authorized: true };
  }
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return { authorized: false };
  }
  try {
    const decoded = jwt.verify(authHeader.split(' ')[1], JWT_SECRET) as { id: string };
    const teacher = await Teacher.findById(decoded.id);
    if (teacher && (teacher.role === 'admin' || teacher.aiEnabled)) {
      return { authorized: true, teacherId: String(teacher._id) };
    }
  } catch {
    return { authorized: false };
  }
  return { authorized: false };
}

/**
 * Ensures full-document coverage for long uploaded PDFs/slides by sampling
 * beginning, early-middle, late-middle, and ending segments instead of blindly
 * cutting off after the first few pages.
 */
function prepareMaterialContext(rawText: string, maxChars = 24000): {
  excerpt: string;
  coveragePercent: number;
  wasCondensed: boolean;
} {
  const clean = rawText.trim();
  if (clean.length <= maxChars) {
    return { excerpt: clean, coveragePercent: 100, wasCondensed: false };
  }

  const chunkLen = Math.floor(maxChars / 4) - 80;
  const totalLen = clean.length;
  const segments = [
    { label: 'Section 1 (Start)', start: 0 },
    { label: 'Section 2 (Early-Mid)', start: Math.floor(totalLen * 0.28) },
    { label: 'Section 3 (Late-Mid)', start: Math.floor(totalLen * 0.56) },
    { label: 'Section 4 (End)', start: Math.max(0, totalLen - chunkLen) },
  ];

  const excerpt = segments
    .map((seg) => `[... ${seg.label} ...]\n${clean.slice(seg.start, seg.start + chunkLen).trim()}`)
    .join('\n\n');

  const coveragePercent = Math.min(100, Math.round(((chunkLen * 4) / totalLen) * 100));
  return { excerpt, coveragePercent, wasCondensed: true };
}

/**
 * Extracts and parses a JSON object from LLM output, resilient to markdown code
 * fences, leading commentary, and minor trailing commas.
 */
function extractJsonFromText(rawContent: string): any {
  let cleaned = rawContent.trim();

  // Strip ```json ... ``` fences if present
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  }

  // Locate first '{' and matching last '}'
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }

  try {
    return JSON.parse(cleaned);
  } catch {
    // Attempt cleanup of trailing commas before closing braces/brackets
    const repaired = cleaned.replace(/,\s*([}\]])/g, '$1');
    return JSON.parse(repaired);
  }
}

/**
 * Deterministically shuffles answer choices so the correct answer is evenly
 * distributed across A/B/C/D instead of clustering at index 0.
 */
function balanceOptionOrder(
  opts: string[],
  correctIdx: number,
  correctIndices: number[],
  seed: number
): { options: string[]; correctIndex: number; correctIndices: number[] } {
  if (opts.length <= 2) {
    return { options: opts, correctIndex: correctIdx, correctIndices };
  }

  const tagged = opts.map((text, idx) => ({
    text,
    isPrimary: idx === correctIdx,
    isCorrect: correctIndices.includes(idx),
  }));

  // Simple seeded Fisher-Yates shuffle
  let state = (seed + 1337) >>> 0;
  for (let i = tagged.length - 1; i > 0; i--) {
    state = (state * 1664525 + 1013904223) >>> 0;
    const j = state % (i + 1);
    const tmp = tagged[i];
    tagged[i] = tagged[j];
    tagged[j] = tmp;
  }

  const nextCorrectIndex = Math.max(0, tagged.findIndex((t) => t.isPrimary));
  const nextCorrectIndices = tagged
    .map((t, i) => (t.isCorrect ? i : -1))
    .filter((i) => i !== -1);

  return {
    options: tagged.map((t) => t.text),
    correctIndex: nextCorrectIndex,
    correctIndices: nextCorrectIndices.length > 0 ? nextCorrectIndices : [nextCorrectIndex],
  };
}

function sanitizeQuestions(rawQuestions: any[], seedBase: number) {
  return rawQuestions
    .filter((q) => q && typeof q.text === 'string' && q.text.trim().length > 4)
    .map((q: any, idx: number) => {
      const type =
        q.type === 'true_false'
          ? 'true_false'
          : q.type === 'multi_select'
          ? 'multi_select'
          : 'multiple_choice';

      let rawOpts: string[] = Array.isArray(q.options)
        ? q.options.map((o: any) => String(o || '').trim()).filter(Boolean)
        : [];

      if (type === 'true_false') {
        rawOpts = ['True', 'False'];
      } else {
        // Deduplicate identical options and pad to 4 if needed
        rawOpts = Array.from(new Set(rawOpts)).slice(0, 4);
        while (rawOpts.length < 4) {
          rawOpts.push(`Alternative ${rawOpts.length + 1}`);
        }
      }

      let correctIdx =
        typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex < rawOpts.length
          ? q.correctIndex
          : 0;

      // Also handle string answers like "B" or exact matching text if model gave wrong numeric index
      if (typeof q.correctAnswer === 'string' && q.correctAnswer.trim()) {
        const letterIdx = ['A', 'B', 'C', 'D'].indexOf(q.correctAnswer.trim().toUpperCase());
        if (letterIdx >= 0 && letterIdx < rawOpts.length) {
          correctIdx = letterIdx;
        } else {
          const textMatch = rawOpts.findIndex(
            (o) => o.toLowerCase() === q.correctAnswer.trim().toLowerCase()
          );
          if (textMatch >= 0) correctIdx = textMatch;
        }
      }

      let correctIndices = Array.isArray(q.correctIndices)
        ? q.correctIndices.filter(
            (i: any) => typeof i === 'number' && i >= 0 && i < rawOpts.length
          )
        : [correctIdx];

      if (correctIndices.length === 0) correctIndices = [correctIdx];
      if (type !== 'multi_select') {
        correctIndices = [correctIdx];
      }

      const balanced =
        type === 'true_false'
          ? { options: rawOpts, correctIndex: correctIdx, correctIndices }
          : balanceOptionOrder(rawOpts, correctIdx, correctIndices, seedBase + idx * 31);

      return {
        id: `q-${Date.now()}-${idx + 1}`,
        type,
        text: q.text.trim(),
        timeLimit: Number(q.timeLimit) || (type === 'true_false' ? 20 : 30),
        points: Number(q.points) || 1000,
        options: balanced.options,
        correctIndex: balanced.correctIndex,
        correctIndices: balanced.correctIndices,
        explanation: typeof q.explanation === 'string' ? q.explanation.trim() : '',
      };
    });
}

/**
 * Material-grounded fallback generator used ONLY if all live AI keys/models fail.
 * Extracts actual definitions and factual statements from the uploaded text rather
 * than producing generic boilerplate.
 */
function generateGroundedHeuristicQuiz(
  topic: string,
  subject: string,
  materialText?: string,
  count: number = 4
) {
  const cleanTopic = topic || (materialText ? 'Uploaded Study Material' : 'Active Learning Concept');
  const cleanSubject = subject || 'General Education';

  if (materialText && materialText.trim().length > 60) {
    const sentences = materialText
      .replace(/\[(?:Page|Slide|Sheet)[^\]]*\]/g, ' ')
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter((s) => s.length >= 45 && s.length <= 240 && /[a-zA-Z]{4,}/.test(s));

    const definitions = sentences.filter((s) =>
      /\b(?:is defined as|refers to|means|consists of|enables|uses|provides|requires)\b/i.test(s)
    );
    const pool = definitions.length >= count ? definitions : sentences;

    if (pool.length >= 2) {
      const questions = [];
      for (let i = 0; i < Math.min(count, pool.length); i++) {
        const fact = pool[i];
        const distractor1 = pool[(i + 1) % pool.length];
        const distractor2 = pool[(i + 2) % pool.length];
        const snippet = fact.length > 130 ? `${fact.slice(0, 127)}...` : fact;
        const d1 = distractor1 !== fact ? distractor1.slice(0, 110) : 'None of the stated mechanisms apply.';
        const d2 = distractor2 !== fact && distractor2 !== distractor1
          ? distractor2.slice(0, 110)
          : 'It operates independently without system constraints.';

        if (i % 3 === 1) {
          questions.push({
            id: `q-ground-${i + 1}`,
            type: 'true_false',
            text: `According to the provided material: "${snippet}" — Is this statement accurate?`,
            timeLimit: 20,
            points: 1000,
            options: ['True', 'False'],
            correctIndex: 0,
            correctIndices: [0],
            explanation: `Directly stated in uploaded source material: ${fact}`,
          });
        } else {
          const subjectCue = fact.split(/\b(?:is|are|refers|means|uses|enables)\b/i)[0]?.trim();
          const promptStem =
            subjectCue && subjectCue.length > 4 && subjectCue.length < 70
              ? `Based on the study material, which statement accurately describes "${subjectCue}"?`
              : `Which of the following statements is directly supported by the uploaded study material?`;

          const balanced = balanceOptionOrder(
            [
              fact.slice(0, 130),
              d1,
              d2,
              'It contradicts the foundational premise described in the source text.',
            ],
            0,
            [0],
            i * 19 + fact.length
          );

          questions.push({
            id: `q-ground-${i + 1}`,
            type: 'multiple_choice',
            text: promptStem,
            timeLimit: 30,
            points: 1000,
            options: balanced.options,
            correctIndex: balanced.correctIndex,
            correctIndices: balanced.correctIndices,
            explanation: `Grounded in uploaded material: ${fact}`,
          });
        }
      }

      if (questions.length > 0) {
        return {
          title: `${cleanTopic} • Material Assessment`,
          subject: cleanSubject,
          description: `Material-grounded assessment extracted from uploaded study notes.`,
          questions: questions.slice(0, count),
        };
      }
    }
  }

  const defaultQuestions = [
    {
      id: `q-ai-1`,
      type: 'multiple_choice',
      text: `What is the fundamental objective and core principle of ${cleanTopic}?`,
      timeLimit: 30,
      points: 1000,
      options: [
        `To establish consistent operational rules while preserving system invariants`,
        `To bypass input validation and discard state consistency`,
        `To enforce unconditional sequential blocking across unrelated modules`,
        `To eliminate fault boundaries without telemetry`,
      ],
      correctIndex: 0,
      correctIndices: [0],
      explanation: `Option A captures the core principle while eliminating anti-patterns.`,
    },
    {
      id: `q-ai-2`,
      type: 'true_false',
      text: `True or False: Effective application of ${cleanTopic} requires verifying boundary conditions before finalizing outcomes.`,
      timeLimit: 20,
      points: 1000,
      options: ['True', 'False'],
      correctIndex: 0,
      correctIndices: [0],
      explanation: `Boundary conditions determine edge-case correctness.`,
    },
    {
      id: `q-ai-3`,
      type: 'multi_select',
      text: `Which practices improve reliability when working with ${cleanTopic}?`,
      timeLimit: 30,
      points: 1000,
      options: [
        `Validating boundary inputs and constraints`,
        `Designing predictable failure recovery paths`,
        `Ignoring edge cases under load`,
        `Monitoring performance metrics and anomalies`,
      ],
      correctIndex: 0,
      correctIndices: [0, 1, 3],
      explanation: `Validation, recovery, and observability are essential; ignoring edge cases causes failures.`,
    },
    {
      id: `q-ai-4`,
      type: 'multiple_choice',
      text: `When analyzing tradeoffs in ${cleanTopic}, which failure mode is most critical to mitigate?`,
      timeLimit: 30,
      points: 1000,
      options: [
        `Unbounded latency amplification and state divergence`,
        `Deterministic execution under valid constraints`,
        `Predictable resource utilization`,
        `Accurate diagnostic logging`,
      ],
      correctIndex: 0,
      correctIndices: [0],
      explanation: `Latency amplification and state divergence represent core reliability risks.`,
    },
  ];

  return {
    title: `${cleanTopic} • AI Assessment`,
    subject: cleanSubject,
    description: `Active learning quiz focusing on conceptual mastery and common misconceptions.`,
    questions: defaultQuestions.slice(0, Math.max(1, count)),
  };
}

// ─── GET /api/ai/entitlement ────────────────────────────────────────────────
// Real-time entitlement check for educator AI Studio access
router.get('/entitlement', async (req: Request, res: Response) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authorization token required' });
    }
    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, JWT_SECRET) as { id: string; role?: string };
    const teacher = await Teacher.findById(decoded.id).select('-passwordHash');
    if (!teacher) {
      return res.status(404).json({ error: 'Teacher not found' });
    }
    const aiEnabled = teacher.role === 'admin' ? true : Boolean(teacher.aiEnabled);
    return res.json({
      success: true,
      role: teacher.role,
      aiEnabled,
      aiRequestStatus: teacher.aiRequestStatus || 'none',
      aiRequestedAt: teacher.aiRequestedAt || null,
      adminEmail: PLATFORM_ADMIN_EMAIL,
      email: teacher.email,
      name: teacher.name,
    });
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session token' });
  }
});

// ─── POST /api/ai/request-access ────────────────────────────────────────────
// Faculty requests Enterprise AI Quiz Studio license; notifies Platform Admin (rkalixadmin@gmail.com)
router.post('/request-access', async (req: Request, res: Response) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Please sign in to request AI access.' });
    }
    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, JWT_SECRET) as { id: string };
    const teacher = await Teacher.findById(decoded.id);
    if (!teacher) {
      return res.status(404).json({ error: 'Educator profile not found.' });
    }

    if (teacher.role === 'admin' || teacher.aiEnabled) {
      return res.json({
        success: true,
        alreadyEnabled: true,
        aiEnabled: true,
        aiRequestStatus: 'approved',
        message: 'AI Quiz Studio is already active on your account!',
      });
    }

    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : '';

    teacher.aiRequestStatus = 'pending';
    teacher.aiRequestedAt = new Date();
    teacher.aiRequestNote = note;
    await teacher.save();

    const emailSent = await sendAiAccessRequestEmail({
      facultyName: teacher.name,
      facultyEmail: teacher.email,
      institution: teacher.institution,
      department: teacher.department,
      note,
    });

    return res.json({
      success: true,
      emailSent,
      adminEmail: PLATFORM_ADMIN_EMAIL,
      aiRequestStatus: 'pending',
      aiRequestedAt: teacher.aiRequestedAt,
      message: `Your AI license request has been sent to the Platform Administrator (${PLATFORM_ADMIN_EMAIL}).`,
    });
  } catch (err: any) {
    console.error('[AI Request Access Error]:', err);
    return res.status(500).json({ error: 'Failed to submit AI license request. Please try again.' });
  }
});

// ─── POST /api/ai/extract-document ──────────────────────────────────────────
// Parses PDF, DOCX, PPTX, XLSX, CSV, TXT, and Markdown files into clean text
router.post('/extract-document', async (req: Request, res: Response) => {
  try {
    const { authorized } = await verifyAiEntitlement(req, false);
    if (!authorized) {
      return res.status(403).json({
        success: false,
        error: 'Enterprise AI License required to extract study materials.',
      });
    }

    const { fileName, base64Content } = req.body || {};
    if (!fileName || !base64Content || typeof base64Content !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'fileName and base64Content are required.',
      });
    }

    const extracted = await extractDocumentContent(String(fileName), base64Content);

    return res.json({
      success: true,
      ...extracted,
    });
  } catch (err: any) {
    console.error('[ALIX Document Extract Error]:', err);
    return res.status(400).json({
      success: false,
      error: err?.message || 'Unable to parse uploaded document. Please verify the file is not password-protected or corrupted.',
    });
  }
});

// ─── POST /api/ai/generate ──────────────────────────────────────────────────

router.post('/generate', async (req: Request, res: Response) => {
  const {
    mode = 'topic', // 'topic' | 'material'
    topic = '',
    subject = '',
    level = 'Undergraduate',
    questionCount = 4,
    difficulty = 'medium',
    materialText = '',
    apiKey: userApiKey,
    bypassCache = false,
  } = req.body;

  // 1. Entitlement Check
  const { authorized } = await verifyAiEntitlement(req, Boolean(userApiKey));
  if (!authorized) {
    return res.status(403).json({
      success: false,
      error: `🔒 AI Quiz Studio is a Premium feature. Your instructor account has not been activated by the Platform Administrator. Please request access or contact ${PLATFORM_ADMIN_EMAIL} to enable your Enterprise AI License.`,
    });
  }

  // 2. Resolve Key Pool & Load Balancer Config
  const gatewayCfg = await resolvePlatformAiGatewayConfig();
  const rawKeys = userApiKey
    ? [String(userApiKey).trim()]
    : gatewayCfg.keys.map((k) => k.key);

  const count = Math.min(15, Math.max(1, Number(questionCount) || 4));
  const cleanMaterial = String(materialText || '').trim();
  const isMaterialMode = mode === 'material' && cleanMaterial.length > 0;
  const materialKind = isMaterialMode ? detectMaterialKind(cleanMaterial) : 'lecture_notes';
  const contextInfo = isMaterialMode
    ? prepareMaterialContext(cleanMaterial, 24000)
    : { excerpt: '', coveragePercent: 100, wasCondensed: false };

  // 3. Cache Check (unless user explicitly clicked Regenerate / bypassCache)
  const cacheKey = alixLoadBalancer.buildCacheKey({
    mode: isMaterialMode ? 'material' : 'topic',
    materialKind,
    topic: String(topic).trim().toLowerCase(),
    subject: String(subject).trim().toLowerCase(),
    level,
    count,
    difficulty,
    materialHash: isMaterialMode ? contextInfo.excerpt.slice(0, 4000) + contextInfo.excerpt.length : '',
  });

  if (!bypassCache) {
    const cached = alixLoadBalancer.getCached<any>(cacheKey);
    if (cached) {
      return res.json({
        ...cached,
        loadBalancer: {
          ...cached.loadBalancer,
          fromCache: true,
          nodeId: alixLoadBalancer.getNodeId(),
          strategy: alixLoadBalancer.getStrategy(),
        },
      });
    }
  }

  if (rawKeys.length === 0) {
    console.log('[ALIX AI] Notice: No API keys configured. Using grounded heuristic generator.');
    const heuristicQuiz = generateGroundedHeuristicQuiz(topic, subject, cleanMaterial, count);
    return res.json({
      success: true,
      modelUsed: 'ALIX Pedagogical Engine',
      quiz: heuristicQuiz,
      loadBalancer: {
        nodeId: alixLoadBalancer.getNodeId(),
        strategy: alixLoadBalancer.getStrategy(),
        fromCache: false,
        attempts: 0,
      },
      notice: 'Generated with ALIX Pedagogical Engine. Configure platform AI key in Admin Portal for neural synthesis.',
    });
  }

  // 4. Construct High-Precision Pedagogical Prompt
  const systemPrompt = `You are an elite university exam architect and pedagogical expert for "ALIX by RKGlobal EdTech".
Your mission is to produce factually accurate, strictly verified classroom assessment questions.

STRICT ACCURACY & QUALITY RULES:
1. Grounding: Every question, numeric value, formula, definition, and correct answer MUST be factually verified. When source material is provided, NEVER invent facts outside or contradicting the source material.
2. Formats: Mix "multiple_choice" (4 distinct options, 1 correct), "true_false" (options strictly ["True", "False"]), and occasionally "multi_select" (4 distinct options, 2-3 correct indices).
3. Distractor Quality: Wrong options must represent realistic student misconceptions (cognitive traps), similar in length and specificity to the right answer — avoid obvious giveaways like "All of the above" or absurdly short wrong answers.
4. Answer Verification: Double-check that "correctIndex" (0-based) points to the genuinely correct option in "options", and for "multi_select" that "correctIndices" lists all correct 0-based indices.
5. Output ONLY raw valid JSON matching this schema (no markdown fences, no commentary):
{
  "title": "Short descriptive quiz title (max 55 chars)",
  "subject": "${subject || 'Academic Subject'}",
  "description": "One concise sentence summarizing the tested concepts",
  "questions": [
    {
      "id": "q-1",
      "type": "multiple_choice" | "true_false" | "multi_select",
      "text": "Clear, unambiguous question prompt",
      "timeLimit": 20 | 30 | 45,
      "points": 1000,
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "correctIndices": [0],
      "explanation": "Core principle + why the main wrong option is a common misconception"
    }
  ]
}`;

  let userPrompt = '';
  if (isMaterialMode && materialKind === 'question_bank') {
    userPrompt = `The uploaded document appears to contain existing questions or a worksheet.
Task: Accurately EXTRACT up to ${count} complete questions directly from the text below, preserving their exact meaning, options, and verified correct answers.
- If an answer key is present, match it strictly. If missing, solve carefully and verify the right answer.
- Target Academic Level: ${level} | Difficulty focus: ${difficulty}
- Generate a concise pedagogical explanation for each question.

Uploaded Material:
"""
${contextInfo.excerpt}
"""`;
  } else if (isMaterialMode) {
    userPrompt = `Generate ${count} high-accuracy quiz questions STRICTLY grounded in the uploaded learning material below.
- Distribute questions across the key concepts present in the text (not just the first paragraph).
- Target Academic Level: ${level}
- Difficulty: ${difficulty}
- Include specific terminology, rules, formulas, or relationships explicitly found in the material.
- In "explanation", state the core principle from the material and why a student might fall for the distractor trap.

Uploaded Material (${contextInfo.coveragePercent}% coverage):
"""
${contextInfo.excerpt}
"""`;
  } else {
    userPrompt = `Generate ${count} high-accuracy, conceptually rigorous quiz questions on the topic below.
Topic: "${topic || 'Distributed Consensus & Fault Tolerance'}"
Subject / Discipline: "${subject || 'Computer Science'}"
Target Academic Level: ${level}
Difficulty: ${difficulty}
Ensure every question tests genuine understanding, includes realistic cognitive-trap distractors, and provides a clear explanation.`;
  }

  // 5. Execute via Load Balancer (Coalesced across concurrent identical requests)
  const runLoadBalancedGeneration = async () => {
    const startTime = Date.now();
    const overallBudgetMs = 45000; // Stay well within Render/browser HTTP proxy timeout

    const candidateModels = alixLoadBalancer.selectModelCandidates(
      gatewayCfg.primaryModel,
      gatewayCfg.fallbackModel
    );
    const candidateKeys = alixLoadBalancer.selectKeyCandidates(rawKeys);

    // Build balanced (model, key) routing pairs across up to top 6 attempts
    const dispatchPlan: Array<{ model: string; apiKey: string }> = [];
    for (let mIdx = 0; mIdx < candidateModels.length && dispatchPlan.length < 6; mIdx++) {
      const apiKey = candidateKeys[mIdx % candidateKeys.length];
      dispatchPlan.push({ model: candidateModels[mIdx], apiKey });
    }

    let lastError: any = null;
    let attempts = 0;

    for (const step of dispatchPlan) {
      if (Date.now() - startTime > overallBudgetMs) {
        console.warn('[ALIX AI LB] Overall latency budget reached, switching to grounded fallback.');
        break;
      }

      attempts += 1;
      const attemptStart = Date.now();
      alixLoadBalancer.beginAttempt(step.model, step.apiKey);

      const callModel = async (useJsonResponseFormat: boolean) => {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 16000);

        try {
          const payload: Record<string, any> = {
            model: step.model,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            temperature: isMaterialMode ? 0.35 : 0.55,
          };

          if (useJsonResponseFormat) {
            payload.response_format = { type: 'json_object' };
          }

          const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${step.apiKey}`,
              'HTTP-Referer': 'https://alix-alp.vercel.app',
              'X-Title': 'ALIX by RKGlobal EdTech',
            },
            body: JSON.stringify(payload),
            signal: controller.signal,
          });
          clearTimeout(timeoutId);
          return resp;
        } catch (err) {
          clearTimeout(timeoutId);
          throw err;
        }
      };

      try {
        console.log(
          `[ALIX AI LB] Dispatch #${attempts} (${alixLoadBalancer.getStrategy()}) -> model=${step.model}`
        );

        const preferJsonMode = alixLoadBalancer.supportsJsonObject(step.model);
        let openRouterRes = await callModel(preferJsonMode);

        // If provider rejected response_format with 400, immediately retry same node without response_format
        if (!openRouterRes.ok && openRouterRes.status === 400 && preferJsonMode) {
          const errPreview = await openRouterRes.text();
          if (/response_format|json_object|unsupported/i.test(errPreview)) {
            console.log(`[ALIX AI LB] Retrying ${step.model} without response_format constraint...`);
            openRouterRes = await callModel(false);
          } else {
            const msg = `HTTP 400: ${errPreview.slice(0, 140)}`;
            alixLoadBalancer.recordFailure(step.model, step.apiKey, 400, msg);
            lastError = new Error(msg);
            continue;
          }
        }

        if (!openRouterRes.ok) {
          const errorText = await openRouterRes.text();
          const msg = `HTTP ${openRouterRes.status}: ${errorText.slice(0, 140)}`;
          console.warn(`[ALIX AI LB] Node ${step.model} failed: ${msg}`);
          alixLoadBalancer.recordFailure(step.model, step.apiKey, openRouterRes.status, msg);

          // Self-Healing trigger: If model was deprecated or 404 on OpenRouter, heal catalog + notify n8n
          if (
            openRouterRes.status === 404 ||
            /deprecated|no longer available|no provider serves/i.test(errorText)
          ) {
            dispatchN8nEvent('ai.model_deprecated', {
              modelId: step.model,
              statusCode: openRouterRes.status,
              error: errorText.slice(0, 300),
            }).catch(() => {});
            syncAndHealModels('error', step.model, errorText).catch(() => {});
          } else if (openRouterRes.status === 429 || openRouterRes.status >= 500) {
            dispatchN8nEvent('ai.gateway_failover', {
              failedModel: step.model,
              statusCode: openRouterRes.status,
              attempt: attempts,
            }).catch(() => {});
          }

          lastError = new Error(msg);
          continue;
        }

        const data: any = await openRouterRes.json();
        const rawContent = data?.choices?.[0]?.message?.content;

        if (!rawContent || typeof rawContent !== 'string') {
          alixLoadBalancer.recordFailure(step.model, step.apiKey, 502, 'Empty completion response');
          lastError = new Error('Empty completion response');
          continue;
        }

        const parsedQuiz = extractJsonFromText(rawContent);
        if (!Array.isArray(parsedQuiz?.questions) || parsedQuiz.questions.length === 0) {
          alixLoadBalancer.recordFailure(step.model, step.apiKey, 422, 'Malformed or empty questions JSON');
          lastError = new Error('Model returned empty questions array');
          continue;
        }

        const sanitizedQuestions = sanitizeQuestions(parsedQuiz.questions, Date.now()).slice(0, count);
        if (sanitizedQuestions.length === 0) {
          alixLoadBalancer.recordFailure(step.model, step.apiKey, 422, 'Zero valid questions after validation');
          lastError = new Error('Zero valid questions after validation');
          continue;
        }

        const latencyMs = Date.now() - attemptStart;
        alixLoadBalancer.recordSuccess(step.model, step.apiKey, latencyMs, attempts > 1);

        if (!userApiKey) {
          SystemConfig.findOneAndUpdate(
            { key: 'openrouter_api_key' },
            { status: 'active', lastTestedAt: new Date() }
          ).catch(() => {});
        }

        const responsePayload = {
          success: true,
          modelUsed: formatBrandModelName(step.model),
          extractionMode: isMaterialMode ? materialKind : 'topic_synthesis',
          materialCoverage: contextInfo.coveragePercent,
          quiz: {
            title: parsedQuiz.title || topic || 'AI Generated Assessment',
            subject: parsedQuiz.subject || subject || 'General',
            description: parsedQuiz.description || 'AI curriculum-aligned interactive assessment.',
            questions: sanitizedQuestions,
          },
          loadBalancer: {
            nodeId: alixLoadBalancer.getNodeId(),
            strategy: alixLoadBalancer.getStrategy(),
            attempts,
            failoverUsed: attempts > 1,
            latencyMs: Date.now() - startTime,
            fromCache: false,
          },
        };

        alixLoadBalancer.setCached(cacheKey, responsePayload);

        dispatchN8nEvent('ai.quiz_generated', {
          title: responsePayload.quiz.title,
          subject: responsePayload.quiz.subject,
          questionCount: sanitizedQuestions.length,
          engine: responsePayload.modelUsed,
          latencyMs: responsePayload.loadBalancer.latencyMs,
          failoverUsed: responsePayload.loadBalancer.failoverUsed,
        }).catch(() => {});

        return responsePayload;
      } catch (err: any) {
        const msg = err?.name === 'AbortError' ? 'Request timed out (16s)' : err?.message || 'Unknown error';
        console.warn(`[ALIX AI LB] Exception on ${step.model}:`, msg);
        alixLoadBalancer.recordFailure(step.model, step.apiKey, 504, msg);
        lastError = new Error(msg);
      }
    }

    // All live AI candidates failed -> use material-grounded heuristic fallback
    console.log('[ALIX AI LB] All live candidates exhausted. Serving grounded heuristic quiz.');
    const fallbackQuiz = generateGroundedHeuristicQuiz(topic, subject, cleanMaterial, count);
    return {
      success: true,
      modelUsed: 'ALIX Pedagogical Engine (Adaptive Failover)',
      extractionMode: isMaterialMode ? 'grounded_heuristic' : 'heuristic',
      materialCoverage: contextInfo.coveragePercent,
      quiz: fallbackQuiz,
      loadBalancer: {
        nodeId: alixLoadBalancer.getNodeId(),
        strategy: alixLoadBalancer.getStrategy(),
        attempts,
        failoverUsed: true,
        latencyMs: Date.now() - startTime,
        fromCache: false,
      },
      errorNotice: lastError ? lastError.message : undefined,
    };
  };

  try {
    const result = bypassCache
      ? await runLoadBalancedGeneration()
      : await alixLoadBalancer.coalesce(cacheKey, runLoadBalancedGeneration);

    return res.json(result);
  } catch (err: any) {
    console.error('[ALIX AI Generate Fatal]:', err);
    const fallbackQuiz = generateGroundedHeuristicQuiz(topic, subject, cleanMaterial, count);
    return res.json({
      success: true,
      modelUsed: 'ALIX Pedagogical Engine (Adaptive Failover)',
      quiz: fallbackQuiz,
      errorNotice: err?.message,
    });
  }
});

export default router;
