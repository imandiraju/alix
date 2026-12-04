import crypto from 'crypto';
import { SystemConfig } from '../models/SystemConfig.js';

export type N8nEventType =
  | 'ai.model_deprecated'
  | 'ai.model_healed'
  | 'ai.gateway_failover'
  | 'ai.quiz_generated'
  | 'session.completed'
  | 'roster.uploaded'
  | 'test.ping';

export const ALL_N8N_EVENTS: N8nEventType[] = [
  'ai.model_deprecated',
  'ai.model_healed',
  'ai.gateway_failover',
  'ai.quiz_generated',
  'session.completed',
  'roster.uploaded',
];

export interface N8nSettings {
  enabled: boolean;
  webhookUrl: string;
  secretToken: string;
  subscribedEvents: N8nEventType[];
}

export interface N8nDeliveryLog {
  id: string;
  timestamp: string;
  event: string;
  status: 'delivered' | 'failed' | 'skipped';
  httpStatus?: number;
  latencyMs?: number;
  error?: string;
}

const deliveryLogs: N8nDeliveryLog[] = [];

function recordDeliveryLog(entry: N8nDeliveryLog) {
  deliveryLogs.unshift(entry);
  if (deliveryLogs.length > 25) {
    deliveryLogs.length = 25;
  }
}

export function getN8nDeliveryLogs(): N8nDeliveryLog[] {
  return [...deliveryLogs];
}

export function generateN8nSecret(): string {
  return `alix_n8n_${crypto.randomBytes(18).toString('hex')}`;
}

/**
 * Loads active n8n integration settings from MongoDB SystemConfig + environment defaults.
 */
export async function getN8nSettings(): Promise<N8nSettings> {
  const configs = await SystemConfig.find({
    key: { $in: ['n8n_enabled', 'n8n_webhook_url', 'n8n_secret', 'n8n_events'] },
  }).catch(() => []);

  const map = new Map<string, string>();
  for (const c of configs) {
    if (c?.key && typeof c.value === 'string') map.set(c.key, c.value);
  }

  let subscribedEvents: N8nEventType[] = [...ALL_N8N_EVENTS];
  const rawEvents = map.get('n8n_events');
  if (rawEvents) {
    try {
      const parsed = JSON.parse(rawEvents);
      if (Array.isArray(parsed)) {
        subscribedEvents = parsed.filter((e): e is N8nEventType =>
          ALL_N8N_EVENTS.includes(e as N8nEventType)
        );
      }
    } catch {}
  }

  const webhookUrl = (map.get('n8n_webhook_url') || process.env.N8N_WEBHOOK_URL || '').trim();
  const enabledVal = map.get('n8n_enabled');
  const enabled = enabledVal !== undefined ? enabledVal === 'true' : Boolean(webhookUrl);
  const secretToken = (map.get('n8n_secret') || process.env.N8N_WEBHOOK_SECRET || '').trim();

  return {
    enabled,
    webhookUrl,
    secretToken,
    subscribedEvents,
  };
}

/**
 * Persists n8n settings into SystemConfig. Auto-generates a signing/auth secret if none exists.
 */
export async function saveN8nSettings(
  update: Partial<N8nSettings>,
  updatedBy = 'Platform Admin'
): Promise<N8nSettings> {
  const current = await getN8nSettings();
  const nextSecret =
    typeof update.secretToken === 'string' && update.secretToken.trim().length >= 8
      ? update.secretToken.trim()
      : current.secretToken || generateN8nSecret();

  const nextEnabled = typeof update.enabled === 'boolean' ? update.enabled : current.enabled;
  const nextUrl = typeof update.webhookUrl === 'string' ? update.webhookUrl.trim() : current.webhookUrl;
  const nextEvents = Array.isArray(update.subscribedEvents)
    ? update.subscribedEvents.filter((e) => ALL_N8N_EVENTS.includes(e))
    : current.subscribedEvents;

  const ops = [
    { key: 'n8n_enabled', value: String(nextEnabled), desc: 'Enable outbound ALIX -> n8n automation webhooks' },
    { key: 'n8n_webhook_url', value: nextUrl, desc: 'Target n8n Webhook Trigger URL' },
    { key: 'n8n_secret', value: nextSecret, desc: 'Shared HMAC & Inbound Auth Token for n8n' },
    { key: 'n8n_events', value: JSON.stringify(nextEvents), desc: 'Subscribed ALIX events streamed to n8n' },
  ];

  await Promise.all(
    ops.map((item) =>
      SystemConfig.findOneAndUpdate(
        { key: item.key },
        {
          key: item.key,
          value: item.value,
          category: 'system',
          description: item.desc,
          updatedBy,
        },
        { upsert: true, new: true }
      )
    )
  );

  return {
    enabled: nextEnabled,
    webhookUrl: nextUrl,
    secretToken: nextSecret,
    subscribedEvents: nextEvents,
  };
}

/**
 * Sends a signed non-blocking webhook event to the configured n8n instance.
 */
export async function dispatchN8nEvent(
  event: N8nEventType,
  payload: Record<string, any>,
  force = false
): Promise<N8nDeliveryLog> {
  const settings = await getN8nSettings();
  const entryBase = {
    id: `n8n-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    timestamp: new Date().toISOString(),
    event,
  };

  if (!settings.webhookUrl || (!force && !settings.enabled)) {
    return { ...entryBase, status: 'skipped', error: 'n8n webhook disabled or URL not configured' };
  }

  if (!force && event !== 'test.ping' && !settings.subscribedEvents.includes(event)) {
    return { ...entryBase, status: 'skipped', error: `Event ${event} not subscribed` };
  }

  const envelope = {
    source: 'ALIX-Active-Learning-Platform',
    event,
    timestamp: entryBase.timestamp,
    data: payload,
  };

  const bodyStr = JSON.stringify(envelope);
  const signature = settings.secretToken
    ? crypto.createHmac('sha256', settings.secretToken).update(bodyStr).digest('hex')
    : '';

  const start = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(settings.webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-ALIX-Event': event,
        ...(signature ? { 'X-ALIX-Signature': `sha256=${signature}` } : {}),
        ...(settings.secretToken ? { 'X-ALIX-N8N-Secret': settings.secretToken } : {}),
      },
      body: bodyStr,
      signal: controller.signal,
    });

    clearTimeout(timeout);
    const latencyMs = Date.now() - start;

    const log: N8nDeliveryLog = res.ok
      ? { ...entryBase, status: 'delivered', httpStatus: res.status, latencyMs }
      : {
          ...entryBase,
          status: 'failed',
          httpStatus: res.status,
          latencyMs,
          error: `n8n responded with HTTP ${res.status}`,
        };

    recordDeliveryLog(log);
    return log;
  } catch (err: any) {
    clearTimeout(timeout);
    const log: N8nDeliveryLog = {
      ...entryBase,
      status: 'failed',
      latencyMs: Date.now() - start,
      error: err?.name === 'AbortError' ? 'Webhook timeout (8s)' : err?.message || 'Network error',
    };
    recordDeliveryLog(log);
    return log;
  }
}

/**
 * Generates an import-ready n8n Workflow JSON blueprint containing:
 * 1) Scheduled Self-Healing Sync (calls /api/n8n/sync-models every 6 hours)
 * 2) Inbound ALIX Event Webhook Handler (Model Auto-Heal + Post-Quiz Attendance)
 */
export function buildN8nWorkflowBlueprint(realtimeBaseUrl: string, secretToken: string) {
  const cleanBase = realtimeBaseUrl.replace(/\/+$/, '');
  const token = secretToken || 'REPLACE_WITH_YOUR_ALIX_N8N_SECRET';

  return {
    name: 'ALIX AI Self-Healing & Classroom Automation',
    nodes: [
      {
        parameters: {
          rule: {
            interval: [{ field: 'hours', hoursInterval: 6 }],
          },
        },
        id: 'alix-schedule-heal',
        name: 'Every 6 Hours — Auto-Heal Check',
        type: 'n8n-nodes-base.scheduleTrigger',
        typeVersion: 1.2,
        position: [220, 180],
      },
      {
        parameters: {
          method: 'POST',
          url: `${cleanBase}/api/n8n/sync-models`,
          sendHeaders: true,
          headerParameters: {
            parameters: [
              { name: 'X-ALIX-N8N-Secret', value: token },
              { name: 'Content-Type', value: 'application/json' },
            ],
          },
          options: {},
        },
        id: 'alix-http-sync',
        name: 'Sync & Heal ALIX AI Models',
        type: 'n8n-nodes-base.httpRequest',
        typeVersion: 4.2,
        position: [480, 180],
      },
      {
        parameters: {
          httpMethod: 'POST',
          path: 'alix-platform-events',
          responseMode: 'onReceived',
          options: {},
        },
        id: 'alix-webhook-events',
        name: 'ALIX Platform Events Webhook',
        type: 'n8n-nodes-base.webhook',
        typeVersion: 2,
        position: [220, 420],
      },
      {
        parameters: {
          jsCode:
            "const evt = $input.first().json.body || $input.first().json;\nreturn [{ json: { event: evt.event, timestamp: evt.timestamp, summary: evt.event === 'session.completed' ? `Quiz ${evt.data?.quizTitle} ended with ${evt.data?.totalPlayers || 0} students` : JSON.stringify(evt.data || {}) } }];",
        },
        id: 'alix-format-event',
        name: 'Format ALIX Event Summary',
        type: 'n8n-nodes-base.code',
        typeVersion: 2,
        position: [480, 420],
      },
    ],
    connections: {
      'Every 6 Hours — Auto-Heal Check': {
        main: [[{ node: 'Sync & Heal ALIX AI Models', type: 'main', index: 0 }]],
      },
      'ALIX Platform Events Webhook': {
        main: [[{ node: 'Format ALIX Event Summary', type: 'main', index: 0 }]],
      },
    },
    active: false,
    settings: { executionOrder: 'v1' },
    meta: { instanceId: 'alix-blueprint-v1' },
  };
}
