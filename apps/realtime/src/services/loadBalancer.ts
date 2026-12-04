import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';

export type LoadBalancerStrategy =
  | 'weighted_latency'
  | 'round_robin'
  | 'least_connections'
  | 'priority_failover';

export type CircuitState = 'closed' | 'open' | 'half_open';

export interface ModelNodeMeta {
  id: string;
  brandName: string;
  tier: 'primary' | 'secondary' | 'failover';
  supportsJsonObject: boolean;
  weight: number;
}

export interface NodeHealthStats {
  id: string;
  brandName: string;
  tier: string;
  circuitState: CircuitState;
  cooldownRemainingSec: number;
  activeConnections: number;
  totalRequests: number;
  successCount: number;
  failureCount: number;
  consecutiveFailures: number;
  avgLatencyMs: number | null;
  lastError?: string;
  lastUsedAt?: string;
}

export interface KeySlotStats {
  slotId: string;
  maskedKey: string;
  source: 'pool' | 'primary_db' | 'env' | 'user_custom';
  circuitState: CircuitState;
  cooldownRemainingSec: number;
  activeConnections: number;
  totalRequests: number;
  successCount: number;
  failureCount: number;
  lastError?: string;
}

// Legacy slug migration map so older Admin DB configs route cleanly to live OpenRouter models
const LEGACY_MODEL_ALIASES: Record<string, string> = {
  'x-ai/grok-beta': 'x-ai/grok-4.6',
  'x-ai/grok-2-vision-1212': 'x-ai/grok-4.6',
  'x-ai/grok-3-mini-beta': 'x-ai/grok-4.6',
  'google/gemini-2.0-flash-exp:free': 'google/gemini-2.5-flash-lite',
  'google/gemini-2.0-flash-001': 'google/gemini-2.5-flash-lite',
  'google/gemini-2.5-flash': 'google/gemini-3.5-flash',
  'google/gemini-flash-1.5': 'google/gemini-2.5-flash-lite',
  'google/gemini-flash-1.5-8b': 'google/gemini-2.5-flash-lite',
  'anthropic/claude-3.5-sonnet': 'anthropic/claude-haiku-5.5',
  'deepseek/deepseek-chat-v3-0324:free': 'deepseek/deepseek-chat-v3.1',
  'meta-llama/llama-3.3-70b-instruct:free': 'google/gemma-4-31b-it:free',
  'qwen/qwen-2.5-72b-instruct:free': 'nvidia/nemotron-3.5-super-vl:free',
};

export const MODEL_CATALOG: ModelNodeMeta[] = [
  {
    id: 'google/gemini-2.5-flash-lite',
    brandName: 'ALIX Ultra-Fast Inference Engine',
    tier: 'primary',
    supportsJsonObject: true,
    weight: 100,
  },
  {
    id: 'google/gemini-3.5-flash',
    brandName: 'ALIX High-Precision Neural Engine',
    tier: 'primary',
    supportsJsonObject: true,
    weight: 95,
  },
  {
    id: 'openai/gpt-4o-mini',
    brandName: 'ALIX Comprehensive Curriculum Engine',
    tier: 'primary',
    supportsJsonObject: true,
    weight: 92,
  },
  {
    id: 'x-ai/grok-4.6',
    brandName: 'ALIX Precision Reasoning Engine',
    tier: 'secondary',
    supportsJsonObject: true,
    weight: 88,
  },
  {
    id: 'anthropic/claude-haiku-5.5',
    brandName: 'ALIX Deep Pedagogical Synthesis Engine',
    tier: 'secondary',
    supportsJsonObject: false,
    weight: 84,
  },
  {
    id: 'deepseek/deepseek-chat-v3.1',
    brandName: 'ALIX Adaptive Reasoning Engine',
    tier: 'secondary',
    supportsJsonObject: false,
    weight: 80,
  },
  {
    id: 'google/gemma-4-31b-it:free',
    brandName: 'ALIX High-Capacity Backup Engine',
    tier: 'failover',
    supportsJsonObject: false,
    weight: 70,
  },
  {
    id: 'nvidia/nemotron-3.5-super-vl:free',
    brandName: 'ALIX Multilingual Reasoning Engine',
    tier: 'failover',
    supportsJsonObject: false,
    weight: 65,
  },
];

export function normalizeModelSlug(slug: string): string {
  const trimmed = (slug || '').trim();
  if (!trimmed) return '';
  return LEGACY_MODEL_ALIASES[trimmed] || trimmed;
}

export function formatBrandModelName(rawModelName: string): string {
  const catalogMatch = MODEL_CATALOG.find((m) => m.id === rawModelName);
  if (catalogMatch) return catalogMatch.brandName;
  if (rawModelName.includes('grok-3') || rawModelName.includes('grok-2') || rawModelName.includes('vision')) {
    return 'ALIX High-Performance Neural Engine';
  }
  if (rawModelName.includes('grok')) return 'ALIX Precision Reasoning Engine';
  if (rawModelName.includes('gemini-2.5')) return 'ALIX High-Precision Neural Engine';
  if (rawModelName.includes('gemini') || rawModelName.includes('flash')) return 'ALIX Ultra-Fast Inference Engine';
  if (rawModelName.includes('claude')) return 'ALIX Deep Pedagogical Synthesis Engine';
  if (rawModelName.includes('gpt-4')) return 'ALIX Comprehensive Curriculum Engine';
  if (rawModelName.includes('deepseek')) return 'ALIX Adaptive Reasoning Engine';
  if (rawModelName.includes('llama')) return 'ALIX High-Capacity Backup Engine';
  if (rawModelName.includes('qwen')) return 'ALIX Multilingual Reasoning Engine';
  if (rawModelName.includes('heuristic')) return 'ALIX Pedagogical Engine';
  return 'ALIX AI Neural Engine';
}

export function maskApiKey(key: string): string {
  const trimmed = (key || '').trim();
  if (trimmed.length <= 10) return '••••••••';
  return `${trimmed.slice(0, 8)}••••${trimmed.slice(-4)}`;
}

interface InternalCircuitRecord {
  activeConnections: number;
  totalRequests: number;
  successCount: number;
  failureCount: number;
  consecutiveFailures: number;
  emaLatencyMs: number | null;
  openUntilMs: number;
  lastError?: string;
  lastUsedAt?: number;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

/**
 * Stateful in-process Load Balancer for ALIX AI Gateway & HTTP traffic telemetry.
 * Provides multi-key pooling, 4 routing strategies, circuit breakers, concurrency gating,
 * in-flight coalescing, and TTL caching.
 */
class AlixLoadBalancer {
  private nodeId: string;
  private strategy: LoadBalancerStrategy = 'weighted_latency';
  private maxConcurrentAi = 8;
  private activeAiRequests = 0;
  private roundRobinModelCursor = 0;
  private roundRobinKeyCursor = 0;

  private modelStats = new Map<string, InternalCircuitRecord>();
  private keyStats = new Map<string, InternalCircuitRecord>();
  private activeCatalog: ModelNodeMeta[] = [...MODEL_CATALOG];
  private cache = new Map<string, CacheEntry<any>>();
  private inflightPromises = new Map<string, Promise<any>>();

  // Global Telemetry Counters
  private totalHttpRequests = 0;
  private activeHttpConnections = 0;
  private totalHttpErrors = 0;
  private httpLatencySumMs = 0;

  private totalAiDispatches = 0;
  private totalAiSuccesses = 0;
  private totalAiFailures = 0;
  private totalFailovers = 0;
  private cacheHits = 0;

  constructor() {
    this.nodeId = `alix-gw-${process.pid}-${crypto.randomBytes(2).toString('hex')}`;
    for (const m of this.activeCatalog) {
      this.ensureModelRecord(m.id);
    }
  }

  public getCatalog(): ModelNodeMeta[] {
    return [...this.activeCatalog];
  }

  /**
   * Hot-swaps a deprecated or 404 model ID in the live routing catalog with a healthy replacement,
   * removing stale circuit records so traffic flows immediately with zero downtime.
   */
  public replaceCatalogModel(deadId: string, newId: string): boolean {
    const cleanDead = (deadId || '').trim();
    const cleanNew = (newId || '').trim();
    if (!cleanDead || !cleanNew || cleanDead === cleanNew) return false;

    const existingIdx = this.activeCatalog.findIndex((m) => m.id === cleanDead);
    const alreadyPresent = this.activeCatalog.some((m) => m.id === cleanNew);

    if (existingIdx >= 0) {
      if (alreadyPresent) {
        this.activeCatalog.splice(existingIdx, 1);
      } else {
        const old = this.activeCatalog[existingIdx];
        this.activeCatalog[existingIdx] = {
          id: cleanNew,
          brandName: old.brandName || formatBrandModelName(cleanNew),
          tier: old.tier,
          supportsJsonObject:
            cleanNew.includes('gemini') || cleanNew.includes('gpt-4') || cleanNew.includes('grok'),
          weight: old.weight,
        };
      }
    } else if (!alreadyPresent) {
      this.activeCatalog.push({
        id: cleanNew,
        brandName: formatBrandModelName(cleanNew),
        tier: 'secondary',
        supportsJsonObject:
          cleanNew.includes('gemini') || cleanNew.includes('gpt-4') || cleanNew.includes('grok'),
        weight: 85,
      });
    }

    this.modelStats.delete(cleanDead);
    this.ensureModelRecord(cleanNew);
    return true;
  }

  private ensureModelRecord(modelId: string): InternalCircuitRecord {
    let rec = this.modelStats.get(modelId);
    if (!rec) {
      rec = {
        activeConnections: 0,
        totalRequests: 0,
        successCount: 0,
        failureCount: 0,
        consecutiveFailures: 0,
        emaLatencyMs: null,
        openUntilMs: 0,
      };
      this.modelStats.set(modelId, rec);
    }
    return rec;
  }

  private ensureKeyRecord(keyHash: string): InternalCircuitRecord {
    let rec = this.keyStats.get(keyHash);
    if (!rec) {
      rec = {
        activeConnections: 0,
        totalRequests: 0,
        successCount: 0,
        failureCount: 0,
        consecutiveFailures: 0,
        emaLatencyMs: null,
        openUntilMs: 0,
      };
      this.keyStats.set(keyHash, rec);
    }
    return rec;
  }

  private hashKey(apiKey: string): string {
    return crypto.createHash('sha256').update(apiKey.trim()).digest('hex').slice(0, 12);
  }

  private getCircuitState(rec: InternalCircuitRecord, now = Date.now()): CircuitState {
    if (rec.openUntilMs === 0) return 'closed';
    if (now < rec.openUntilMs) return 'open';
    return 'half_open';
  }

  public getNodeId(): string {
    return this.nodeId;
  }

  public getStrategy(): LoadBalancerStrategy {
    return this.strategy;
  }

  public setConfig(opts: { strategy?: LoadBalancerStrategy; maxConcurrentAi?: number }) {
    if (
      opts.strategy &&
      ['weighted_latency', 'round_robin', 'least_connections', 'priority_failover'].includes(opts.strategy)
    ) {
      this.strategy = opts.strategy;
    }
    if (typeof opts.maxConcurrentAi === 'number' && opts.maxConcurrentAi >= 1 && opts.maxConcurrentAi <= 50) {
      this.maxConcurrentAi = Math.floor(opts.maxConcurrentAi);
    }
  }

  /**
   * Express middleware providing request load-balancing headers, latency metrics,
   * and graceful backpressure protection under extreme bursts.
   */
  public expressMiddleware() {
    return (req: Request, res: Response, next: NextFunction) => {
      const start = Date.now();
      this.totalHttpRequests += 1;
      this.activeHttpConnections += 1;

      res.setHeader('X-ALIX-Node-Id', this.nodeId);
      res.setHeader('X-ALIX-LB-Strategy', this.strategy);
      res.setHeader('X-ALIX-Active-Connections', String(this.activeHttpConnections));

      let finished = false;
      const cleanup = () => {
        if (finished) return;
        finished = true;
        this.activeHttpConnections = Math.max(0, this.activeHttpConnections - 1);
        const duration = Date.now() - start;
        this.httpLatencySumMs += duration;
        if (res.statusCode >= 500) {
          this.totalHttpErrors += 1;
        }
      };

      res.on('finish', cleanup);
      res.on('close', cleanup);

      // Load-shed heavy AI synthesis bursts cleanly rather than crashing the worker
      if (req.path === '/api/ai/generate' && this.activeAiRequests >= this.maxConcurrentAi) {
        res.setHeader('Retry-After', '5');
        return res.status(503).json({
          success: false,
          error: 'ALIX AI Gateway is currently at peak capacity. Please retry in a few seconds.',
          retryAfterSec: 5,
        });
      }

      next();
    };
  }

  /**
   * Parses a raw key string (comma/newline/semicolon separated) into unique trimmed API keys.
   */
  public parseKeyPool(raw: string | string[] | undefined): string[] {
    if (!raw) return [];
    const list = Array.isArray(raw) ? raw : String(raw).split(/[\r\n,;]+/);
    return Array.from(
      new Set(
        list
          .map((k) => k.trim())
          .filter((k) => k.length > 10 && !k.includes('••••'))
      )
    );
  }

  /**
   * Orders API keys using current load-balancing strategy while pushing circuit-broken keys to the back.
   */
  public selectKeyCandidates(keys: string[]): string[] {
    const uniqueKeys = Array.from(new Set(keys.filter((k) => k && k.trim().length > 10)));
    if (uniqueKeys.length <= 1) return uniqueKeys;

    const now = Date.now();
    const healthy: string[] = [];
    const halfOpen: string[] = [];
    const tripped: string[] = [];

    for (const k of uniqueKeys) {
      const rec = this.ensureKeyRecord(this.hashKey(k));
      const state = this.getCircuitState(rec, now);
      if (state === 'closed') healthy.push(k);
      else if (state === 'half_open') halfOpen.push(k);
      else tripped.push(k);
    }

    const orderedHealthy = [...healthy];
    if (this.strategy === 'round_robin') {
      const offset = this.roundRobinKeyCursor % Math.max(1, orderedHealthy.length);
      this.roundRobinKeyCursor = (this.roundRobinKeyCursor + 1) % 100000;
      const rotated = [...orderedHealthy.slice(offset), ...orderedHealthy.slice(0, offset)];
      return [...rotated, ...halfOpen, ...tripped];
    }

    if (this.strategy === 'least_connections' || this.strategy === 'weighted_latency') {
      orderedHealthy.sort((a, b) => {
        const ra = this.ensureKeyRecord(this.hashKey(a));
        const rb = this.ensureKeyRecord(this.hashKey(b));
        if (ra.activeConnections !== rb.activeConnections) {
          return ra.activeConnections - rb.activeConnections;
        }
        return (ra.emaLatencyMs ?? 1500) - (rb.emaLatencyMs ?? 1500);
      });
    }

    return [...orderedHealthy, ...halfOpen, ...tripped];
  }

  /**
   * Orders candidate models based on strategy, configured primary/fallback models,
   * and real-time circuit breaker + latency health.
   */
  public selectModelCandidates(adminPrimary?: string, adminFallback?: string): string[] {
    const baseIds: string[] = [];
    const normPrimary = normalizeModelSlug(adminPrimary || '');
    const normFallback = normalizeModelSlug(adminFallback || '');

    if (normPrimary) baseIds.push(normPrimary);
    if (normFallback && !baseIds.includes(normFallback)) baseIds.push(normFallback);
    for (const m of this.activeCatalog) {
      if (!baseIds.includes(m.id)) baseIds.push(m.id);
    }

    const now = Date.now();
    const healthy: string[] = [];
    const halfOpen: string[] = [];
    const tripped: string[] = [];

    for (const id of baseIds) {
      const rec = this.ensureModelRecord(id);
      const state = this.getCircuitState(rec, now);
      if (state === 'closed') healthy.push(id);
      else if (state === 'half_open') halfOpen.push(id);
      else tripped.push(id);
    }

    if (this.strategy === 'priority_failover') {
      return [...healthy, ...halfOpen, ...tripped];
    }

    if (this.strategy === 'round_robin') {
      // Keep admin primary available across rotations while spreading load across top healthy nodes
      if (healthy.length > 1) {
        const offset = this.roundRobinModelCursor % healthy.length;
        this.roundRobinModelCursor = (this.roundRobinModelCursor + 1) % 100000;
        const rotated = [...healthy.slice(offset), ...healthy.slice(0, offset)];
        return [...rotated, ...halfOpen, ...tripped];
      }
      return [...healthy, ...halfOpen, ...tripped];
    }

    if (this.strategy === 'least_connections') {
      healthy.sort((a, b) => {
        const ra = this.ensureModelRecord(a);
        const rb = this.ensureModelRecord(b);
        if (ra.activeConnections !== rb.activeConnections) {
          return ra.activeConnections - rb.activeConnections;
        }
        return (ra.emaLatencyMs ?? 1500) - (rb.emaLatencyMs ?? 1500);
      });
      return [...healthy, ...halfOpen, ...tripped];
    }

    // Default: weighted_latency — combines static weight, admin boost, active load, and observed EMA latency
    healthy.sort((a, b) => {
      const score = (id: string) => {
        const rec = this.ensureModelRecord(id);
        const meta = this.activeCatalog.find((m) => m.id === id);
        const baseWeight = meta?.weight ?? 75;
        const adminBoost = id === normPrimary ? 25 : id === normFallback ? 12 : 0;
        const latencyPenalty = (rec.emaLatencyMs ?? 1500) / 250;
        const loadPenalty = rec.activeConnections * 18;
        const failurePenalty = rec.consecutiveFailures * 30;
        return baseWeight + adminBoost - latencyPenalty - loadPenalty - failurePenalty;
      };
      return score(b) - score(a);
    });

    return [...healthy, ...halfOpen, ...tripped];
  }

  public supportsJsonObject(modelId: string): boolean {
    const meta = this.activeCatalog.find((m) => m.id === modelId);
    if (meta) return meta.supportsJsonObject;
    return (
      modelId.includes('gemini') ||
      modelId.includes('gpt-4') ||
      modelId.includes('grok')
    );
  }

  public beginAttempt(modelId: string, apiKey: string) {
    this.activeAiRequests += 1;
    this.totalAiDispatches += 1;
    const mRec = this.ensureModelRecord(modelId);
    mRec.activeConnections += 1;
    mRec.totalRequests += 1;
    mRec.lastUsedAt = Date.now();

    const kRec = this.ensureKeyRecord(this.hashKey(apiKey));
    kRec.activeConnections += 1;
    kRec.totalRequests += 1;
    kRec.lastUsedAt = Date.now();
  }

  public recordSuccess(modelId: string, apiKey: string, latencyMs: number, hadFailover = false) {
    this.activeAiRequests = Math.max(0, this.activeAiRequests - 1);
    this.totalAiSuccesses += 1;
    if (hadFailover) this.totalFailovers += 1;

    const mRec = this.ensureModelRecord(modelId);
    mRec.activeConnections = Math.max(0, mRec.activeConnections - 1);
    mRec.successCount += 1;
    mRec.consecutiveFailures = 0;
    mRec.openUntilMs = 0;
    mRec.lastError = undefined;
    mRec.emaLatencyMs =
      mRec.emaLatencyMs === null
        ? Math.round(latencyMs)
        : Math.round(mRec.emaLatencyMs * 0.7 + latencyMs * 0.3);

    const kRec = this.ensureKeyRecord(this.hashKey(apiKey));
    kRec.activeConnections = Math.max(0, kRec.activeConnections - 1);
    kRec.successCount += 1;
    kRec.consecutiveFailures = 0;
    kRec.openUntilMs = 0;
    kRec.lastError = undefined;
    kRec.emaLatencyMs =
      kRec.emaLatencyMs === null
        ? Math.round(latencyMs)
        : Math.round(kRec.emaLatencyMs * 0.7 + latencyMs * 0.3);
  }

  public recordFailure(
    modelId: string,
    apiKey: string,
    statusCode: number | undefined,
    errorMsg: string
  ) {
    this.activeAiRequests = Math.max(0, this.activeAiRequests - 1);
    this.totalAiFailures += 1;
    const now = Date.now();

    const mRec = this.ensureModelRecord(modelId);
    mRec.activeConnections = Math.max(0, mRec.activeConnections - 1);
    mRec.failureCount += 1;
    mRec.consecutiveFailures += 1;
    mRec.lastError = errorMsg.slice(0, 140);

    const kRec = this.ensureKeyRecord(this.hashKey(apiKey));
    kRec.activeConnections = Math.max(0, kRec.activeConnections - 1);
    kRec.failureCount += 1;
    kRec.consecutiveFailures += 1;
    kRec.lastError = errorMsg.slice(0, 140);

    // Determine whether error is key-level (401/402/429) vs model-level (404/400/5xx/timeout)
    if (statusCode === 401 || statusCode === 402 || statusCode === 403) {
      // Key auth/credit issue -> trip key circuit breaker for 3 minutes
      kRec.openUntilMs = now + 180_000;
      // Don't penalize model for a bad key
      mRec.consecutiveFailures = Math.max(0, mRec.consecutiveFailures - 1);
    } else if (statusCode === 429) {
      // Rate limit -> brief cooldown on both key slot and model
      kRec.openUntilMs = now + 35_000;
      mRec.openUntilMs = now + 25_000;
    } else if (statusCode === 404) {
      // Deprecated or missing model slug -> cooldown model for 5 minutes
      mRec.openUntilMs = now + 300_000;
    } else if (mRec.consecutiveFailures >= 2) {
      // Transient 5xx or timeout -> trip model for 45 seconds
      mRec.openUntilMs = now + 45_000;
    }
  }

  public buildCacheKey(payload: Record<string, any>): string {
    const stable = JSON.stringify(payload);
    return crypto.createHash('sha256').update(stable).digest('hex');
  }

  public getCached<T>(key: string): T | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return null;
    }
    this.cacheHits += 1;
    return entry.value as T;
  }

  public setCached<T>(key: string, value: T, ttlMs = 5 * 60_000) {
    if (this.cache.size >= 100) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }
    this.cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  /**
   * Coalesces concurrent identical requests so duplicate clicks/requests share 1 upstream call.
   */
  public async coalesce<T>(key: string, work: () => Promise<T>): Promise<T> {
    const existing = this.inflightPromises.get(key);
    if (existing) {
      return existing as Promise<T>;
    }
    const promise = work().finally(() => {
      this.inflightPromises.delete(key);
    });
    this.inflightPromises.set(key, promise);
    return promise;
  }

  public resetCircuits(flushCache = false) {
    for (const rec of this.modelStats.values()) {
      rec.openUntilMs = 0;
      rec.consecutiveFailures = 0;
      rec.lastError = undefined;
    }
    for (const rec of this.keyStats.values()) {
      rec.openUntilMs = 0;
      rec.consecutiveFailures = 0;
      rec.lastError = undefined;
    }
    if (flushCache) {
      this.cache.clear();
    }
  }

  public getTelemetry(configuredKeys: Array<{ key: string; source: 'pool' | 'primary_db' | 'env' }> = []) {
    const now = Date.now();

    const modelNodes: NodeHealthStats[] = Array.from(this.modelStats.entries()).map(([id, rec]) => {
      const meta = this.activeCatalog.find((m) => m.id === id);
      const state = this.getCircuitState(rec, now);
      return {
        id,
        brandName: meta?.brandName || formatBrandModelName(id),
        tier: meta?.tier || 'custom',
        circuitState: state,
        cooldownRemainingSec:
          state === 'open' ? Math.max(0, Math.ceil((rec.openUntilMs - now) / 1000)) : 0,
        activeConnections: rec.activeConnections,
        totalRequests: rec.totalRequests,
        successCount: rec.successCount,
        failureCount: rec.failureCount,
        consecutiveFailures: rec.consecutiveFailures,
        avgLatencyMs: rec.emaLatencyMs !== null ? Math.round(rec.emaLatencyMs) : null,
        lastError: rec.lastError,
        lastUsedAt: rec.lastUsedAt ? new Date(rec.lastUsedAt).toISOString() : undefined,
      };
    });

    const keyPool: KeySlotStats[] = configuredKeys.map((item, idx) => {
      const h = this.hashKey(item.key);
      const rec = this.ensureKeyRecord(h);
      const state = this.getCircuitState(rec, now);
      return {
        slotId: `key-slot-${idx + 1}`,
        maskedKey: maskApiKey(item.key),
        source: item.source,
        circuitState: state,
        cooldownRemainingSec:
          state === 'open' ? Math.max(0, Math.ceil((rec.openUntilMs - now) / 1000)) : 0,
        activeConnections: rec.activeConnections,
        totalRequests: rec.totalRequests,
        successCount: rec.successCount,
        failureCount: rec.failureCount,
        lastError: rec.lastError,
      };
    });

    return {
      nodeId: this.nodeId,
      strategy: this.strategy,
      maxConcurrentAi: this.maxConcurrentAi,
      activeAiRequests: this.activeAiRequests,
      http: {
        totalRequests: this.totalHttpRequests,
        activeConnections: this.activeHttpConnections,
        totalErrors: this.totalHttpErrors,
        avgLatencyMs:
          this.totalHttpRequests > 0 ? Math.round(this.httpLatencySumMs / this.totalHttpRequests) : 0,
      },
      aiGateway: {
        totalDispatches: this.totalAiDispatches,
        totalSuccesses: this.totalAiSuccesses,
        totalFailures: this.totalAiFailures,
        totalFailovers: this.totalFailovers,
        cacheHits: this.cacheHits,
        cacheSize: this.cache.size,
      },
      keyPool,
      modelNodes,
    };
  }
}

export const alixLoadBalancer = new AlixLoadBalancer();
