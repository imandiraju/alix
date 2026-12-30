// ─── ALIX Authentication Security Service ────────────────────────────────────
// Centralizes:
//   1. Strong password policy enforcement (registration)
//   2. Brute-force account lockout tracking (persisted + in-memory guard)
//   3. Zero-dependency IP rate limiting for auth endpoints
//   4. Cloudflare Turnstile server-side human verification + honeypot trap

import type { Request, Response, NextFunction } from 'express';

// ─── Configuration ───────────────────────────────────────────────────────────

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
export const ACCOUNT_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
export const LOCKOUT_WINDOW_MS = 30 * 60 * 1000; // Reset counter after 30 min of quiet

const COMMON_WEAK_PASSWORDS = new Set([
  'password',
  'password1',
  'password12',
  'password123',
  'password1!',
  'password@1',
  'password@123',
  'pass@123',
  'p@ssword',
  'p@ssword1',
  'p@ssw0rd',
  '12345678',
  '123456789',
  '1234567890',
  'qwerty123',
  'qwerty@123',
  'admin123',
  'admin@123',
  'welcome1',
  'welcome@1',
  'welcome@123',
  'letmein1',
  'letmein@1',
  'iloveyou1',
  'abc12345',
  'abcd1234',
  'alix1234',
  'alix@123',
  'test1234',
  'test@123',
  'changeme1!',
]);

// ─── 1. Strong Password Policy ───────────────────────────────────────────────

export interface PasswordStrengthChecks {
  minLength: boolean;
  maxLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
  notCommon: boolean;
  notContainingEmail: boolean;
}

export interface PasswordValidationResult {
  valid: boolean;
  code?: 'WEAK_PASSWORD';
  error?: string;
  checks: PasswordStrengthChecks;
}

export function validatePasswordStrength(
  password: unknown,
  context?: { email?: string; name?: string }
): PasswordValidationResult {
  if (typeof password !== 'string') {
    return {
      valid: false,
      code: 'WEAK_PASSWORD',
      error: 'Password is required.',
      checks: {
        minLength: false,
        maxLength: false,
        hasUpper: false,
        hasLower: false,
        hasNumber: false,
        hasSpecial: false,
        notCommon: false,
        notContainingEmail: false,
      },
    };
  }

  const lower = password.toLowerCase();
  const emailLocal = context?.email ? context.email.split('@')[0]?.toLowerCase().trim() : '';

  const checks: PasswordStrengthChecks = {
    minLength: password.length >= PASSWORD_MIN_LENGTH,
    maxLength: password.length <= PASSWORD_MAX_LENGTH,
    hasUpper: /[A-Z]/.test(password),
    hasLower: /[a-z]/.test(password),
    hasNumber: /\d/.test(password),
    hasSpecial: /[^A-Za-z0-9\s]/.test(password),
    notCommon: !COMMON_WEAK_PASSWORDS.has(lower),
    notContainingEmail: !(emailLocal && emailLocal.length >= 4 && lower.includes(emailLocal)),
  };

  if (!checks.minLength) {
    return {
      valid: false,
      code: 'WEAK_PASSWORD',
      error: `Password must be at least ${PASSWORD_MIN_LENGTH} characters long.`,
      checks,
    };
  }
  if (!checks.maxLength) {
    return {
      valid: false,
      code: 'WEAK_PASSWORD',
      error: `Password must not exceed ${PASSWORD_MAX_LENGTH} characters.`,
      checks,
    };
  }
  if (!checks.hasUpper || !checks.hasLower || !checks.hasNumber || !checks.hasSpecial) {
    const missing: string[] = [];
    if (!checks.hasUpper) missing.push('an uppercase letter');
    if (!checks.hasLower) missing.push('a lowercase letter');
    if (!checks.hasNumber) missing.push('a number');
    if (!checks.hasSpecial) missing.push('a special character (!@#$%...)');
    return {
      valid: false,
      code: 'WEAK_PASSWORD',
      error: `Password must include ${missing.join(', ')}.`,
      checks,
    };
  }
  if (!checks.notCommon) {
    return {
      valid: false,
      code: 'WEAK_PASSWORD',
      error: 'This password is too common and easily guessed. Please choose a stronger password.',
      checks,
    };
  }
  if (!checks.notContainingEmail) {
    return {
      valid: false,
      code: 'WEAK_PASSWORD',
      error: 'Password should not contain your email address.',
      checks,
    };
  }

  return { valid: true, checks };
}

// ─── 2. Brute-Force Account Lockout ──────────────────────────────────────────

interface MemoryLockEntry {
  attempts: number;
  lockUntil: number | null;
  lastAttemptAt: number;
}

const memoryLockouts = new Map<string, MemoryLockEntry>();

export interface LockoutStatus {
  locked: boolean;
  retryAfterSeconds: number;
  error?: string;
}

export interface FailedAttemptOutcome {
  locked: boolean;
  attempts: number;
  remainingAttempts: number;
  retryAfterSeconds: number;
}

export function formatLockoutMessage(retryAfterSeconds: number): string {
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  return `Too many failed login attempts. Account temporarily locked for ${minutes} ${
    minutes === 1 ? 'minute' : 'minutes'
  }. Try again later or sign in using Email OTP.`;
}

export function checkAccountLockout(
  email: string,
  teacherDoc?: { lockUntil?: Date | null; failedLoginAttempts?: number } | null
): LockoutStatus {
  const key = email.toLowerCase().trim();
  const now = Date.now();

  const dbLockUntil = teacherDoc?.lockUntil ? new Date(teacherDoc.lockUntil).getTime() : 0;
  const memEntry = memoryLockouts.get(key);
  const memLockUntil = memEntry?.lockUntil ?? 0;

  const effectiveLockUntil = Math.max(dbLockUntil, memLockUntil);
  if (effectiveLockUntil > now) {
    const retryAfterSeconds = Math.max(1, Math.ceil((effectiveLockUntil - now) / 1000));
    return {
      locked: true,
      retryAfterSeconds,
      error: formatLockoutMessage(retryAfterSeconds),
    };
  }

  // Clean expired in-memory lock
  if (memEntry && memEntry.lockUntil && memEntry.lockUntil <= now) {
    memoryLockouts.delete(key);
  }

  return { locked: false, retryAfterSeconds: 0 };
}

export async function recordFailedLoginAttempt(
  email: string,
  teacherDoc?: {
    failedLoginAttempts?: number;
    lockUntil?: Date | null;
    lastFailedLoginAt?: Date | null;
    save?: () => Promise<any>;
  } | null
): Promise<FailedAttemptOutcome> {
  const key = email.toLowerCase().trim();
  const now = Date.now();

  // Compute current attempts cleanly (reset if previous attempt was long ago or lock expired)
  const memPrev = memoryLockouts.get(key);
  const memExpired =
    !memPrev ||
    (memPrev.lockUntil && memPrev.lockUntil <= now) ||
    now - memPrev.lastAttemptAt > LOCKOUT_WINDOW_MS;
  const memAttempts = memExpired ? 0 : memPrev.attempts;

  let dbAttempts = 0;
  if (teacherDoc) {
    const lastDbAt = teacherDoc.lastFailedLoginAt ? new Date(teacherDoc.lastFailedLoginAt).getTime() : 0;
    const dbLockExpired = teacherDoc.lockUntil && new Date(teacherDoc.lockUntil).getTime() <= now;
    const stale = !lastDbAt || now - lastDbAt > LOCKOUT_WINDOW_MS;
    dbAttempts = dbLockExpired || stale ? 0 : teacherDoc.failedLoginAttempts || 0;
  }

  const nextAttempts = Math.max(memAttempts, dbAttempts) + 1;
  const shouldLock = nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS;
  const lockUntilMs = shouldLock ? now + ACCOUNT_LOCKOUT_MS : null;

  memoryLockouts.set(key, {
    attempts: nextAttempts,
    lockUntil: lockUntilMs,
    lastAttemptAt: now,
  });

  if (teacherDoc && typeof teacherDoc.save === 'function') {
    teacherDoc.failedLoginAttempts = nextAttempts;
    teacherDoc.lastFailedLoginAt = new Date(now);
    teacherDoc.lockUntil = lockUntilMs ? new Date(lockUntilMs) : null;
    try {
      await teacherDoc.save();
    } catch (err) {
      console.error('[ALIX Security] Failed to persist login attempt counter:', err);
    }
  }

  return {
    locked: shouldLock,
    attempts: nextAttempts,
    remainingAttempts: Math.max(0, MAX_FAILED_LOGIN_ATTEMPTS - nextAttempts),
    retryAfterSeconds: shouldLock ? Math.ceil(ACCOUNT_LOCKOUT_MS / 1000) : 0,
  };
}

export async function clearFailedLoginAttempts(
  email: string,
  teacherDoc?: {
    failedLoginAttempts?: number;
    lockUntil?: Date | null;
    lastFailedLoginAt?: Date | null;
    save?: () => Promise<any>;
  } | null
): Promise<void> {
  const key = email.toLowerCase().trim();
  memoryLockouts.delete(key);

  if (
    teacherDoc &&
    typeof teacherDoc.save === 'function' &&
    ((teacherDoc.failedLoginAttempts || 0) > 0 || teacherDoc.lockUntil)
  ) {
    teacherDoc.failedLoginAttempts = 0;
    teacherDoc.lockUntil = null;
    teacherDoc.lastFailedLoginAt = null;
    try {
      await teacherDoc.save();
    } catch (err) {
      console.error('[ALIX Security] Failed to clear lockout counter:', err);
    }
  }
}

export function resetInMemorySecurityStateForTests(): void {
  memoryLockouts.clear();
  rateLimitBuckets.clear();
}

// ─── 3. Zero-Dependency IP Rate Limiter ──────────────────────────────────────

interface RateLimitBucket {
  timestamps: number[];
}

const rateLimitBuckets = new Map<string, RateLimitBucket>();

export function getClientIp(req: Request): string {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();

  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }

  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function createAuthRateLimiter(options: {
  keyPrefix: string;
  windowMs: number;
  maxRequests: number;
  message?: string;
}) {
  const {
    keyPrefix,
    windowMs,
    maxRequests,
    message = 'Too many attempts from your network. Please wait a few minutes and try again.',
  } = options;

  return (req: Request, res: Response, next: NextFunction) => {
    const ip = getClientIp(req);
    const bucketKey = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const windowStart = now - windowMs;

    let bucket = rateLimitBuckets.get(bucketKey);
    if (!bucket) {
      bucket = { timestamps: [] };
      rateLimitBuckets.set(bucketKey, bucket);
    }

    // Prune timestamps outside the rolling window
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > windowStart);

    if (bucket.timestamps.length >= maxRequests) {
      const oldestInWindow = bucket.timestamps[0] || now;
      const retryAfter = Math.max(1, Math.ceil((oldestInWindow + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({
        error: message,
        code: 'RATE_LIMITED',
        retryAfter,
      });
    }

    bucket.timestamps.push(now);

    // Occasional lightweight cleanup to keep map bounded
    if (rateLimitBuckets.size > 5000) {
      for (const [k, b] of rateLimitBuckets.entries()) {
        if (b.timestamps.length === 0 || b.timestamps[b.timestamps.length - 1] <= windowStart) {
          rateLimitBuckets.delete(k);
        }
      }
    }

    return next();
  };
}

// ─── 4. Cloudflare Turnstile Bot Detection + Honeypot ────────────────────────

export interface TurnstileVerificationResult {
  success: boolean;
  skipped?: boolean;
  code?: 'BOT_VERIFICATION_FAILED';
  error?: string;
  errorCodes?: string[];
}

export function isTurnstileEnabled(): boolean {
  return Boolean(process.env.TURNSTILE_SECRET_KEY?.trim());
}

export function getPublicSecurityConfig() {
  const enabled = isTurnstileEnabled();
  return {
    turnstileEnabled: enabled,
    turnstileSiteKey: enabled ? process.env.TURNSTILE_SITE_KEY?.trim() || null : null,
    passwordPolicy: {
      minLength: PASSWORD_MIN_LENGTH,
      requireUpper: true,
      requireLower: true,
      requireNumber: true,
      requireSpecial: true,
    },
    lockout: {
      maxAttempts: MAX_FAILED_LOGIN_ATTEMPTS,
      lockoutMinutes: Math.round(ACCOUNT_LOCKOUT_MS / 60000),
    },
  };
}

/**
 * Checks invisible honeypot field first (always active), then verifies
 * Cloudflare Turnstile token when TURNSTILE_SECRET_KEY is configured.
 */
export async function verifyHumanRequest(
  req: Request,
  options?: { fetchImpl?: typeof fetch }
): Promise<TurnstileVerificationResult> {
  // 1. Invisible honeypot trap — legitimate browsers never fill `website`
  const honeypot = req.body?.website;
  if (typeof honeypot === 'string' && honeypot.trim().length > 0) {
    return {
      success: false,
      code: 'BOT_VERIFICATION_FAILED',
      error: 'Automated submission blocked. Please try again.',
      errorCodes: ['honeypot-triggered'],
    };
  }

  // 2. Cloudflare Turnstile server-side verification
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    return { success: true, skipped: true };
  }

  const token =
    typeof req.body?.turnstileToken === 'string' ? req.body.turnstileToken.trim() : '';
  if (!token) {
    return {
      success: false,
      code: 'BOT_VERIFICATION_FAILED',
      error: 'Please complete the Cloudflare security check before continuing.',
      errorCodes: ['missing-input-response'],
    };
  }

  const remoteIp = getClientIp(req);
  const fetchFn = options?.fetchImpl || fetch;

  try {
    const body = new URLSearchParams({
      secret,
      response: token,
      ...(remoteIp && remoteIp !== 'unknown' ? { remoteip: remoteIp } : {}),
    });

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    const response = await fetchFn(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: controller.signal,
      }
    );
    clearTimeout(timeoutId);

    if (!response.ok) {
      return {
        success: false,
        code: 'BOT_VERIFICATION_FAILED',
        error: 'Could not verify Cloudflare security check right now. Please retry.',
        errorCodes: [`http-${response.status}`],
      };
    }

    const outcome = (await response.json()) as {
      success?: boolean;
      'error-codes'?: string[];
    };

    if (!outcome.success) {
      return {
        success: false,
        code: 'BOT_VERIFICATION_FAILED',
        error: 'Security verification expired or failed. Please complete the Cloudflare check again.',
        errorCodes: outcome['error-codes'] || ['verification-failed'],
      };
    }

    return { success: true };
  } catch (err: any) {
    console.error('[ALIX Security] Cloudflare Turnstile siteverify error:', err?.message || err);
    return {
      success: false,
      code: 'BOT_VERIFICATION_FAILED',
      error: 'Security verification timed out. Please retry.',
      errorCodes: ['network-error'],
    };
  }
}

/**
 * Lightweight security headers middleware for API responses.
 */
export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
}
