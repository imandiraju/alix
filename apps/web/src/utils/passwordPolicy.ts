// ─── Shared Frontend Password Strength Policy Helper ─────────────────────────
// Mirrors backend `apps/realtime/src/services/authSecurity.ts` rules so users
// get instant, friendly inline feedback while backend remains authoritative.

export const PASSWORD_MIN_LENGTH = 8;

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

export interface PasswordRuleStatus {
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
  notCommon: boolean;
  notContainingEmail: boolean;
  score: number; // 0..5
  label: 'Empty' | 'Weak' | 'Fair' | 'Good' | 'Strong';
  valid: boolean;
  error: string | null;
}

export function evaluatePasswordStrength(password: string, email?: string): PasswordRuleStatus {
  const lower = password.toLowerCase();
  const emailLocal = email ? email.split('@')[0]?.toLowerCase().trim() : '';

  const minLength = password.length >= PASSWORD_MIN_LENGTH;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(password);
  const notCommon = password.length === 0 || !COMMON_WEAK_PASSWORDS.has(lower);
  const notContainingEmail = !(emailLocal && emailLocal.length >= 4 && lower.includes(emailLocal));

  const coreCount = [minLength, hasUpper, hasLower, hasNumber, hasSpecial].filter(Boolean).length;

  let label: PasswordRuleStatus['label'] = 'Empty';
  if (password.length > 0) {
    if (!notCommon || !notContainingEmail || coreCount <= 2) label = 'Weak';
    else if (coreCount === 3) label = 'Fair';
    else if (coreCount === 4) label = 'Good';
    else label = 'Strong';
  }

  let error: string | null = null;
  if (!minLength) {
    error = `Password must be at least ${PASSWORD_MIN_LENGTH} characters long.`;
  } else if (!hasUpper || !hasLower || !hasNumber || !hasSpecial) {
    const missing: string[] = [];
    if (!hasUpper) missing.push('an uppercase letter');
    if (!hasLower) missing.push('a lowercase letter');
    if (!hasNumber) missing.push('a number');
    if (!hasSpecial) missing.push('a special character');
    error = `Password must include ${missing.join(', ')}.`;
  } else if (!notCommon) {
    error = 'This password is too common. Please choose a stronger password.';
  } else if (!notContainingEmail) {
    error = 'Password should not contain your email address.';
  }

  return {
    minLength,
    hasUpper,
    hasLower,
    hasNumber,
    hasSpecial,
    notCommon,
    notContainingEmail,
    score: password.length === 0 ? 0 : coreCount,
    label,
    valid: error === null,
    error,
  };
}
