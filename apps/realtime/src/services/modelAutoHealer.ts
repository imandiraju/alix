import { SystemConfig } from '../models/SystemConfig.js';
import { alixLoadBalancer, normalizeModelSlug } from './loadBalancer.js';
import { dispatchN8nEvent } from './n8nBridge.js';

export interface OpenRouterModelInfo {
  id: string;
  name?: string;
  context_length?: number;
  pricing?: {
    prompt?: string;
    completion?: string;
  };
}

export interface HealingEvent {
  id: string;
  timestamp: string;
  trigger: 'startup' | 'error' | 'manual' | 'n8n' | 'scheduled';
  deadModel: string;
  replacementModel: string;
  reason: string;
}

const healingHistory: HealingEvent[] = [];
let cachedLiveCatalog: OpenRouterModelInfo[] = [];
let lastCatalogSyncAt = 0;
let activeSyncPromise: Promise<any> | null = null;
let autoHealTimerStarted = false;

function recordHealing(evt: HealingEvent) {
  healingHistory.unshift(evt);
  if (healingHistory.length > 30) {
    healingHistory.length = 30;
  }
}

export function getHealingStatus() {
  return {
    lastSyncAt: lastCatalogSyncAt ? new Date(lastCatalogSyncAt).toISOString() : null,
    liveCatalogCount: cachedLiveCatalog.length,
    history: [...healingHistory],
  };
}

function isUsableTextChatModel(id: string): boolean {
  if (!id || id.startsWith('~')) return false;
  if (
    id.includes(':batch') ||
    id.includes('-image') ||
    id.includes('lyria') ||
    id.includes('nano-banana') ||
    id.includes('whisper') ||
    id.includes('tts') ||
    id.includes('embedding')
  ) {
    return false;
  }
  return true;
}

function extractRecommendedModelFromError(errorHint?: string): string | null {
  if (!errorHint) return null;
  // Matches URLs like https://openrouter.ai/x-ai/grok-4.3 or slugs like "switch to provider/model"
  const urlMatch = errorHint.match(/openrouter\.ai\/([a-z0-9._-]+\/[a-z0-9._:-]+)/i);
  if (urlMatch && urlMatch[1]) {
    return urlMatch[1].replace(/[)"',.]+$/, '');
  }
  return null;
}

function findBestReplacement(
  deadModelId: string,
  liveModels: OpenRouterModelInfo[],
  alreadyAssigned: Set<string>,
  errorHint?: string
): string | null {
  const usable = liveModels.filter((m) => isUsableTextChatModel(m.id));
  const liveIds = new Set(usable.map((m) => m.id));

  // 1. Direct recommendation from upstream error message (e.g., "switching to x-ai/grok-4.3")
  const hinted = extractRecommendedModelFromError(errorHint);
  if (hinted && liveIds.has(hinted) && !alreadyAssigned.has(hinted)) {
    return hinted;
  }

  // 2. Check legacy alias table if it resolves to a live active model
  const aliased = normalizeModelSlug(deadModelId);
  if (aliased !== deadModelId && liveIds.has(aliased) && !alreadyAssigned.has(aliased)) {
    return aliased;
  }

  const providerPrefix = deadModelId.includes('/') ? deadModelId.split('/')[0] : '';
  const wantsFree = deadModelId.endsWith(':free');

  const scoreCandidate = (m: OpenRouterModelInfo): number => {
    let score = 0;
    if (providerPrefix && m.id.startsWith(`${providerPrefix}/`)) score += 100;
    if (wantsFree && m.id.endsWith(':free')) score += 80;
    if (!wantsFree && !m.id.endsWith(':free')) score += 20;
    if (/flash|lite|mini|haiku|chat|instruct/i.test(m.id)) score += 30;
    if (/pro|opus|ultra|550b/i.test(m.id)) score -= 5; // keep primary/fast light models favored
    // Prefer newer version numbers
    const verMatch = m.id.match(/(\d+(?:\.\d+)?)/);
    if (verMatch) score += Math.min(25, parseFloat(verMatch[1]) * 3);
    return score;
  };

  const candidates = usable
    .filter((m) => m.id !== deadModelId && !alreadyAssigned.has(m.id))
    .sort((a, b) => scoreCandidate(b) - scoreCandidate(a));

  if (candidates.length > 0) {
    return candidates[0].id;
  }

  // Fallback allowing reuse if all provider models are already assigned
  const anySameProvider = usable.find(
    (m) => m.id !== deadModelId && providerPrefix && m.id.startsWith(`${providerPrefix}/`)
  );
  return anySameProvider?.id || usable[0]?.id || null;
}

export async function fetchLiveOpenRouterCatalog(force = false): Promise<OpenRouterModelInfo[]> {
  if (!force && cachedLiveCatalog.length > 0 && Date.now() - lastCatalogSyncAt < 60_000) {
    return cachedLiveCatalog;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetch('https://openrouter.ai/api/v1/models', {
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) {
      throw new Error(`OpenRouter catalog check returned HTTP ${res.status}`);
    }
    const json: any = await res.json();
    const list: OpenRouterModelInfo[] = Array.isArray(json?.data) ? json.data : [];
    if (list.length > 0) {
      cachedLiveCatalog = list;
      lastCatalogSyncAt = Date.now();
    }
    return cachedLiveCatalog;
  } catch (err) {
    clearTimeout(timeout);
    throw err;
  }
}

/**
 * Verifies every model in ALIX's Load Balancer catalog + MongoDB Admin config against
 * OpenRouter's live available model registry, automatically replacing any deprecated/missing IDs.
 */
export async function syncAndHealModels(
  trigger: HealingEvent['trigger'] = 'manual',
  failedModelId?: string,
  errorHint?: string
): Promise<{
  checkedCount: number;
  healed: HealingEvent[];
  liveCatalogCount: number;
  lastSyncAt: string;
}> {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  activeSyncPromise = (async () => {
    const liveModels = await fetchLiveOpenRouterCatalog(trigger === 'manual' || trigger === 'n8n');
    const liveIds = new Set(liveModels.filter((m) => isUsableTextChatModel(m.id)).map((m) => m.id));

    const currentCatalog = alixLoadBalancer.getCatalog();
    const assignedIds = new Set(currentCatalog.map((m) => m.id).filter((id) => liveIds.has(id)));
    const healedNow: HealingEvent[] = [];

    for (const node of currentCatalog) {
      const isExplicitlyDead = failedModelId && node.id === failedModelId;
      const isMissingFromLive = liveIds.size > 0 && !liveIds.has(node.id);

      if (isExplicitlyDead || isMissingFromLive) {
        const replacement = findBestReplacement(
          node.id,
          liveModels,
          assignedIds,
          isExplicitlyDead ? errorHint : undefined
        );

        if (replacement && replacement !== node.id) {
          alixLoadBalancer.replaceCatalogModel(node.id, replacement);
          assignedIds.add(replacement);

          const evt: HealingEvent = {
            id: `heal-${Date.now()}-${healedNow.length + 1}`,
            timestamp: new Date().toISOString(),
            trigger,
            deadModel: node.id,
            replacementModel: replacement,
            reason: isExplicitlyDead
              ? `Auto-healed after upstream 404/deprecation error`
              : `Model missing from live OpenRouter catalog`,
          };
          healedNow.push(evt);
          recordHealing(evt);
        }
      }
    }

    // Also inspect & self-heal Admin primary/fallback models saved in MongoDB
    try {
      const dbConfigs = await SystemConfig.find({
        key: { $in: ['ai_primary_model', 'ai_fallback_model'] },
      });

      for (const cfg of dbConfigs) {
        if (!cfg?.value) continue;
        const normalized = normalizeModelSlug(cfg.value);
        const needsHeal =
          (failedModelId && (cfg.value === failedModelId || normalized === failedModelId)) ||
          (liveIds.size > 0 && !liveIds.has(normalized));

        let replacement = normalized;
        if (needsHeal) {
          replacement =
            findBestReplacement(normalized, liveModels, new Set(), errorHint) || normalized;
        }

        if (replacement && replacement !== cfg.value && liveIds.has(replacement)) {
          await SystemConfig.findOneAndUpdate(
            { key: cfg.key },
            {
              value: replacement,
              updatedBy: `ALIX Self-Healer (${trigger})`,
            }
          );

          if (!healedNow.some((h) => h.deadModel === cfg.value && h.replacementModel === replacement)) {
            const evt: HealingEvent = {
              id: `heal-db-${Date.now()}-${healedNow.length + 1}`,
              timestamp: new Date().toISOString(),
              trigger,
              deadModel: cfg.value,
              replacementModel: replacement,
              reason: `Updated stored ${cfg.key} in MongoDB`,
            };
            healedNow.push(evt);
            recordHealing(evt);
          }
        }
      }
    } catch {
      // ignore DB error when offline
    }

    if (healedNow.length > 0) {
      console.log(
        `[ALIX Self-Healer] ✅ Healed ${healedNow.length} model(s):`,
        healedNow.map((h) => `${h.deadModel} -> ${h.replacementModel}`).join(', ')
      );
      dispatchN8nEvent('ai.model_healed', {
        trigger,
        healedCount: healedNow.length,
        replacements: healedNow,
      }).catch(() => {});
    }

    return {
      checkedCount: currentCatalog.length,
      healed: healedNow,
      liveCatalogCount: liveModels.length,
      lastSyncAt: new Date(lastCatalogSyncAt || Date.now()).toISOString(),
    };
  })().finally(() => {
    activeSyncPromise = null;
  });

  return activeSyncPromise;
}

/**
 * Starts non-blocking startup verification and a 6-hour background self-healing loop.
 */
export function startModelAutoHealerSchedule() {
  if (autoHealTimerStarted) return;
  autoHealTimerStarted = true;

  setTimeout(() => {
    syncAndHealModels('startup').catch((err) => {
      console.warn('[ALIX Self-Healer] Startup catalog check skipped:', err?.message);
    });
  }, 4000);

  setInterval(() => {
    syncAndHealModels('scheduled').catch(() => {});
  }, 6 * 60 * 60 * 1000);
}
