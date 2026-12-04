import { Router, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { Quiz } from '../models/Quiz.js';
import { Teacher } from '../models/Teacher.js';
import { alixLoadBalancer, LoadBalancerStrategy } from '../services/loadBalancer.js';
import { resolvePlatformAiGatewayConfig } from '../services/aiConfigHelper.js';
import { getHealingStatus, syncAndHealModels } from '../services/modelAutoHealer.js';
import { getN8nDeliveryLogs, getN8nSettings } from '../services/n8nBridge.js';

const router = Router();
const JWT_SECRET = process.env.JWT_SECRET || 'alix-edtech-secret-jwt-key-2026';

/**
 * Verifies inbound n8n automation requests using X-ALIX-N8N-Secret header (or Bearer query/token)
 * OR a valid Platform Admin JWT.
 */
async function requireN8nOrAdminAuth(req: Request, res: Response): Promise<boolean> {
  const settings = await getN8nSettings();
  const providedSecret =
    String(req.headers['x-alix-n8n-secret'] || req.query.secret || '').trim();

  if (settings.secretToken && providedSecret && providedSecret === settings.secretToken) {
    return true;
  }

  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    try {
      const decoded = jwt.verify(authHeader.split(' ')[1], JWT_SECRET) as { id: string };
      const teacher = await Teacher.findById(decoded.id);
      if (teacher && teacher.role === 'admin') return true;
    } catch {}
  }

  res.status(401).json({
    success: false,
    error: 'Unauthorized n8n automation call. Provide a valid X-ALIX-N8N-Secret header.',
  });
  return false;
}

// ─── GET /api/n8n/health ───────────────────────────────────────────────────────
router.get('/health', async (req: Request, res: Response) => {
  if (!(await requireN8nOrAdminAuth(req, res))) return;

  const gatewayCfg = await resolvePlatformAiGatewayConfig();
  const telemetry = alixLoadBalancer.getTelemetry(gatewayCfg.keys);

  return res.json({
    success: true,
    databaseConnected: mongoose.connection.readyState === 1,
    loadBalancer: telemetry,
    autoHealer: getHealingStatus(),
    recentWebhookDeliveries: getN8nDeliveryLogs().slice(0, 10),
  });
});

// ─── POST /api/n8n/sync-models ─────────────────────────────────────────────────
// Called by n8n Cron/Schedule workflows to inspect & auto-heal deprecated AI models
router.post('/sync-models', async (req: Request, res: Response) => {
  if (!(await requireN8nOrAdminAuth(req, res))) return;

  try {
    const result = await syncAndHealModels('n8n');
    const gatewayCfg = await resolvePlatformAiGatewayConfig();
    return res.json({
      success: true,
      ...result,
      telemetry: alixLoadBalancer.getTelemetry(gatewayCfg.keys),
    });
  } catch (err: any) {
    return res.status(502).json({
      success: false,
      error: err?.message || 'Failed to sync live model registry.',
    });
  }
});

// ─── POST /api/n8n/heal-node ───────────────────────────────────────────────────
// Allows an n8n remediation workflow to hot-swap a node, reset circuits, or switch LB strategy
router.post('/heal-node', async (req: Request, res: Response) => {
  if (!(await requireN8nOrAdminAuth(req, res))) return;

  const { deadModel, newModel, resetCircuits, flushCache, strategy } = req.body || {};
  let replaced = false;

  if (deadModel && newModel) {
    replaced = alixLoadBalancer.replaceCatalogModel(String(deadModel), String(newModel));
  }
  if (strategy) {
    alixLoadBalancer.setConfig({ strategy: String(strategy) as LoadBalancerStrategy });
  }
  if (resetCircuits) {
    alixLoadBalancer.resetCircuits(Boolean(flushCache));
  }

  const gatewayCfg = await resolvePlatformAiGatewayConfig();
  return res.json({
    success: true,
    replaced,
    telemetry: alixLoadBalancer.getTelemetry(gatewayCfg.keys),
  });
});

// ─── POST /api/n8n/generate-quiz ───────────────────────────────────────────────
// Enables n8n workflows (e.g. Google Drive upload -> ALIX) to synthesize & save quizzes directly
router.post('/generate-quiz', async (req: Request, res: Response) => {
  if (!(await requireN8nOrAdminAuth(req, res))) return;

  try {
    const {
      teacherEmail,
      topic = 'Active Learning Check',
      subject = 'General',
      level = 'Undergraduate',
      questionCount = 4,
      difficulty = 'medium',
      materialText = '',
      saveToLibrary = true,
    } = req.body || {};

    let teacherId: mongoose.Types.ObjectId | undefined;
    if (teacherEmail) {
      const teacher = await Teacher.findOne({ email: String(teacherEmail).toLowerCase().trim() });
      if (teacher) teacherId = teacher._id;
    }

    const adminUser =
      (await Teacher.findOne({ role: 'admin' })) || (await Teacher.findOne());
    if (!adminUser) {
      return res.status(400).json({ success: false, error: 'No educator account found to attribute quiz.' });
    }

    // Reuse local /api/ai/generate pipeline via internal loopback call using admin JWT
    const token = jwt.sign(
      { id: adminUser._id, email: adminUser.email, role: 'admin' },
      JWT_SECRET,
      { expiresIn: '5m' }
    );

    const port = Number(process.env.PORT || process.env.ALIX_PORT_REALTIME || 3001);
    const aiRes = await fetch(`http://127.0.0.1:${port}/api/ai/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        mode: materialText && String(materialText).trim() ? 'material' : 'topic',
        topic,
        subject,
        level,
        questionCount,
        difficulty,
        materialText,
      }),
    });

    const aiData: any = await aiRes.json();
    if (!aiRes.ok || !aiData?.quiz) {
      return res.status(502).json({ success: false, error: aiData?.error || 'Quiz synthesis failed.' });
    }

    let savedQuiz = null;
    if (saveToLibrary) {
      savedQuiz = new Quiz({
        teacherId: teacherId || adminUser._id,
        title: aiData.quiz.title,
        subject: aiData.quiz.subject || subject,
        description: aiData.quiz.description || '',
        questions: aiData.quiz.questions || [],
        isPublished: true,
      });
      await savedQuiz.save();
    }

    return res.json({
      success: true,
      modelUsed: aiData.modelUsed,
      quiz: savedQuiz || aiData.quiz,
      savedQuizId: savedQuiz?._id || null,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'n8n quiz automation failed.' });
  }
});

export default router;
