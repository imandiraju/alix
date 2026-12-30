import { Router, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { Teacher } from '../models/Teacher.js';
import { SystemConfig } from '../models/SystemConfig.js';
import { Quiz } from '../models/Quiz.js';
import { GameSessionModel } from '../models/GameSession.js';
import { alixLoadBalancer, LoadBalancerStrategy, normalizeModelSlug } from '../services/loadBalancer.js';
import { resolvePlatformAiGatewayConfig } from '../services/aiConfigHelper.js';
import { getHealingStatus, syncAndHealModels } from '../services/modelAutoHealer.js';
import {
  ALL_N8N_EVENTS,
  buildN8nWorkflowBlueprint,
  dispatchN8nEvent,
  generateN8nSecret,
  getN8nDeliveryLogs,
  getN8nSettings,
  saveN8nSettings,
} from '../services/n8nBridge.js';
import { PLATFORM_ADMIN_EMAIL, sendAiLicenseApprovedEmail } from '../services/mailer.js';

const router = Router();
const JWT_SECRET = process.env.JWT_SECRET || 'alix-edtech-secret-jwt-key-2026';

function maskSecretKey(key: string): string {
  if (!key || typeof key !== 'string') return '';
  const trimmed = key.trim();
  if (trimmed.length <= 10) return '••••••••';
  const prefix = trimmed.slice(0, 8);
  const suffix = trimmed.slice(-4);
  return `${prefix}••••••••••••${suffix}`;
}

// ─── Middleware: Strict Platform Admin Guard ──────────────────────────────────
// Only users with role === 'admin' (such as rkalixadmin@gmail.com) can access

async function requireAdminUser(req: Request, res: Response) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in as Platform Admin.' });
    return null;
  }
  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { id: string; role?: string };
    const teacher = await Teacher.findById(decoded.id);
    if (!teacher || teacher.role !== 'admin') {
      res.status(403).json({
        error: `Forbidden: Access restricted to Platform Administrators (${PLATFORM_ADMIN_EMAIL}). Teachers do not have administrative privileges.`,
      });
      return null;
    }
    return teacher;
  } catch {
    res.status(401).json({ error: 'Invalid or expired administrator session.' });
    return null;
  }
}

// ─── GET /api/admin/config ────────────────────────────────────────────────────
// Return current AI model settings & masked API key (Admin only)

router.get('/config', async (req: Request, res: Response) => {
  try {
    const admin = await requireAdminUser(req, res);
    if (!admin) return;

    const keyConfig = await SystemConfig.findOne({ key: 'openrouter_api_key' });
    const poolConfig = await SystemConfig.findOne({ key: 'openrouter_api_keys_pool' });
    const gatewayCfg = await resolvePlatformAiGatewayConfig();

    const envConfigured = Boolean(process.env.OPENROUTER_API_KEY || process.env.OPENROUTER_API_KEYS || process.env.AI_API_KEY);
    const dbConfigured = Boolean((keyConfig && keyConfig.value) || (poolConfig && poolConfig.value));

    return res.json({
      success: true,
      config: {
        isConfigured: dbConfigured || envConfigured,
        source: dbConfigured ? 'database' : envConfigured ? 'environment' : 'unconfigured',
        maskedKey: keyConfig?.maskedValue || (envConfigured ? maskSecretKey(process.env.OPENROUTER_API_KEY || '') : ''),
        poolKeyCount: gatewayCfg.keys.length,
        maskedPoolKeys: gatewayCfg.keys.map((k) => ({
          maskedKey: maskSecretKey(k.key),
          source: k.source,
        })),
        lbStrategy: gatewayCfg.lbStrategy,
        maxConcurrentAi: gatewayCfg.maxConcurrentAi,
        status: keyConfig?.status || (envConfigured ? 'active' : 'untested'),
        lastTestedAt: keyConfig?.lastTestedAt || null,
        testDetails: keyConfig?.testDetails || null,
        primaryModel: gatewayCfg.primaryModel,
        fallbackModel: gatewayCfg.fallbackModel,
        updatedBy: keyConfig?.updatedBy || 'Platform Admin',
        updatedAt: keyConfig?.updatedAt || null,
      },
    });
  } catch (err: any) {
    console.error('[Admin Config Get Error]:', err);
    return res.status(500).json({ error: 'Failed to retrieve platform configuration.' });
  }
});

// ─── POST /api/admin/config ───────────────────────────────────────────────────
// Save or update OpenRouter API key and preferred AI models (Admin only)

router.post('/config', async (req: Request, res: Response) => {
  try {
    const admin = await requireAdminUser(req, res);
    if (!admin) return;

    const { openrouterKey, apiKeysPool, primaryModel, fallbackModel, lbStrategy, maxConcurrentAi } = req.body;
    const editorName = `${admin.name} (${admin.email})`;

    // 1. Update OpenRouter API Key if provided
    if (typeof openrouterKey === 'string') {
      const trimmed = openrouterKey.trim();
      if (trimmed.length > 0 && !trimmed.includes('••••')) {
        await SystemConfig.findOneAndUpdate(
          { key: 'openrouter_api_key' },
          {
            key: 'openrouter_api_key',
            value: trimmed,
            maskedValue: maskSecretKey(trimmed),
            category: 'ai',
            description: 'Platform AI Gateway API Key (Multi-tier ALIX AI)',
            status: 'untested',
            updatedBy: editorName,
          },
          { upsert: true, new: true }
        );
      }
    }

    // 1b. Update Multi-Key Load Balancer Pool if provided
    if (typeof apiKeysPool === 'string') {
      const parsedPool = alixLoadBalancer.parseKeyPool(apiKeysPool);
      if (parsedPool.length > 0 || apiKeysPool.trim() === '') {
        await SystemConfig.findOneAndUpdate(
          { key: 'openrouter_api_keys_pool' },
          {
            key: 'openrouter_api_keys_pool',
            value: parsedPool.join('\n'),
            maskedValue: `${parsedPool.length} pooled key(s)`,
            category: 'ai',
            description: 'Load-balanced OpenRouter API Key Pool',
            updatedBy: editorName,
          },
          { upsert: true, new: true }
        );
      }
    }

    // 2. Update Primary Model if provided
    if (primaryModel && typeof primaryModel === 'string') {
      await SystemConfig.findOneAndUpdate(
        { key: 'ai_primary_model' },
        {
          key: 'ai_primary_model',
          value: normalizeModelSlug(primaryModel.trim()),
          category: 'ai',
          description: 'Primary AI model attempted first',
          updatedBy: editorName,
        },
        { upsert: true, new: true }
      );
    }

    // 3. Update Fallback Model if provided
    if (fallbackModel && typeof fallbackModel === 'string') {
      await SystemConfig.findOneAndUpdate(
        { key: 'ai_fallback_model' },
        {
          key: 'ai_fallback_model',
          value: normalizeModelSlug(fallbackModel.trim()),
          category: 'ai',
          description: 'Fallback AI model if primary fails',
          updatedBy: editorName,
        },
        { upsert: true, new: true }
      );
    }

    // 4. Update Load Balancer Strategy & Max Concurrency if provided
    if (lbStrategy && typeof lbStrategy === 'string') {
      await SystemConfig.findOneAndUpdate(
        { key: 'ai_lb_strategy' },
        {
          key: 'ai_lb_strategy',
          value: lbStrategy.trim(),
          category: 'system',
          description: 'ALIX AI Gateway Load Balancing Strategy',
          updatedBy: editorName,
        },
        { upsert: true, new: true }
      );
      alixLoadBalancer.setConfig({ strategy: lbStrategy.trim() as LoadBalancerStrategy });
    }

    if (typeof maxConcurrentAi === 'number' && maxConcurrentAi >= 1 && maxConcurrentAi <= 50) {
      await SystemConfig.findOneAndUpdate(
        { key: 'ai_lb_max_concurrency' },
        {
          key: 'ai_lb_max_concurrency',
          value: String(Math.floor(maxConcurrentAi)),
          category: 'system',
          description: 'Max concurrent AI synthesis jobs per node',
          updatedBy: editorName,
        },
        { upsert: true, new: true }
      );
      alixLoadBalancer.setConfig({ maxConcurrentAi: Math.floor(maxConcurrentAi) });
    }

    return res.json({
      success: true,
      message: 'Platform AI settings updated successfully in cloud database.',
    });
  } catch (err: any) {
    console.error('[Admin Config Save Error]:', err);
    return res.status(500).json({ error: 'Failed to save configuration.' });
  }
});

// ─── POST /api/admin/test-openrouter ──────────────────────────────────────────
// Live verification against OpenRouter Auth endpoint (Admin only)

router.post('/test-openrouter', async (req: Request, res: Response) => {
  try {
    const admin = await requireAdminUser(req, res);
    if (!admin) return;

    const { keyToTest } = req.body;
    let testKey = (keyToTest || '').trim();

    if (!testKey || testKey.includes('••••')) {
      const dbConfig = await SystemConfig.findOne({ key: 'openrouter_api_key' });
      if (dbConfig && dbConfig.value) {
        testKey = dbConfig.value;
      } else if (process.env.OPENROUTER_API_KEY) {
        testKey = process.env.OPENROUTER_API_KEY;
      }
    }

    if (!testKey) {
      return res.status(400).json({
        success: false,
        valid: false,
        error: 'No OpenRouter API key found to test. Please enter a valid key starting with sk-or-...',
      });
    }

    const authRes = await fetch('https://openrouter.ai/api/v1/auth/key', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${testKey}`,
      },
    });

    const authData = (await authRes.json().catch(() => ({}))) as any;

    if (!authRes.ok) {
      await SystemConfig.findOneAndUpdate(
        { key: 'openrouter_api_key' },
        {
          status: 'invalid',
          lastTestedAt: new Date(),
          testDetails: authData,
        }
      );

      return res.status(400).json({
        success: false,
        valid: false,
        error: authData?.error?.message || `OpenRouter returned status ${authRes.status}: Unauthorized or Invalid Key.`,
      });
    }

    const keyDetails = authData?.data || {};

    await SystemConfig.findOneAndUpdate(
      { key: 'openrouter_api_key' },
      {
        status: 'active',
        lastTestedAt: new Date(),
        testDetails: keyDetails,
      }
    );

    return res.json({
      success: true,
      valid: true,
      message: 'OpenRouter connection successful and verified!',
      details: {
        label: keyDetails.label || 'Standard OpenRouter Key',
        usageUsd: keyDetails.usage != null ? `$${Number(keyDetails.usage).toFixed(4)}` : 'N/A',
        limit: keyDetails.limit != null ? `$${keyDetails.limit}` : 'Pay-as-you-go / Unlimited',
        isFreeTier: Boolean(keyDetails.is_free_tier),
        rateLimit: keyDetails.rate_limit || { requests: 'Normal', interval: '10s' },
      },
    });
  } catch (err: any) {
    console.error('[OpenRouter Key Test Error]:', err);
    return res.status(500).json({
      success: false,
      valid: false,
      error: err.message || 'Network error pinging OpenRouter API gateway.',
    });
  }
});

// ─── GET /api/admin/overview ──────────────────────────────────────────────────
// Platform diagnostics and database health (Admin only)

router.get('/overview', async (req: Request, res: Response) => {
  try {
    const admin = await requireAdminUser(req, res);
    if (!admin) return;

    const [quizCount, teacherCount, adminCount, sessionCount] = await Promise.all([
      Quiz.countDocuments().catch(() => 0),
      Teacher.countDocuments({ role: 'teacher' }).catch(() => 0),
      Teacher.countDocuments({ role: 'admin' }).catch(() => 0),
      GameSessionModel.countDocuments().catch(() => 0),
    ]);

    const keyConfig = await SystemConfig.findOne({ key: 'openrouter_api_key' });

    return res.json({
      success: true,
      metrics: {
        totalQuizzes: quizCount,
        totalTeachers: teacherCount,
        totalAdmins: adminCount,
        totalLiveSessions: sessionCount,
      },
      aiGateway: {
        status: keyConfig?.status || (process.env.OPENROUTER_API_KEY ? 'active' : 'unconfigured'),
        lastTested: keyConfig?.lastTestedAt || null,
        modelsConfigured: [
          'ALIX High-Performance Neural Engine (Primary)',
          'ALIX Ultra-Fast Inference Engine (Failover)',
          'ALIX High-Capacity Backup Engine (Backup)',
        ],
      },
    });
  } catch (err: any) {
    console.error('[Admin Overview Error]:', err);
    return res.status(500).json({ error: 'Failed to fetch platform metrics.' });
  }
});

// ─── GET /api/admin/teachers ──────────────────────────────────────────────────
// List all registered teachers with their AI entitlement status (Admin only)

router.get('/teachers', async (req: Request, res: Response) => {
  try {
    const admin = await requireAdminUser(req, res);
    if (!admin) return;

    const teachers = await Teacher.find()
      .select('-passwordHash')
      .sort({ createdAt: -1 });

    const list = teachers
      .map((t) => ({
        id: t._id,
        name: t.name,
        email: t.email,
        institution: t.institution,
        department: t.department,
        role: t.role,
        aiEnabled: t.role === 'admin' ? true : Boolean(t.aiEnabled),
        aiRequestStatus: t.aiRequestStatus || 'none',
        aiRequestedAt: t.aiRequestedAt || null,
        aiRequestNote: t.aiRequestNote || '',
        createdAt: t.createdAt,
      }))
      .sort((a, b) => {
        // Bubble pending AI requests to the top so admin sees them immediately
        const aPending = a.aiRequestStatus === 'pending' && !a.aiEnabled ? 1 : 0;
        const bPending = b.aiRequestStatus === 'pending' && !b.aiEnabled ? 1 : 0;
        if (bPending !== aPending) return bPending - aPending;
        return 0;
      });

    return res.json({ success: true, teachers: list });
  } catch (err: any) {
    console.error('[Admin Get Teachers Error]:', err);
    return res.status(500).json({ error: 'Failed to retrieve teachers list.' });
  }
});

// ─── POST /api/admin/teachers/:id/toggle-ai ───────────────────────────────────
// Toggle or set AI access for a specific teacher (Admin only)

router.post('/teachers/:id/toggle-ai', async (req: Request, res: Response) => {
  try {
    const admin = await requireAdminUser(req, res);
    if (!admin) return;

    const { id } = req.params;
    const { enabled } = req.body;

    const target = await Teacher.findById(id);
    if (!target) {
      return res.status(404).json({ error: 'Teacher profile not found.' });
    }

    const wasPending = target.aiRequestStatus === 'pending';
    if (typeof enabled === 'boolean') {
      target.aiEnabled = enabled;
    } else {
      target.aiEnabled = !target.aiEnabled;
    }

    if (target.aiEnabled) {
      target.aiRequestStatus = 'approved';
    } else if (wasPending) {
      target.aiRequestStatus = 'declined';
    }

    await target.save();

    if (target.aiEnabled && wasPending) {
      sendAiLicenseApprovedEmail(target.email, target.name).catch(() => {});
    }

    return res.json({
      success: true,
      message: `AI access for ${target.name} is now ${target.aiEnabled ? 'ENABLED (Premium)' : 'DISABLED'}.`,
      teacher: {
        id: target._id,
        name: target.name,
        email: target.email,
        aiEnabled: target.aiEnabled,
        aiRequestStatus: target.aiRequestStatus,
      },
    });
  } catch (err: any) {
    console.error('[Admin Toggle AI Error]:', err);
    return res.status(500).json({ error: 'Failed to update teacher AI access.' });
  }
});

// ─── POST /api/admin/teachers/:id/dismiss-ai-request ──────────────────────────
// Dismiss/decline a pending AI license request without enabling AI

router.post('/teachers/:id/dismiss-ai-request', async (req: Request, res: Response) => {
  try {
    const admin = await requireAdminUser(req, res);
    if (!admin) return;

    const target = await Teacher.findById(req.params.id);
    if (!target) {
      return res.status(404).json({ error: 'Teacher profile not found.' });
    }

    target.aiRequestStatus = 'declined';
    await target.save();

    return res.json({
      success: true,
      message: `AI access request from ${target.name} has been dismissed.`,
      teacher: {
        id: target._id,
        aiRequestStatus: target.aiRequestStatus,
      },
    });
  } catch (err: any) {
    console.error('[Admin Dismiss AI Request Error]:', err);
    return res.status(500).json({ error: 'Failed to dismiss AI request.' });
  }
});

// ─── POST /api/admin/teachers/bulk-ai ─────────────────────────────────────────
// Bulk enable or disable AI for all teachers (Admin only)

router.post('/teachers/bulk-ai', async (req: Request, res: Response) => {
  try {
    const admin = await requireAdminUser(req, res);
    if (!admin) return;

    const { enabled } = req.body;
    const targetState = Boolean(enabled);

    await Teacher.updateMany(
      { role: { $ne: 'admin' } },
      { $set: { aiEnabled: targetState, ...(targetState ? { aiRequestStatus: 'approved' } : {}) } }
    );

    return res.json({
      success: true,
      message: `All educators have been ${targetState ? 'granted' : 'revoked'} AI Quiz Studio access.`,
    });
  } catch (err: any) {
    console.error('[Admin Bulk AI Error]:', err);
    return res.status(500).json({ error: 'Failed to bulk update AI permissions.' });
  }
});

// ─── GET /api/admin/load-balancer ─────────────────────────────────────────────
// Live telemetry for ALIX Load Balancer (node health, key pool, circuit breakers)

router.get('/load-balancer', async (req: Request, res: Response) => {
  try {
    const admin = await requireAdminUser(req, res);
    if (!admin) return;

    const gatewayCfg = await resolvePlatformAiGatewayConfig();
    const telemetry = alixLoadBalancer.getTelemetry(gatewayCfg.keys);

    return res.json({
      success: true,
      telemetry,
      activeConfig: {
        primaryModel: gatewayCfg.primaryModel,
        fallbackModel: gatewayCfg.fallbackModel,
        strategy: gatewayCfg.lbStrategy,
        maxConcurrentAi: gatewayCfg.maxConcurrentAi,
        pooledKeysCount: gatewayCfg.keys.length,
      },
    });
  } catch (err: any) {
    console.error('[Admin Load Balancer Telemetry Error]:', err);
    return res.status(500).json({ error: 'Failed to retrieve load balancer telemetry.' });
  }
});

// ─── POST /api/admin/load-balancer/config ─────────────────────────────────────
// Update Load Balancer strategy, concurrency limit, or key pool

router.post('/load-balancer/config', async (req: Request, res: Response) => {
  try {
    const admin = await requireAdminUser(req, res);
    if (!admin) return;

    const { strategy, maxConcurrentAi, apiKeysPool } = req.body;
    const editorName = `${admin.name} (${admin.email})`;

    if (strategy && typeof strategy === 'string') {
      await SystemConfig.findOneAndUpdate(
        { key: 'ai_lb_strategy' },
        {
          key: 'ai_lb_strategy',
          value: strategy.trim(),
          category: 'system',
          description: 'ALIX AI Gateway Load Balancing Strategy',
          updatedBy: editorName,
        },
        { upsert: true, new: true }
      );
      alixLoadBalancer.setConfig({ strategy: strategy.trim() as LoadBalancerStrategy });
    }

    if (typeof maxConcurrentAi === 'number' && maxConcurrentAi >= 1 && maxConcurrentAi <= 50) {
      await SystemConfig.findOneAndUpdate(
        { key: 'ai_lb_max_concurrency' },
        {
          key: 'ai_lb_max_concurrency',
          value: String(Math.floor(maxConcurrentAi)),
          category: 'system',
          description: 'Max concurrent AI synthesis jobs per node',
          updatedBy: editorName,
        },
        { upsert: true, new: true }
      );
      alixLoadBalancer.setConfig({ maxConcurrentAi: Math.floor(maxConcurrentAi) });
    }

    if (typeof apiKeysPool === 'string') {
      const parsedPool = alixLoadBalancer.parseKeyPool(apiKeysPool);
      await SystemConfig.findOneAndUpdate(
        { key: 'openrouter_api_keys_pool' },
        {
          key: 'openrouter_api_keys_pool',
          value: parsedPool.join('\n'),
          maskedValue: `${parsedPool.length} pooled key(s)`,
          category: 'ai',
          description: 'Load-balanced OpenRouter API Key Pool',
          updatedBy: editorName,
        },
        { upsert: true, new: true }
      );
    }

    const gatewayCfg = await resolvePlatformAiGatewayConfig();
    return res.json({
      success: true,
      message: 'Load Balancer configuration applied instantaneously.',
      telemetry: alixLoadBalancer.getTelemetry(gatewayCfg.keys),
    });
  } catch (err: any) {
    console.error('[Admin Load Balancer Config Error]:', err);
    return res.status(500).json({ error: 'Failed to update load balancer configuration.' });
  }
});

// ─── POST /api/admin/load-balancer/reset ──────────────────────────────────────
// Reset circuit breakers and optionally flush response cache

router.post('/load-balancer/reset', async (req: Request, res: Response) => {
  try {
    const admin = await requireAdminUser(req, res);
    if (!admin) return;

    const flushCache = Boolean(req.body?.flushCache);
    alixLoadBalancer.resetCircuits(flushCache);

    const gatewayCfg = await resolvePlatformAiGatewayConfig();
    return res.json({
      success: true,
      message: flushCache
        ? 'All circuit breakers reset and AI response cache flushed.'
        : 'All circuit breakers reset to HEALTHY state.',
      telemetry: alixLoadBalancer.getTelemetry(gatewayCfg.keys),
    });
  } catch (err: any) {
    console.error('[Admin Load Balancer Reset Error]:', err);
    return res.status(500).json({ error: 'Failed to reset load balancer.' });
  }
});

// ─── GET / POST /api/admin/auto-heal ──────────────────────────────────────────
// Inspect self-healer state or trigger live OpenRouter registry verification & healing

router.get('/auto-heal', async (req: Request, res: Response) => {
  const admin = await requireAdminUser(req, res);
  if (!admin) return;
  return res.json({ success: true, autoHealer: getHealingStatus() });
});

router.post('/auto-heal', async (req: Request, res: Response) => {
  try {
    const admin = await requireAdminUser(req, res);
    if (!admin) return;

    const result = await syncAndHealModels('manual');
    const gatewayCfg = await resolvePlatformAiGatewayConfig();

    return res.json({
      success: true,
      message:
        result.healed.length > 0
          ? `Self-Healer replaced ${result.healed.length} deprecated model(s) against live registry.`
          : `Verified all ${result.checkedCount} worker nodes against ${result.liveCatalogCount} live models — 100% healthy!`,
      ...result,
      autoHealer: getHealingStatus(),
      telemetry: alixLoadBalancer.getTelemetry(gatewayCfg.keys),
      primaryModel: gatewayCfg.primaryModel,
      fallbackModel: gatewayCfg.fallbackModel,
    });
  } catch (err: any) {
    console.error('[Admin Auto-Heal Error]:', err);
    return res.status(502).json({ error: err?.message || 'Failed to sync with live model registry.' });
  }
});

// ─── n8n Automation Bridge Routes (Admin Only) ────────────────────────────────

router.get('/n8n', async (req: Request, res: Response) => {
  try {
    const admin = await requireAdminUser(req, res);
    if (!admin) return;

    let settings = await getN8nSettings();
    if (!settings.secretToken) {
      settings = await saveN8nSettings({ secretToken: generateN8nSecret() }, admin.email);
    }

    return res.json({
      success: true,
      settings,
      availableEvents: ALL_N8N_EVENTS,
      deliveryLogs: getN8nDeliveryLogs(),
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load n8n settings.' });
  }
});

router.post('/n8n', async (req: Request, res: Response) => {
  try {
    const admin = await requireAdminUser(req, res);
    if (!admin) return;

    const { enabled, webhookUrl, subscribedEvents, regenerateSecret } = req.body || {};
    const updated = await saveN8nSettings(
      {
        enabled: typeof enabled === 'boolean' ? enabled : undefined,
        webhookUrl: typeof webhookUrl === 'string' ? webhookUrl : undefined,
        subscribedEvents: Array.isArray(subscribedEvents) ? subscribedEvents : undefined,
        secretToken: regenerateSecret ? generateN8nSecret() : undefined,
      },
      `${admin.name} (${admin.email})`
    );

    return res.json({
      success: true,
      message: 'n8n workflow automation settings saved to MongoDB.',
      settings: updated,
      deliveryLogs: getN8nDeliveryLogs(),
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to save n8n settings.' });
  }
});

router.post('/n8n/test', async (req: Request, res: Response) => {
  try {
    const admin = await requireAdminUser(req, res);
    if (!admin) return;

    const { webhookUrl } = req.body || {};
    if (typeof webhookUrl === 'string' && webhookUrl.trim()) {
      await saveN8nSettings({ webhookUrl: webhookUrl.trim() }, admin.email);
    }

    const log = await dispatchN8nEvent(
      'test.ping',
      {
        message: 'ALIX Platform Admin webhook test ping successful',
        triggeredBy: admin.email,
      },
      true
    );

    return res.status(log.status === 'delivered' ? 200 : 400).json({
      success: log.status === 'delivered',
      log,
      deliveryLogs: getN8nDeliveryLogs(),
      error: log.error,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to test n8n webhook.' });
  }
});

router.get('/n8n/blueprint', async (req: Request, res: Response) => {
  try {
    const admin = await requireAdminUser(req, res);
    if (!admin) return;

    const settings = await getN8nSettings();
    const hostProto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const hostName = req.get('host') || 'alix-realtime.onrender.com';
    const baseUrl = `${hostProto}://${hostName}`;
    const blueprint = buildN8nWorkflowBlueprint(baseUrl, settings.secretToken);

    return res.json({ success: true, blueprint });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to generate n8n blueprint.' });
  }
});

export default router;
