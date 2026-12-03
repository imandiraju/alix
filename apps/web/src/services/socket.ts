import { io, Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@alix/shared';

const envMeta = (import.meta as unknown as {
  env?: { VITE_REALTIME_URL?: string; VITE_REALTIME_URLS?: string };
}).env;

const isLocalhost = typeof window !== 'undefined' && window.location.hostname === 'localhost';
const defaultNode = isLocalhost ? 'http://localhost:3001' : 'https://alix-realtime.onrender.com';

// Parse comma-separated backend cluster nodes if configured (e.g. VITE_REALTIME_URLS="https://node1.com,https://node2.com")
const configuredPool = (envMeta?.VITE_REALTIME_URLS || envMeta?.VITE_REALTIME_URL || '')
  .split(',')
  .map((u) => u.trim().replace(/\/+$/, ''))
  .filter(Boolean);

export const REALTIME_NODES: string[] =
  configuredPool.length > 0 ? Array.from(new Set(configuredPool)) : [defaultNode];

interface NodeHealth {
  url: string;
  failures: number;
  cooldownUntil: number;
  avgLatencyMs: number;
}

const nodeHealthMap = new Map<string, NodeHealth>(
  REALTIME_NODES.map((url) => [url, { url, failures: 0, cooldownUntil: 0, avgLatencyMs: 200 }])
);

let rrCursor = 0;

/**
 * Selects the healthiest backend node using latency-weighted round-robin with circuit breaking.
 */
export function selectHealthyNode(): string {
  if (REALTIME_NODES.length === 1) return REALTIME_NODES[0];
  const now = Date.now();
  const healthy = REALTIME_NODES.filter((u) => (nodeHealthMap.get(u)?.cooldownUntil || 0) <= now);
  const pool = healthy.length > 0 ? healthy : REALTIME_NODES;

  rrCursor = (rrCursor + 1) % pool.length;
  // Sort primarily by least failures, then latency, with RR tie-break
  const ordered = [...pool].sort((a, b) => {
    const ha = nodeHealthMap.get(a)!;
    const hb = nodeHealthMap.get(b)!;
    if (ha.failures !== hb.failures) return ha.failures - hb.failures;
    return ha.avgLatencyMs - hb.avgLatencyMs;
  });
  return ordered[0] || pool[rrCursor];
}

export function reportNodeSuccess(url: string, latencyMs: number) {
  const h = nodeHealthMap.get(url);
  if (!h) return;
  h.failures = 0;
  h.cooldownUntil = 0;
  h.avgLatencyMs = Math.round(h.avgLatencyMs * 0.7 + latencyMs * 0.3);
}

export function reportNodeFailure(url: string) {
  const h = nodeHealthMap.get(url);
  if (!h) return;
  h.failures += 1;
  if (h.failures >= 2) {
    h.cooldownUntil = Date.now() + 30_000;
  }
}

/**
 * Load-balanced fetch wrapper across configured ALIX backend nodes with
 * automatic transient retry (handles Render cold starts & 502/503/504 failover).
 */
export async function loadBalancedFetch(path: string, init?: RequestInit): Promise<Response> {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const candidates =
    REALTIME_NODES.length > 1
      ? [selectHealthyNode(), ...REALTIME_NODES.filter((u) => u !== selectHealthyNode())]
      : [REALTIME_NODES[0], REALTIME_NODES[0]]; // retry once on transient network error

  let lastErr: any = null;
  for (let i = 0; i < candidates.length; i++) {
    const base = candidates[i];
    const start = Date.now();
    try {
      const res = await fetch(`${base}${normalizedPath}`, init);
      if (res.status >= 502 && res.status <= 504 && i < candidates.length - 1) {
        reportNodeFailure(base);
        continue;
      }
      reportNodeSuccess(base, Date.now() - start);
      return res;
    } catch (err) {
      reportNodeFailure(base);
      lastErr = err;
    }
  }
  throw lastErr || new Error('All ALIX backend nodes are unreachable.');
}

const REALTIME_URL = selectHealthyNode();

export type AlixSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socketInstance: AlixSocket | null = null;

export function getSocket(): AlixSocket {
  if (!socketInstance) {
    const targetUrl = selectHealthyNode();
    socketInstance = io(targetUrl, {
      autoConnect: true,
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 8,
      reconnectionDelay: 1000,
    });

    socketInstance.on('connect', () => {
      console.log(`[ALIX Live] Connected to realtime engine at ${targetUrl} (id: ${socketInstance?.id})`);
    });

    socketInstance.on('disconnect', (reason) => {
      console.log(`[ALIX Live] Disconnected from realtime engine: ${reason}`);
    });

    socketInstance.on('connect_error', (err) => {
      reportNodeFailure(targetUrl);
      console.warn(`[ALIX Live] Realtime connection status:`, err.message);
    });
  }

  return socketInstance;
}

export function disconnectSocket(): void {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}

export { REALTIME_URL };
