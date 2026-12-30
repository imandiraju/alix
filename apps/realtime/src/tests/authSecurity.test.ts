// ─── ALIX Auth Security Test Suite (Password Policy, Lockout, Rate Limit, Turnstile) ───
// Run via: pnpm --filter alix-realtime exec tsx --test src/tests/authSecurity.test.ts

import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import type { AddressInfo } from 'node:net';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {
  MAX_FAILED_LOGIN_ATTEMPTS,
  resetInMemorySecurityStateForTests,
  validatePasswordStrength,
  verifyHumanRequest,
} from '../services/authSecurity.js';
import authRouter from '../routes/auth.js';
import { Teacher } from '../models/Teacher.js';

const JWT_SECRET = process.env.JWT_SECRET || 'alix-edtech-secret-jwt-key-2026';

// ─── 1. Strong Password Policy ───────────────────────────────────────────────

test('rejects weak, short, common, or email-containing passwords', () => {
  const weakCases = [
    { pw: 'Ab1!a', email: 'faculty@srmap.edu.in', reason: 'too short' },
    { pw: 'alllower123!', email: 'faculty@srmap.edu.in', reason: 'missing uppercase' },
    { pw: 'ALLUPPER123!', email: 'faculty@srmap.edu.in', reason: 'missing lowercase' },
    { pw: 'NoNumbersHere!', email: 'faculty@srmap.edu.in', reason: 'missing number' },
    { pw: 'NoSpecial123', email: 'faculty@srmap.edu.in', reason: 'missing special char' },
    { pw: 'Password@123', email: 'faculty@srmap.edu.in', reason: 'common breached password' },
    { pw: 'Faculty2026!', email: 'faculty@srmap.edu.in', reason: 'contains email username' },
  ];

  for (const tc of weakCases) {
    const res = validatePasswordStrength(tc.pw, { email: tc.email });
    assert.equal(res.valid, false, `Expected weak (${tc.reason}): ${tc.pw}`);
    assert.equal(res.code, 'WEAK_PASSWORD');
  }
});

test('accepts strong passwords meeting all complexity requirements', () => {
  const strongPasswords = ['Alix#Learn2026', 'Campus$Quiz99!', 'Dr_Raju*Teach7'];
  for (const pw of strongPasswords) {
    const res = validatePasswordStrength(pw, { email: 'educator@srmap.edu.in' });
    assert.equal(res.valid, true, `Expected strong password: ${pw}`);
  }
});

// ─── 2. Cloudflare Turnstile & Honeypot Bot Verification ─────────────────────

test('blocks honeypot bot submissions even when Turnstile secret is not configured', async () => {
  const origSecret = process.env.TURNSTILE_SECRET_KEY;
  delete process.env.TURNSTILE_SECRET_KEY;
  try {
    const fakeReq = {
      body: { website: 'https://spam-bot.example' },
      headers: {},
      ip: '127.0.0.1',
    } as any;
    const result = await verifyHumanRequest(fakeReq);
    assert.equal(result.success, false);
    assert.equal(result.code, 'BOT_VERIFICATION_FAILED');
  } finally {
    if (origSecret !== undefined) process.env.TURNSTILE_SECRET_KEY = origSecret;
  }
});

test('verifies Cloudflare Turnstile token against siteverify when configured', async () => {
  const origSecret = process.env.TURNSTILE_SECRET_KEY;
  process.env.TURNSTILE_SECRET_KEY = 'test-turnstile-secret';
  try {
    // Missing token -> blocked
    const missingRes = await verifyHumanRequest({ body: {}, headers: {}, ip: '1.2.3.4' } as any);
    assert.equal(missingRes.success, false);
    assert.equal(missingRes.code, 'BOT_VERIFICATION_FAILED');

    // Invalid token -> blocked
    const failFetch = (async () =>
      ({
        ok: true,
        json: async () => ({ success: false, 'error-codes': ['invalid-input-response'] }),
      }) as any) as typeof fetch;

    const badRes = await verifyHumanRequest(
      { body: { turnstileToken: 'bad-token' }, headers: {}, ip: '1.2.3.4' } as any,
      { fetchImpl: failFetch }
    );
    assert.equal(badRes.success, false);
    assert.equal(badRes.code, 'BOT_VERIFICATION_FAILED');

    // Valid token -> passes
    const okFetch = (async () =>
      ({
        ok: true,
        json: async () => ({ success: true }),
      }) as any) as typeof fetch;

    const goodRes = await verifyHumanRequest(
      { body: { turnstileToken: 'valid-cf-token' }, headers: {}, ip: '1.2.3.4' } as any,
      { fetchImpl: okFetch }
    );
    assert.equal(goodRes.success, true);
  } finally {
    if (origSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY;
    else process.env.TURNSTILE_SECRET_KEY = origSecret;
  }
});

// ─── 3. Brute-Force Account Lockout & Registration Password Enforcement (HTTP) ─

test('locks account after 5 failed password attempts and enforces strong password on register', async () => {
  resetInMemorySecurityStateForTests();

  const origSecret = process.env.TURNSTILE_SECRET_KEY;
  delete process.env.TURNSTILE_SECRET_KEY;

  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}/api/auth`;

  const origFindOne = Teacher.findOne;
  const passwordHash = await bcrypt.hash('Correct#Pass2026', 6);
  const mockTeacher: any = {
    _id: '507f1f77bcf86cd799439022',
    name: 'Dr. Secure',
    email: 'secure.faculty@srmap.edu.in',
    passwordHash,
    institution: 'SRM-AP',
    department: 'CSE',
    subjects: [],
    role: 'teacher',
    aiEnabled: false,
    failedLoginAttempts: 0,
    lockUntil: null,
    lastFailedLoginAt: null,
    save: async () => mockTeacher,
  };

  try {
    (Teacher as any).findOne = async (q: any) =>
      q?.email === mockTeacher.email ? mockTeacher : null;

    // A. Security config endpoint works
    const cfgRes = await fetch(`${baseUrl}/security-config`);
    assert.equal(cfgRes.status, 200);
    const cfg = (await cfgRes.json()) as any;
    assert.equal(cfg.passwordPolicy.minLength, 8);
    assert.equal(cfg.lockout.maxAttempts, MAX_FAILED_LOGIN_ATTEMPTS);

    // B. Weak password rejected on /register before creating account
    const verToken = jwt.sign(
      { email: 'newuser@srmap.edu.in', type: 'email_verified' },
      JWT_SECRET,
      { expiresIn: '10m' }
    );
    const weakRegRes = await fetch(`${baseUrl}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'New User',
        email: 'newuser@srmap.edu.in',
        password: 'weakpassword',
        institution: 'SRM-AP',
        department: 'CSE',
        verificationToken: verToken,
      }),
    });
    const weakRegData = (await weakRegRes.json()) as any;
    assert.equal(weakRegRes.status, 400);
    assert.equal(weakRegData.code, 'WEAK_PASSWORD');

    // C. Brute-force 4 wrong passwords -> 401 with remainingAttempts counting down
    for (let i = 1; i < MAX_FAILED_LOGIN_ATTEMPTS; i++) {
      const res = await fetch(`${baseUrl}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: mockTeacher.email, password: `WrongPass#${i}` }),
      });
      const data = (await res.json()) as any;
      assert.equal(res.status, 401);
      assert.equal(data.remainingAttempts, MAX_FAILED_LOGIN_ATTEMPTS - i);
    }

    // D. 5th wrong password triggers HTTP 429 ACCOUNT_LOCKED
    const lockRes = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: mockTeacher.email, password: 'WrongPass#5' }),
    });
    const lockData = (await lockRes.json()) as any;
    assert.equal(lockRes.status, 429);
    assert.equal(lockData.code, 'ACCOUNT_LOCKED');
    assert.ok(lockData.retryAfter > 60);

    // E. Even the CORRECT password is rejected while locked out
    const blockedGoodRes = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: mockTeacher.email, password: 'Correct#Pass2026' }),
    });
    const blockedGoodData = (await blockedGoodRes.json()) as any;
    assert.equal(blockedGoodRes.status, 429);
    assert.equal(blockedGoodData.code, 'ACCOUNT_LOCKED');

    // F. Honeypot field on /login immediately returns 403 BOT_VERIFICATION_FAILED
    const botRes = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: mockTeacher.email,
        password: 'Correct#Pass2026',
        website: 'http://evil-bot.example',
      }),
    });
    const botData = (await botRes.json()) as any;
    assert.equal(botRes.status, 403);
    assert.equal(botData.code, 'BOT_VERIFICATION_FAILED');
  } finally {
    (Teacher as any).findOne = origFindOne;
    if (origSecret !== undefined) process.env.TURNSTILE_SECRET_KEY = origSecret;
    resetInMemorySecurityStateForTests();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
