// ─── ALIX Disposable Email & Registration Protection Test Suite ──────────────
// Run via: pnpm --filter alix-realtime exec tsx src/tests/disposableEmail.test.ts

import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import type { AddressInfo } from 'node:net';
import bcrypt from 'bcryptjs';
import {
  DISPOSABLE_EMAIL_ERROR_CODE,
  DISPOSABLE_EMAIL_ERROR_MESSAGE,
  decodeCompressedDomainList,
  extractEmailDomain,
  getDisposableEmailStats,
  isDisposableDomain,
  isDisposableEmail,
  isValidEmailSyntax,
  preloadDisposableEmailDatabase,
  validateRegistrationEmail,
} from '../services/disposableEmail.js';
import {
  DISPOSABLE_BASE_COUNT,
  DISPOSABLE_BASE_LIST_DATE,
  DISPOSABLE_COUNT,
  DISPOSABLE_LIST_DATE,
} from '../data/disposableDomainsData.js';
import authRouter from '../routes/auth.js';
import { Teacher } from '../models/Teacher.js';
import { OtpToken } from '../models/OtpToken.js';

// ─── 1. Dataset Decompression & Metadata Integrity ──────────────────────────

test('decompresses GZIP/Base64 dataset and verifies exact unique domain count', () => {
  const stats = preloadDisposableEmailDatabase();
  assert.equal(stats.initialized, true);
  assert.equal(stats.initializationError, null);
  assert.equal(stats.baseListDate, '2026-12-17');
  assert.equal(stats.baseCount, 11752);
  assert.equal(stats.listDate, DISPOSABLE_LIST_DATE);
  assert.equal(stats.decodedCount, DISPOSABLE_COUNT);
  assert.ok(stats.decodedCount >= DISPOSABLE_BASE_COUNT, 'Dataset must retain or exceed base count');
});

test('handles malformed compressed payload safely', () => {
  assert.throws(() => decodeCompressedDomainList([]), /empty or invalid/i);
  assert.throws(() => decodeCompressedDomainList(['not-valid-gzip-base64!!!']));
});

// ─── 2. Legitimate Email Providers & Institutional Domains ──────────────────

test('allows Gmail, Outlook, Yahoo, and institutional emails', () => {
  const allowedEmails = [
    'educator@gmail.com',
    'Teacher.Name+alix@GMAIL.COM',
    'faculty@outlook.com',
    'instructor@yahoo.com',
    'dr.raju@srmap.edu.in',
    'professor@mit.edu',
    'dean@iitb.ac.in',
    'lecturer@ox.ac.uk',
    'headstrong.user@headstrong.de', // Removed as false positive in upstream 2026-12-26
  ];

  for (const email of allowedEmails) {
    assert.equal(isDisposableEmail(email), false, `Expected allowed: ${email}`);
    const result = validateRegistrationEmail(email);
    assert.equal(result.valid, true, `Expected valid registration email: ${email}`);
    assert.equal(result.normalizedEmail, email.trim().toLowerCase());
  }
});

// ─── 3. Known Disposable Domains & Case-Insensitivity & Subdomains ──────────

test('rejects known disposable domains from the database', () => {
  const disposableEmails = [
    'temp@mailinator.com',
    'throwaway@guerrillamail.com',
    'burner@10minutemail.com',
    'quick@yopmail.com',
    'user@0-mail.com',
    'subuser@sub.mailinator.com', // Subdomain of a blocked disposable domain
  ];

  for (const email of disposableEmails) {
    assert.equal(isDisposableEmail(email), true, `Expected disposable: ${email}`);
    const result = validateRegistrationEmail(email);
    assert.equal(result.valid, false);
    assert.equal(result.code, DISPOSABLE_EMAIL_ERROR_CODE);
    assert.equal(result.error, DISPOSABLE_EMAIL_ERROR_MESSAGE);
  }
});

test('rejects uppercase and mixed-case disposable domains', () => {
  const uppercaseCases = [
    'TEST@MAILINATOR.COM',
    '  Student@GuerrillaMail.COM  ',
    'ADMIN@10MINUTEMAIL.COM',
    'USER@SUB.YOPMAIL.COM',
  ];

  for (const email of uppercaseCases) {
    assert.equal(isDisposableEmail(email), true, `Expected disposable (case-insensitive): ${email}`);
    const result = validateRegistrationEmail(email);
    assert.equal(result.valid, false);
    assert.equal(result.code, DISPOSABLE_EMAIL_ERROR_CODE);
  }
});

// ─── 4. Custom Blocked Domains (Env + Parameter) ────────────────────────────

test('rejects custom blocked domains via BLOCKED_EMAIL_DOMAINS env and extra list', () => {
  const originalEnv = process.env.BLOCKED_EMAIL_DOMAINS;
  try {
    process.env.BLOCKED_EMAIL_DOMAINS = 'custom-burner.test, @another-temp.org ; *.wild-temp.io';

    assert.equal(isDisposableEmail('user@custom-burner.test'), true);
    assert.equal(isDisposableEmail('USER@SUB.CUSTOM-BURNER.TEST'), true);
    assert.equal(isDisposableEmail('person@another-temp.org'), true);
    assert.equal(isDisposableEmail('person@wild-temp.io'), true);
    assert.equal(isDisposableEmail('person@gmail.com'), false);

    const stats = getDisposableEmailStats();
    assert.equal(stats.customBlockedCount, 3);
  } finally {
    if (originalEnv === undefined) {
      delete process.env.BLOCKED_EMAIL_DOMAINS;
    } else {
      process.env.BLOCKED_EMAIL_DOMAINS = originalEnv;
    }
  }

  // Runtime extraBlockedDomains parameter
  assert.equal(isDisposableEmail('x@runtime-blocked.dev', ['runtime-blocked.dev']), true);
  assert.equal(isDisposableDomain('runtime-blocked.dev'), false);
});

// ─── 5. Invalid Email Syntax ────────────────────────────────────────────────

test('rejects invalid or malformed email addresses', () => {
  const invalidEmails = [
    '',
    '   ',
    'not-an-email',
    'missing-domain@',
    '@mailinator.com',
    'no-tld@localhost',
    'two@@gmail.com',
    'double..dot@gmail.com',
    'bad@domain..com',
    'space in@gmail.com',
  ];

  for (const email of invalidEmails) {
    assert.equal(isValidEmailSyntax(email), false, `Expected invalid syntax: "${email}"`);
    assert.equal(extractEmailDomain(email), null);
    const result = validateRegistrationEmail(email);
    assert.equal(result.valid, false);
    assert.equal(result.code, 'INVALID_EMAIL');
  }
});

// ─── 6. HTTP Registration Endpoints, Login & Verification Workflows ─────────

test('HTTP registration endpoints reject disposable emails without DB writes, while login & verification stay intact', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}/api/auth`;

  // Keep references to original Mongoose methods and restore cleanly in finally
  const origTeacherFindOne = Teacher.findOne;
  const origOtpFindOne = OtpToken.findOne;
  const origOtpDeleteOne = OtpToken.deleteOne;

  let teacherFindOneCalls = 0;

  try {
    (Teacher as any).findOne = async () => {
      teacherFindOneCalls++;
      return null;
    };

    // A. Direct POST /api/auth/send-otp (register) with disposable email -> 400 before DB query
    const otpRes = await fetch(`${baseUrl}/send-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'TEMP.USER@MAILINATOR.COM',
        purpose: 'register',
        name: 'Test Faculty',
      }),
    });
    const otpData = (await otpRes.json()) as any;
    assert.equal(otpRes.status, 400);
    assert.equal(otpData.code, DISPOSABLE_EMAIL_ERROR_CODE);
    assert.equal(otpData.error, DISPOSABLE_EMAIL_ERROR_MESSAGE);
    assert.equal(teacherFindOneCalls, 0, 'DB must not be queried when disposable email is rejected');

    // B. Direct POST /api/auth/register with disposable email -> 400, no user/token created
    const regRes = await fetch(`${baseUrl}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Attacker',
        email: 'attacker@guerrillamail.com',
        password: 'Password123',
        institution: 'Test Uni',
        department: 'CSE',
        verificationToken: 'fake-token',
      }),
    });
    const regData = (await regRes.json()) as any;
    assert.equal(regRes.status, 400);
    assert.equal(regData.code, DISPOSABLE_EMAIL_ERROR_CODE);
    assert.equal(regData.error, DISPOSABLE_EMAIL_ERROR_MESSAGE);
    assert.equal(regData.token, undefined);
    assert.equal(teacherFindOneCalls, 0);

    // C. Direct POST /api/auth/verify-otp (register) with disposable email -> 400
    const verifyBlockedRes = await fetch(`${baseUrl}/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'burner@10minutemail.com',
        code: '123456',
        purpose: 'register',
      }),
    });
    const verifyBlockedData = (await verifyBlockedRes.json()) as any;
    assert.equal(verifyBlockedRes.status, 400);
    assert.equal(verifyBlockedData.code, DISPOSABLE_EMAIL_ERROR_CODE);

    // D. Existing user login (POST /api/auth/login) remains completely unaffected
    const passwordHash = await bcrypt.hash('ValidPass123', 6);
    (Teacher as any).findOne = async (query: any) => {
      if (query?.email === 'existing.faculty@srmap.edu.in') {
        return {
          _id: '507f1f77bcf86cd799439011',
          name: 'Dr. Existing Faculty',
          email: 'existing.faculty@srmap.edu.in',
          passwordHash,
          institution: 'SRM-AP',
          department: 'CSE',
          subjects: ['Algorithms'],
          role: 'teacher',
          aiEnabled: false,
        };
      }
      return null;
    };

    const loginRes = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'existing.faculty@srmap.edu.in',
        password: 'ValidPass123',
      }),
    });
    const loginData = (await loginRes.json()) as any;
    assert.equal(loginRes.status, 200);
    assert.equal(loginData.success, true);
    assert.ok(typeof loginData.token === 'string' && loginData.token.length > 20);
    assert.equal(loginData.user.email, 'existing.faculty@srmap.edu.in');

    // E. Existing email verification workflow (POST /api/auth/verify-otp for legitimate email) works
    (OtpToken as any).findOne = () => ({
      sort: async () => ({
        _id: 'otp-id-1',
        email: 'new.faculty@srmap.edu.in',
        code: '654321',
        purpose: 'register',
        attempts: 0,
      }),
    });
    (OtpToken as any).deleteOne = async () => ({ deletedCount: 1 });

    const verifyOkRes = await fetch(`${baseUrl}/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'new.faculty@srmap.edu.in',
        code: '654321',
        purpose: 'register',
      }),
    });
    const verifyOkData = (await verifyOkRes.json()) as any;
    assert.equal(verifyOkRes.status, 200);
    assert.equal(verifyOkData.verified, true);
    assert.ok(typeof verifyOkData.verificationToken === 'string' && verifyOkData.verificationToken.length > 20);
  } finally {
    (Teacher as any).findOne = origTeacherFindOne;
    (OtpToken as any).findOne = origOtpFindOne;
    (OtpToken as any).deleteOne = origOtpDeleteOne;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
