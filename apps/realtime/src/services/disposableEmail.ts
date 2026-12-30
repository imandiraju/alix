// ─── ALIX Disposable Email Detection Service ─────────────────────────────────
// Backend-authoritative service that decodes the GZIP/Base64 disposable-domain
// dataset once via Node's built-in zlib and performs O(1) case-insensitive
// lookups (including subdomain checks and configurable custom blocked domains).

import { gunzipSync } from 'node:zlib';
import {
  DISPOSABLE_BASE_COUNT,
  DISPOSABLE_BASE_LIST_DATE,
  DISPOSABLE_COUNT,
  DISPOSABLE_DATASET_SOURCE,
  DISPOSABLE_GZ,
  DISPOSABLE_LIST_DATE,
  DISPOSABLE_UPSTREAM_COMMIT,
} from '../data/disposableDomainsData.js';

export const DISPOSABLE_EMAIL_ERROR_CODE = 'DISPOSABLE_EMAIL_NOT_ALLOWED' as const;
export const DISPOSABLE_EMAIL_ERROR_MESSAGE =
  'Temporary email addresses are not allowed. Please use a permanent email address.';

const EMAIL_SYNTAX_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

let cachedDisposableDomains: Set<string> | null = null;
let initializationError: string | null = null;

// Cache custom env-configured blocked domains keyed by raw env string so runtime
// lookups remain O(1) while env changes (e.g. in tests) are immediately respected.
let cachedCustomEnvRaw: string | undefined = undefined;
let cachedCustomBlockedSet: Set<string> = new Set();

export interface DisposableEmailStats {
  source: string;
  baseListDate: string;
  baseCount: number;
  listDate: string;
  upstreamCommit: string;
  expectedCount: number;
  decodedCount: number;
  customBlockedCount: number;
  initialized: boolean;
  initializationError: string | null;
}

export interface EmailValidationResult {
  valid: boolean;
  code?: 'INVALID_EMAIL' | typeof DISPOSABLE_EMAIL_ERROR_CODE;
  error?: string;
  normalizedEmail?: string;
  domain?: string;
}

/**
 * Normalize a single domain token (lowercase, trimmed, strips optional
 * leading `@`, `*.`, or `.` and trailing `.`).
 */
export function normalizeDomain(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim().toLowerCase();
  if (!cleaned) return null;

  if (cleaned.startsWith('*@')) cleaned = cleaned.slice(2);
  if (cleaned.startsWith('*.')) cleaned = cleaned.slice(2);
  if (cleaned.startsWith('@')) cleaned = cleaned.slice(1);
  cleaned = cleaned.replace(/^\.+|\.+$/g, '');

  if (
    !cleaned ||
    cleaned.length > 253 ||
    !cleaned.includes('.') ||
    cleaned.includes('..') ||
    /\s/.test(cleaned)
  ) {
    return null;
  }

  const labels = cleaned.split('.');
  if (labels.some((label) => !label || label.length > 63)) {
    return null;
  }

  return cleaned;
}

/**
 * Decode a GZIP-compressed Base64 string array into a normalized Set of domains.
 * Exposed for testing malformed-payload resilience without touching module state.
 */
export function decodeCompressedDomainList(chunks: readonly string[]): Set<string> {
  if (!Array.isArray(chunks) || chunks.length === 0) {
    throw new Error('Disposable domain payload is empty or invalid.');
  }

  const base64 = chunks.join('').replace(/\s+/g, '');
  if (!base64) {
    throw new Error('Disposable domain Base64 payload is empty.');
  }

  const gzBuffer = Buffer.from(base64, 'base64');
  const text = gunzipSync(gzBuffer).toString('utf8');

  const domainSet = new Set<string>();
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim().toLowerCase();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const normalized = normalizeDomain(trimmed);
    if (normalized) {
      domainSet.add(normalized);
    }
  }

  return domainSet;
}

/**
 * Lazily decode and cache the disposable domain database once per process.
 * Handles decompression failures safely without crashing the server.
 */
function getDisposableDomainSet(): Set<string> {
  if (cachedDisposableDomains !== null) {
    return cachedDisposableDomains;
  }

  try {
    const decoded = decodeCompressedDomainList(DISPOSABLE_GZ);
    cachedDisposableDomains = decoded;
    initializationError = null;
    if (decoded.size !== DISPOSABLE_COUNT) {
      console.warn(
        `[ALIX Security] Disposable domain count mismatch: expected ${DISPOSABLE_COUNT}, decoded ${decoded.size}.`
      );
    }
  } catch (err: any) {
    initializationError = err?.message || 'Failed to decode disposable email dataset';
    console.error('[ALIX Security] Disposable email database failed to initialize:', initializationError);
    cachedDisposableDomains = new Set<string>();
  }

  return cachedDisposableDomains;
}

/**
 * Parse custom blocked domains from a comma/semicolon/newline-delimited string.
 */
export function parseCustomBlockedDomains(raw: string | undefined): Set<string> {
  const result = new Set<string>();
  if (!raw || typeof raw !== 'string') return result;

  const tokens = raw.split(/[\s,;]+/);
  for (const token of tokens) {
    const normalized = normalizeDomain(token);
    if (normalized) {
      result.add(normalized);
    }
  }
  return result;
}

function getEnvCustomBlockedSet(): Set<string> {
  const raw = process.env.BLOCKED_EMAIL_DOMAINS;
  if (raw !== cachedCustomEnvRaw) {
    cachedCustomEnvRaw = raw;
    cachedCustomBlockedSet = parseCustomBlockedDomains(raw);
  }
  return cachedCustomBlockedSet;
}

/**
 * Preload the disposable domain database at server startup so the first
 * registration request incurs zero decompression latency.
 */
export function preloadDisposableEmailDatabase(): DisposableEmailStats {
  getDisposableDomainSet();
  getEnvCustomBlockedSet();
  const stats = getDisposableEmailStats();
  if (!stats.initializationError) {
    console.log(
      `[ALIX Security] Disposable email database ready (${stats.decodedCount.toLocaleString()} domains, snapshot ${stats.listDate}, custom blocked: ${stats.customBlockedCount}).`
    );
  }
  return stats;
}

/**
 * Return metadata and runtime health for the disposable email database.
 */
export function getDisposableEmailStats(): DisposableEmailStats {
  const set = getDisposableDomainSet();
  const customSet = getEnvCustomBlockedSet();
  return {
    source: DISPOSABLE_DATASET_SOURCE,
    baseListDate: DISPOSABLE_BASE_LIST_DATE,
    baseCount: DISPOSABLE_BASE_COUNT,
    listDate: DISPOSABLE_LIST_DATE,
    upstreamCommit: DISPOSABLE_UPSTREAM_COMMIT,
    expectedCount: DISPOSABLE_COUNT,
    decodedCount: set.size,
    customBlockedCount: customSet.size,
    initialized: cachedDisposableDomains !== null && initializationError === null,
    initializationError,
  };
}

/**
 * Normalize an email address for validation and storage comparison.
 */
export function normalizeEmail(email: unknown): string {
  if (typeof email !== 'string') return '';
  return email.trim().toLowerCase();
}

/**
 * Validate practical email syntax before domain extraction.
 */
export function isValidEmailSyntax(email: unknown): boolean {
  const normalized = normalizeEmail(email);
  if (!normalized || normalized.length > 254) return false;
  if (!EMAIL_SYNTAX_REGEX.test(normalized)) return false;

  const atIndex = normalized.indexOf('@');
  if (atIndex <= 0 || atIndex !== normalized.lastIndexOf('@')) return false;

  const localPart = normalized.slice(0, atIndex);
  const domainPart = normalized.slice(atIndex + 1);
  if (localPart.length > 64 || localPart.startsWith('.') || localPart.endsWith('.') || localPart.includes('..')) {
    return false;
  }

  return normalizeDomain(domainPart) !== null;
}

/**
 * Extract the normalized lowercase domain from an email address, or null if malformed.
 */
export function extractEmailDomain(email: unknown): string | null {
  if (!isValidEmailSyntax(email)) return null;
  const normalized = normalizeEmail(email);
  const atIndex = normalized.lastIndexOf('@');
  if (atIndex === -1) return null;
  return normalizeDomain(normalized.slice(atIndex + 1));
}

/**
 * Check whether a domain (or any of its parent domains, excluding bare TLDs)
 * belongs to the disposable domain database or configured custom blocklist.
 */
export function isDisposableDomain(
  domain: unknown,
  extraBlockedDomains?: Iterable<string>
): boolean {
  const normalized = normalizeDomain(domain);
  if (!normalized) return false;

  const disposableSet = getDisposableDomainSet();
  const envCustomSet = getEnvCustomBlockedSet();

  let extraSet: Set<string> | null = null;
  if (extraBlockedDomains) {
    extraSet = new Set<string>();
    for (const item of extraBlockedDomains) {
      const cleaned = normalizeDomain(item);
      if (cleaned) extraSet.add(cleaned);
    }
  }

  // Check exact domain and walk parent domains (e.g., sub.mailinator.com -> mailinator.com)
  const parts = normalized.split('.');
  for (let i = 0; i <= parts.length - 2; i++) {
    const candidate = parts.slice(i).join('.');
    if (
      disposableSet.has(candidate) ||
      envCustomSet.has(candidate) ||
      (extraSet !== null && extraSet.has(candidate))
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Primary reusable check: returns true if the given email's domain is listed
 * in the disposable-email dataset or custom blocked domain list.
 */
export function isDisposableEmail(
  email: unknown,
  extraBlockedDomains?: Iterable<string>
): boolean {
  const domain = extractEmailDomain(email);
  if (!domain) return false;
  return isDisposableDomain(domain, extraBlockedDomains);
}

/**
 * Full registration email validator combining syntax check + disposable check.
 */
export function validateRegistrationEmail(
  email: unknown,
  extraBlockedDomains?: Iterable<string>
): EmailValidationResult {
  const normalizedEmail = normalizeEmail(email);
  if (!isValidEmailSyntax(normalizedEmail)) {
    return {
      valid: false,
      code: 'INVALID_EMAIL',
      error: 'Please enter a valid email address.',
    };
  }

  const domain = extractEmailDomain(normalizedEmail)!;
  if (isDisposableDomain(domain, extraBlockedDomains)) {
    return {
      valid: false,
      code: DISPOSABLE_EMAIL_ERROR_CODE,
      error: DISPOSABLE_EMAIL_ERROR_MESSAGE,
      normalizedEmail,
      domain,
    };
  }

  return {
    valid: true,
    normalizedEmail,
    domain,
  };
}
