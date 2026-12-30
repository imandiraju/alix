import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Teacher } from '../models/Teacher.js';
import { OtpToken } from '../models/OtpToken.js';
import { LEGACY_ADMIN_EMAIL, PLATFORM_ADMIN_EMAIL, sendOtpEmail } from '../services/mailer.js';
import {
  DISPOSABLE_EMAIL_ERROR_CODE,
  DISPOSABLE_EMAIL_ERROR_MESSAGE,
  isDisposableEmail,
  isValidEmailSyntax,
  validateRegistrationEmail,
} from '../services/disposableEmail.js';
import {
  checkAccountLockout,
  clearFailedLoginAttempts,
  createAuthRateLimiter,
  formatLockoutMessage,
  getPublicSecurityConfig,
  recordFailedLoginAttempt,
  validatePasswordStrength,
  verifyHumanRequest,
} from '../services/authSecurity.js';

const router = Router();
const JWT_SECRET = process.env.JWT_SECRET || 'alix-edtech-secret-jwt-key-2026';
const OTP_RESEND_COOLDOWN_MS = 25 * 1000;
const MAX_OTP_ATTEMPTS = 5;

const loginRateLimiter = createAuthRateLimiter({
  keyPrefix: 'auth-login',
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  message: 'Too many login attempts from your network. Please wait a few minutes and try again.',
});

const sendOtpRateLimiter = createAuthRateLimiter({
  keyPrefix: 'auth-send-otp',
  windowMs: 15 * 60 * 1000,
  maxRequests: 8,
  message: 'Too many verification code requests. Please wait a few minutes before requesting another code.',
});

const verifyOtpRateLimiter = createAuthRateLimiter({
  keyPrefix: 'auth-verify-otp',
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  message: 'Too many verification attempts. Please wait a few minutes and try again.',
});

const registerRateLimiter = createAuthRateLimiter({
  keyPrefix: 'auth-register',
  windowMs: 15 * 60 * 1000,
  maxRequests: 6,
  message: 'Too many registration attempts from your network. Please try again later.',
});

function serializeTeacher(teacher: any) {
  return {
    id: teacher._id,
    name: teacher.name,
    email: teacher.email,
    institution: teacher.institution,
    department: teacher.department,
    subjects: teacher.subjects,
    role: teacher.role,
    aiEnabled: teacher.role === 'admin' ? true : Boolean(teacher.aiEnabled),
    aiRequestStatus: teacher.aiRequestStatus || 'none',
    aiRequestedAt: teacher.aiRequestedAt || null,
    avatarInitials: (teacher.name || 'ED')
      .trim()
      .split(/\s+/)
      .map((n: string) => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2),
  };
}

// ─── Public Security Configuration (Turnstile & Password Policy) ───────────────

router.get('/security-config', (_req: Request, res: Response) => {
  return res.json(getPublicSecurityConfig());
});

// ─── Dispatch OTP via Google Apps Script ───────────────────────────────────────

router.post('/send-otp', sendOtpRateLimiter, async (req: Request, res: Response) => {
  try {
    const humanCheck = await verifyHumanRequest(req);
    if (!humanCheck.success) {
      return res.status(403).json({
        error: humanCheck.error,
        code: humanCheck.code,
      });
    }

    const { email, name, purpose: rawPurpose } = req.body;
    if (!email || typeof email !== 'string') {
      return res.status(400).json({ error: 'Email address is required.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    if (!isValidEmailSyntax(cleanEmail)) {
      return res.status(400).json({
        error: 'Please enter a valid email address.',
        code: 'INVALID_EMAIL',
      });
    }

    const purpose: 'login' | 'register' = rawPurpose === 'register' ? 'register' : 'login';

    // Reject temporary/disposable domains during registration before touching DB or sending email
    if (purpose === 'register') {
      const emailCheck = validateRegistrationEmail(cleanEmail);
      if (!emailCheck.valid) {
        return res.status(400).json({
          error: emailCheck.error,
          code: emailCheck.code,
        });
      }
    }

    const existingTeacher = await Teacher.findOne({ email: cleanEmail });

    // Strictly prevent sending login OTPs to unregistered accounts
    if (purpose === 'login' && !existingTeacher) {
      return res.status(404).json({
        error: 'No account found with this email. Please sign up first.',
        code: 'ACCOUNT_NOT_FOUND',
      });
    }

    // Strictly prevent sending signup OTPs for already-registered accounts
    if (purpose === 'register' && existingTeacher) {
      return res.status(409).json({
        error: 'An account already exists with this email. Please log in instead.',
        code: 'ACCOUNT_EXISTS',
      });
    }

    // Cooldown guard to prevent email spam
    const latestOtp = await OtpToken.findOne({ email: cleanEmail, purpose }).sort({ createdAt: -1 });
    if (latestOtp) {
      const elapsedMs = Date.now() - new Date(latestOtp.createdAt).getTime();
      if (elapsedMs < OTP_RESEND_COOLDOWN_MS) {
        const retryAfter = Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000);
        return res.status(429).json({
          error: `Please wait ${retryAfter}s before requesting a new code.`,
          code: 'OTP_COOLDOWN',
          retryAfter,
        });
      }
    }

    const code = Math.floor(100000 + Math.random() * 900000).toString();

    // Clean up old OTPs for this email & purpose and save new one
    await OtpToken.deleteMany({ email: cleanEmail, purpose });
    const savedOtp = await new OtpToken({ email: cleanEmail, code, purpose, attempts: 0 }).save();

    // Dispatch email via Google Apps Script Webhook
    const recipientName = existingTeacher?.name || (typeof name === 'string' && name.trim()) || 'Educator';
    const sent = await sendOtpEmail(cleanEmail, code, recipientName);
    if (!sent) {
      await OtpToken.deleteOne({ _id: savedOtp._id });
      return res.status(502).json({
        error: 'Could not deliver verification email right now. Please try again in a moment.',
      });
    }

    return res.json({
      success: true,
      message: `A 6-digit confirmation code was sent to ${cleanEmail}.`,
    });
  } catch (err: any) {
    console.error('[Send OTP Error]:', err);
    return res.status(500).json({ error: 'Failed to dispatch verification code.' });
  }
});

// ─── Verify OTP ───────────────────────────────────────────────────────────────

router.post('/verify-otp', verifyOtpRateLimiter, async (req: Request, res: Response) => {
  try {
    const { email, code, purpose: rawPurpose } = req.body;
    if (!email || !code) {
      return res.status(400).json({ error: 'Email and 6-digit code are required.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    const cleanCode = code.toString().replace(/\D/g, '').trim();
    if (!isValidEmailSyntax(cleanEmail) || cleanCode.length !== 6) {
      return res.status(400).json({ error: 'Enter a valid email and 6-digit code.' });
    }

    const purpose: 'login' | 'register' = rawPurpose === 'register' ? 'register' : 'login';

    if (purpose === 'register' && isDisposableEmail(cleanEmail)) {
      return res.status(400).json({
        error: DISPOSABLE_EMAIL_ERROR_MESSAGE,
        code: DISPOSABLE_EMAIL_ERROR_CODE,
      });
    }

    const record = await OtpToken.findOne({ email: cleanEmail, purpose }).sort({ createdAt: -1 });
    if (!record) {
      return res.status(400).json({
        error: 'Verification code expired or not found. Please request a new code.',
      });
    }

    if ((record.attempts || 0) >= MAX_OTP_ATTEMPTS) {
      await OtpToken.deleteOne({ _id: record._id });
      return res.status(429).json({
        error: 'Too many invalid attempts. Please request a fresh 6-digit code.',
      });
    }

    if (record.code !== cleanCode) {
      record.attempts = (record.attempts || 0) + 1;
      await record.save();
      const remaining = MAX_OTP_ATTEMPTS - record.attempts;
      return res.status(400).json({
        error:
          remaining > 0
            ? `Incorrect confirmation code (${remaining} ${remaining === 1 ? 'try' : 'tries'} left).`
            : 'Too many invalid attempts. Please request a fresh 6-digit code.',
      });
    }

    // Valid code — consume immediately
    await OtpToken.deleteOne({ _id: record._id });

    const teacher = await Teacher.findOne({ email: cleanEmail });

    if (purpose === 'login') {
      if (!teacher) {
        return res.status(404).json({
          error: 'No account found with this email. Please sign up first.',
          code: 'ACCOUNT_NOT_FOUND',
        });
      }

      // Verified OTP sign-in clears any temporary password lockout
      await clearFailedLoginAttempts(cleanEmail, teacher);

      const token = jwt.sign(
        { id: teacher._id, email: teacher.email, role: teacher.role },
        JWT_SECRET,
        { expiresIn: '7d' }
      );

      return res.json({
        success: true,
        verified: true,
        token,
        user: serializeTeacher(teacher),
      });
    }

    // Registration email verification flow
    if (teacher) {
      return res.status(409).json({
        error: 'An account already exists with this email. Please log in instead.',
        code: 'ACCOUNT_EXISTS',
      });
    }

    const verificationToken = jwt.sign(
      { email: cleanEmail, type: 'email_verified' },
      JWT_SECRET,
      { expiresIn: '15m' }
    );

    return res.json({
      success: true,
      verified: true,
      verificationToken,
    });
  } catch (err: any) {
    console.error('[Verify OTP Error]:', err);
    return res.status(500).json({ error: 'Verification failed.' });
  }
});

// ─── Register Teacher ─────────────────────────────────────────────────────────

router.post('/register', registerRateLimiter, async (req: Request, res: Response) => {
  try {
    // Reject obvious bot honeypot submissions
    if (typeof req.body?.website === 'string' && req.body.website.trim().length > 0) {
      return res.status(403).json({
        error: 'Automated submission blocked. Please try again.',
        code: 'BOT_VERIFICATION_FAILED',
      });
    }

    const { name, email, password, institution, department, subjects, verificationToken } = req.body;

    if (!name?.trim() || !email?.trim() || !password) {
      return res.status(400).json({ error: 'Name, email, and password are required.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    const emailCheck = validateRegistrationEmail(cleanEmail);
    if (!emailCheck.valid) {
      return res.status(400).json({
        error: emailCheck.error,
        code: emailCheck.code,
      });
    }

    const passwordCheck = validatePasswordStrength(password, {
      email: cleanEmail,
      name: name.trim(),
    });
    if (!passwordCheck.valid) {
      return res.status(400).json({
        error: passwordCheck.error,
        code: passwordCheck.code,
      });
    }

    // Verify that this email passed OTP verification
    if (!verificationToken || typeof verificationToken !== 'string') {
      return res.status(403).json({
        error: 'Email verification is required before creating an account.',
        code: 'EMAIL_NOT_VERIFIED',
      });
    }

    try {
      const decoded = jwt.verify(verificationToken, JWT_SECRET) as { email?: string; type?: string };
      if (decoded.type !== 'email_verified' || decoded.email !== cleanEmail) {
        return res.status(403).json({
          error: 'Email verification token does not match this email address.',
          code: 'EMAIL_NOT_VERIFIED',
        });
      }
    } catch {
      return res.status(403).json({
        error: 'Email verification expired. Please request a new verification code.',
        code: 'EMAIL_NOT_VERIFIED',
      });
    }

    const existing = await Teacher.findOne({ email: cleanEmail });
    if (existing) {
      return res.status(409).json({
        error: 'An educator account already exists with this email. Please log in instead.',
        code: 'ACCOUNT_EXISTS',
      });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const teacher = new Teacher({
      name: name.trim(),
      email: cleanEmail,
      passwordHash,
      institution: institution?.trim() || 'University Faculty',
      department: department?.trim() || 'Academic Department',
      subjects: Array.isArray(subjects) ? subjects : subjects ? [subjects] : [],
      role: 'teacher',
    });

    await teacher.save();

    const token = jwt.sign(
      { id: teacher._id, email: teacher.email, role: teacher.role },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    return res.status(201).json({
      success: true,
      token,
      user: serializeTeacher(teacher),
    });
  } catch (err: any) {
    console.error('[Auth Register Error]:', err);
    return res.status(500).json({ error: err.message || 'Registration failed' });
  }
});

// ─── Login Teacher ────────────────────────────────────────────────────────────

router.post('/login', loginRateLimiter, async (req: Request, res: Response) => {
  try {
    const humanCheck = await verifyHumanRequest(req);
    if (!humanCheck.success) {
      return res.status(403).json({
        error: humanCheck.error,
        code: humanCheck.code,
      });
    }

    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    if (!isValidEmailSyntax(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    // Check in-memory brute-force lockout before processing credentials
    const preLockout = checkAccountLockout(cleanEmail);
    if (preLockout.locked) {
      res.setHeader('Retry-After', String(preLockout.retryAfterSeconds));
      return res.status(429).json({
        error: preLockout.error,
        code: 'ACCOUNT_LOCKED',
        retryAfter: preLockout.retryAfterSeconds,
      });
    }

    // Direct Platform Admin verification hook (rkalixadmin@gmail.com)
    if (cleanEmail === PLATFORM_ADMIN_EMAIL && password === 'Ialix@123') {
      let admin = await Teacher.findOne({ email: PLATFORM_ADMIN_EMAIL });

      if (!admin && PLATFORM_ADMIN_EMAIL !== LEGACY_ADMIN_EMAIL) {
        const legacy = await Teacher.findOne({ email: LEGACY_ADMIN_EMAIL });
        if (legacy) {
          legacy.email = PLATFORM_ADMIN_EMAIL;
          legacy.role = 'admin';
          legacy.aiEnabled = true;
          await legacy.save();
          admin = legacy;
        }
      }

      if (!admin) {
        const salt = await bcrypt.genSalt(10);
        const passwordHash = await bcrypt.hash('Ialix@123', salt);
        admin = new Teacher({
          name: 'Platform Administrator',
          email: PLATFORM_ADMIN_EMAIL,
          passwordHash,
          institution: 'RKGlobal EdTech Headquarters',
          department: 'Executive Governance',
          subjects: ['System Administration'],
          role: 'admin',
          aiEnabled: true,
        });
        await admin.save();
      } else {
        const hasValidPass = await bcrypt.compare('Ialix@123', admin.passwordHash);
        if (admin.role !== 'admin' || !admin.aiEnabled || !hasValidPass) {
          admin.role = 'admin';
          admin.aiEnabled = true;
          if (!hasValidPass) {
            const salt = await bcrypt.genSalt(10);
            admin.passwordHash = await bcrypt.hash('Ialix@123', salt);
          }
          await admin.save();
        }
      }

      await clearFailedLoginAttempts(cleanEmail, admin);

      const token = jwt.sign(
        { id: admin._id, email: admin.email, role: 'admin' },
        JWT_SECRET,
        { expiresIn: '7d' }
      );

      return res.json({
        success: true,
        token,
        user: {
          ...serializeTeacher(admin),
          role: 'admin',
          aiEnabled: true,
          avatarInitials: 'PA',
        },
      });
    }

    const teacher = await Teacher.findOne({ email: cleanEmail });
    if (!teacher) {
      return res.status(404).json({
        error: 'No account found with this email. Please sign up first.',
        code: 'ACCOUNT_NOT_FOUND',
      });
    }

    // Check database-persisted account lockout
    const dbLockout = checkAccountLockout(cleanEmail, teacher);
    if (dbLockout.locked) {
      res.setHeader('Retry-After', String(dbLockout.retryAfterSeconds));
      return res.status(429).json({
        error: dbLockout.error,
        code: 'ACCOUNT_LOCKED',
        retryAfter: dbLockout.retryAfterSeconds,
      });
    }

    const isMatch = await bcrypt.compare(password, teacher.passwordHash);
    if (!isMatch) {
      const outcome = await recordFailedLoginAttempt(cleanEmail, teacher);
      if (outcome.locked) {
        res.setHeader('Retry-After', String(outcome.retryAfterSeconds));
        return res.status(429).json({
          error: formatLockoutMessage(outcome.retryAfterSeconds),
          code: 'ACCOUNT_LOCKED',
          retryAfter: outcome.retryAfterSeconds,
          remainingAttempts: 0,
        });
      }

      const attemptHint =
        outcome.remainingAttempts <= 2
          ? ` ${outcome.remainingAttempts} ${outcome.remainingAttempts === 1 ? 'attempt' : 'attempts'} remaining before temporary lockout.`
          : '';

      return res.status(401).json({
        error: `Incorrect password.${attemptHint || ' Please try again.'}`,
        code: 'INVALID_CREDENTIALS',
        remainingAttempts: outcome.remainingAttempts,
      });
    }

    await clearFailedLoginAttempts(cleanEmail, teacher);

    const token = jwt.sign(
      { id: teacher._id, email: teacher.email, role: teacher.role },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    return res.json({
      success: true,
      token,
      user: serializeTeacher(teacher),
    });
  } catch (err: any) {
    console.error('[Auth Login Error]:', err);
    return res.status(500).json({ error: err.message || 'Login failed' });
  }
});

// ─── Get Current Profile ──────────────────────────────────────────────────────

router.get('/me', async (req: Request, res: Response) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authorization token required' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, JWT_SECRET) as { id: string };

    const teacher = await Teacher.findById(decoded.id).select('-passwordHash');
    if (!teacher) {
      return res.status(404).json({ error: 'User not found' });
    }

    return res.json({
      success: true,
      user: serializeTeacher(teacher),
    });
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session token' });
  }
});

export default router;
