import { SystemConfig } from '../models/SystemConfig.js';
import { alixLoadBalancer, LoadBalancerStrategy, normalizeModelSlug } from './loadBalancer.js';

export interface ResolvedKeyEntry {
  key: string;
  source: 'pool' | 'primary_db' | 'env';
}

export interface ResolvedAiGatewayConfig {
  keys: ResolvedKeyEntry[];
  primaryModel: string;
  fallbackModel: string;
  lbStrategy: LoadBalancerStrategy;
  maxConcurrentAi: number;
}

/**
 * Loads the active API key pool, routing models, and load-balancer configuration
 * from MongoDB SystemConfig + environment variables.
 */
export async function resolvePlatformAiGatewayConfig(): Promise<ResolvedAiGatewayConfig> {
  const configs = await SystemConfig.find({
    key: {
      $in: [
        'openrouter_api_key',
        'openrouter_api_keys_pool',
        'ai_primary_model',
        'ai_fallback_model',
        'ai_lb_strategy',
        'ai_lb_max_concurrency',
      ],
    },
  }).catch(() => []);

  const map = new Map<string, string>();
  for (const cfg of configs) {
    if (cfg?.key && cfg?.value) {
      map.set(cfg.key, cfg.value);
    }
  }

  const keys: ResolvedKeyEntry[] = [];
  const seen = new Set<string>();

  const pushKey = (k: string, source: 'pool' | 'primary_db' | 'env') => {
    const trimmed = k.trim();
    if (trimmed.length > 10 && !trimmed.includes('••••') && !seen.has(trimmed)) {
      seen.add(trimmed);
      keys.push({ key: trimmed, source });
    }
  };

  const primaryDbKey = map.get('openrouter_api_key');
  if (primaryDbKey) pushKey(primaryDbKey, 'primary_db');

  const poolRaw = map.get('openrouter_api_keys_pool');
  if (poolRaw) {
    for (const k of alixLoadBalancer.parseKeyPool(poolRaw)) {
      pushKey(k, 'pool');
    }
  }

  const envPool = process.env.OPENROUTER_API_KEYS || '';
  if (envPool) {
    for (const k of alixLoadBalancer.parseKeyPool(envPool)) {
      pushKey(k, 'env');
    }
  }

  const envSingle = process.env.OPENROUTER_API_KEY || process.env.AI_API_KEY || '';
  if (envSingle) pushKey(envSingle, 'env');

  const lbStrategy = (map.get('ai_lb_strategy') as LoadBalancerStrategy) || alixLoadBalancer.getStrategy();
  const maxConcurrentRaw = Number(map.get('ai_lb_max_concurrency'));
  const maxConcurrentAi =
    Number.isFinite(maxConcurrentRaw) && maxConcurrentRaw >= 1 ? maxConcurrentRaw : 8;

  alixLoadBalancer.setConfig({ strategy: lbStrategy, maxConcurrentAi });

  return {
    keys,
    primaryModel: normalizeModelSlug(map.get('ai_primary_model') || 'google/gemini-2.0-flash-001'),
    fallbackModel: normalizeModelSlug(map.get('ai_fallback_model') || 'x-ai/grok-3-mini-beta'),
    lbStrategy,
    maxConcurrentAi,
  };
}
