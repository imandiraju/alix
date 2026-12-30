import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import AlixLogo from '../components/common/AlixLogo';
import TurnstileWidget from '../components/common/TurnstileWidget';
import { useAuth } from '../context/AuthContext';
import { evaluatePasswordStrength, PASSWORD_MIN_LENGTH } from '../utils/passwordPolicy';
import {
  Building2,
  Mail,
  Lock,
  User,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  RotateCcw,
  Eye,
  EyeOff,
  AlertCircle,
  Check,
} from 'lucide-react';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DISPOSABLE_EMAIL_INLINE_MESSAGE =
  'Temporary email addresses are not supported. Please use your personal, institutional, or work email address.';

export const RegisterPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { isAuthenticated, register, sendOtp, verifyOtp } = useAuth();

  const initialEmail = searchParams.get('email') || '';

  const [formData, setFormData] = useState({
    name: '',
    email: initialEmail,
    institution: '',
    department: '',
    password: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileRequired, setTurnstileRequired] = useState(false);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  const [stage, setStage] = useState<'details' | 'otp_verify'>('details');
  const [otpDigits, setOtpDigits] = useState(['', '', '', '', '', '']);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const passwordStrength = evaluatePasswordStrength(formData.password, formData.email);

  // Redirect if already signed in
  useEffect(() => {
    if (isAuthenticated) {
      navigate('/dashboard', { replace: true });
    }
  }, [isAuthenticated, navigate]);

  // Leak-free resend cooldown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setTimeout(() => setResendCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [resendCooldown]);

  const clearError = () => {
    setError(null);
    setErrorCode(null);
  };

  const handleDetailsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = formData.name.trim();
    const trimmedEmail = formData.email.trim();
    const trimmedInst = formData.institution.trim();
    const trimmedDept = formData.department.trim();

    if (!trimmedName || !trimmedEmail || !trimmedInst || !trimmedDept) {
      setError('Please fill in all required fields.');
      setErrorCode(null);
      return;
    }
    if (!EMAIL_REGEX.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      setErrorCode('INVALID_EMAIL');
      return;
    }
    if (!passwordStrength.valid) {
      setError(passwordStrength.error || `Password must be at least ${PASSWORD_MIN_LENGTH} characters long.`);
      setErrorCode('WEAK_PASSWORD');
      return;
    }
    if (!agreeTerms) {
      setError('Please accept the terms to continue.');
      setErrorCode(null);
      return;
    }
    if (turnstileRequired && !turnstileToken) {
      setError('Please complete the Cloudflare security check to continue.');
      setErrorCode('BOT_VERIFICATION_FAILED');
      return;
    }

    setIsLoading(true);
    clearError();
    try {
      await sendOtp(trimmedEmail, 'register', trimmedName, {
        turnstileToken,
        website: honeypot,
      });
      setOtpDigits(['', '', '', '', '', '']);
      setStage('otp_verify');
      setResendCooldown(30);
    } catch (err: any) {
      const code = err.code || null;
      setErrorCode(code);
      setError(
        code === 'DISPOSABLE_EMAIL_NOT_ALLOWED'
          ? DISPOSABLE_EMAIL_INLINE_MESSAGE
          : err.message || 'Could not send verification code.'
      );
      setTurnstileResetKey((prev) => prev + 1);
      if (typeof err.retryAfter === 'number' && err.retryAfter > 0) {
        setResendCooldown(err.retryAfter);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || isLoading) return;
    if (turnstileRequired && !turnstileToken) {
      setStage('details');
      setError('Please complete the Cloudflare security check to resend your code.');
      setErrorCode('BOT_VERIFICATION_FAILED');
      setTurnstileResetKey((prev) => prev + 1);
      return;
    }
    setIsLoading(true);
    clearError();
    try {
      await sendOtp(formData.email.trim(), 'register', formData.name.trim(), {
        turnstileToken,
        website: honeypot,
      });
      setOtpDigits(['', '', '', '', '', '']);
      setResendCooldown(30);
    } catch (err: any) {
      const code = err.code || null;
      setErrorCode(code);
      setError(
        code === 'DISPOSABLE_EMAIL_NOT_ALLOWED'
          ? DISPOSABLE_EMAIL_INLINE_MESSAGE
          : err.message || 'Could not resend verification code.'
      );
      setTurnstileResetKey((prev) => prev + 1);
      if (typeof err.retryAfter === 'number' && err.retryAfter > 0) {
        setResendCooldown(err.retryAfter);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleOtpDigitChange = (index: number, val: string) => {
    const digitsOnly = val.replace(/\D/g, '');
    clearError();

    if (digitsOnly.length > 1) {
      const next = ['', '', '', '', '', ''];
      digitsOnly
        .slice(0, 6)
        .split('')
        .forEach((d, idx) => {
          next[idx] = d;
        });
      setOtpDigits(next);
      document.getElementById(`reg-otp-${Math.min(digitsOnly.length, 5)}`)?.focus();
      return;
    }

    const cleaned = digitsOnly.slice(-1);
    const updated = [...otpDigits];
    updated[index] = cleaned;
    setOtpDigits(updated);

    if (cleaned && index < 5) {
      document.getElementById(`reg-otp-${index + 1}`)?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = ['', '', '', '', '', ''];
    pasted.split('').forEach((d, idx) => {
      next[idx] = d;
    });
    setOtpDigits(next);
    clearError();
    document.getElementById(`reg-otp-${Math.min(pasted.length, 5)}`)?.focus();
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      document.getElementById(`reg-otp-${index - 1}`)?.focus();
    }
  };

  const handleVerifyAndComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = otpDigits.join('');
    if (code.length < 6) {
      setError('Enter the full 6-digit code.');
      setErrorCode(null);
      return;
    }

    setIsLoading(true);
    clearError();
    try {
      const result = await verifyOtp(formData.email.trim(), code, 'register');
      if (result.verified) {
        await register({
          ...formData,
          name: formData.name.trim(),
          email: formData.email.trim(),
          institution: formData.institution.trim(),
          department: formData.department.trim(),
          verificationToken: result.verificationToken,
          website: honeypot,
        });
        navigate('/dashboard', { replace: true });
      } else {
        setError('Invalid or expired code.');
      }
    } catch (err: any) {
      const code = err.code || null;
      setErrorCode(code);
      setError(
        code === 'DISPOSABLE_EMAIL_NOT_ALLOWED'
          ? DISPOSABLE_EMAIL_INLINE_MESSAGE
          : err.message || 'Verification failed.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const isEmailFieldError =
    stage === 'details' &&
    (errorCode === 'DISPOSABLE_EMAIL_NOT_ALLOWED' || errorCode === 'INVALID_EMAIL');

  const renderErrorBanner = () => {
    if (!error || isEmailFieldError) return null;
    return (
      <div
        role="alert"
        className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium text-center space-y-2"
      >
        <p>{error}</p>
        {errorCode === 'ACCOUNT_EXISTS' && (
          <Link
            to={`/login?email=${encodeURIComponent(formData.email.trim())}`}
            className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-[#46178F] hover:bg-[#3A127A] text-white font-bold text-xs transition-colors"
          >
            <span>Log in with this email</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen flex flex-col justify-between bg-gradient-to-br from-[#46178F] via-[#350F6E] to-[#1E0938] text-white select-none relative overflow-hidden">
      {/* Soft, calm ambient backdrop glows */}
      <div className="absolute -top-40 -left-40 w-[560px] h-[560px] bg-white/[0.04] rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -right-40 w-[620px] h-[620px] bg-[#00D2D3]/[0.08] rounded-full blur-3xl pointer-events-none" />

      {/* Clean Minimal Top Bar */}
      <header className="relative z-10 p-4 sm:p-6 flex items-center justify-between max-w-5xl mx-auto w-full">
        <Link to="/" className="transition-transform active:scale-95">
          <AlixLogo variant="white" size="md" withTagline={true} withCompanyTag={false} />
        </Link>
        <div className="flex items-center gap-2.5">
          <Link
            to="/join"
            className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white transition-colors"
          >
            <span className="flex items-center gap-0.5 text-[10px]">
              <span className="text-[#FF5C77]">▲</span>
              <span className="text-[#60A5FA]">◆</span>
              <span className="text-amber-300">●</span>
              <span className="text-emerald-300">■</span>
            </span>
            <span>Join PIN</span>
          </Link>
          <Link
            to="/login"
            className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border-b-[3px] border-slate-300 active:border-b-0 active:translate-y-0.5 text-[#46178F] font-heading font-bold text-xs transition-all shadow-sm"
          >
            Log in
          </Link>
        </div>
      </header>

      {/* Centered Clean Elevated Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-6">
        <div className="w-full max-w-[460px] bg-white text-slate-900 rounded-3xl shadow-[0_24px_60px_rgba(15,4,35,0.45)] p-7 sm:p-9 animate-scale-in">
          <div className="text-center mb-6">
            <h1 className="text-2xl font-heading font-extrabold text-slate-900 tracking-tight">
              {stage === 'details' ? 'Create your account' : 'Verify your email'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              {stage === 'details'
                ? 'Start hosting interactive ALIX sessions in minutes'
                : `Enter the 6-digit code sent to ${formData.email}`}
            </p>
          </div>

          {/* STAGE 1: Profile Details */}
          {stage === 'details' ? (
            <form onSubmit={handleDetailsSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Full name
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <User className="w-4 h-4" />
                    </div>
                    <input
                      type="text"
                      value={formData.name}
                      onChange={(e) => {
                        setFormData({ ...formData, name: e.target.value });
                        clearError();
                      }}
                      placeholder="Full name"
                      required
                      autoFocus
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#46178F] focus:ring-4 focus:ring-[#46178F]/10 text-sm text-slate-900 placeholder-slate-400 outline-none transition-all"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Email address
                  </label>
                  <div className="relative">
                    <div
                      className={`absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none ${
                        isEmailFieldError ? 'text-rose-500' : 'text-slate-400'
                      }`}
                    >
                      <Mail className="w-4 h-4" />
                    </div>
                    <input
                      id="reg-email"
                      type="email"
                      value={formData.email}
                      onChange={(e) => {
                        setFormData({ ...formData, email: e.target.value });
                        clearError();
                      }}
                      placeholder="you@university.edu"
                      required
                      aria-invalid={isEmailFieldError || undefined}
                      aria-describedby={isEmailFieldError ? 'reg-email-error' : undefined}
                      className={`w-full pl-9 pr-3 py-2.5 rounded-xl border text-sm text-slate-900 placeholder-slate-400 outline-none transition-all ${
                        isEmailFieldError
                          ? 'border-rose-400 bg-rose-50/50 focus:bg-white focus:border-rose-500 focus:ring-4 focus:ring-rose-500/15'
                          : 'border-slate-200 bg-slate-50 focus:bg-white focus:border-[#46178F] focus:ring-4 focus:ring-[#46178F]/10'
                      }`}
                    />
                  </div>
                </div>
              </div>

              {isEmailFieldError && error && (
                <div
                  id="reg-email-error"
                  role="alert"
                  className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium leading-snug"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  University / Institution
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <input
                    type="text"
                    value={formData.institution}
                    onChange={(e) => {
                      setFormData({ ...formData, institution: e.target.value });
                      clearError();
                    }}
                    placeholder="University or school name"
                    required
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#46178F] focus:ring-4 focus:ring-[#46178F]/10 text-sm text-slate-900 placeholder-slate-400 outline-none transition-all"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Department
                  </label>
                  <input
                    type="text"
                    value={formData.department}
                    onChange={(e) => {
                      setFormData({ ...formData, department: e.target.value });
                      clearError();
                    }}
                    placeholder="e.g. CSE"
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#46178F] focus:ring-4 focus:ring-[#46178F]/10 text-sm text-slate-900 placeholder-slate-400 outline-none transition-all"
                  />
                </div>

                <div>
                  <label htmlFor="reg-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Password <span className="text-slate-400 font-normal">(8+ chars)</span>
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <Lock className="w-4 h-4" />
                    </div>
                    <input
                      id="reg-password"
                      type={showPassword ? 'text' : 'password'}
                      value={formData.password}
                      onChange={(e) => {
                        setFormData({ ...formData, password: e.target.value });
                        clearError();
                      }}
                      placeholder="••••••••"
                      minLength={PASSWORD_MIN_LENGTH}
                      required
                      aria-invalid={errorCode === 'WEAK_PASSWORD' || undefined}
                      className={`w-full pl-9 pr-10 py-2.5 rounded-xl border text-sm text-slate-900 placeholder-slate-400 outline-none transition-all ${
                        errorCode === 'WEAK_PASSWORD'
                          ? 'border-rose-400 bg-rose-50/50 focus:bg-white focus:border-rose-500 focus:ring-4 focus:ring-rose-500/15'
                          : 'border-slate-200 bg-slate-50 focus:bg-white focus:border-[#46178F] focus:ring-4 focus:ring-[#46178F]/10'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              {/* Live Strong-Password Checklist */}
              {(formData.password.length > 0 || errorCode === 'WEAK_PASSWORD') && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-600">Password strength</span>
                    <span
                      className={`font-bold ${
                        passwordStrength.label === 'Strong'
                          ? 'text-emerald-600'
                          : passwordStrength.label === 'Good'
                          ? 'text-sky-600'
                          : passwordStrength.label === 'Fair'
                          ? 'text-amber-600'
                          : 'text-rose-600'
                      }`}
                    >
                      {passwordStrength.label}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
                    {[1, 2, 3, 4].map((bar) => {
                      const activeBars =
                        passwordStrength.label === 'Strong'
                          ? 4
                          : passwordStrength.label === 'Good'
                          ? 3
                          : passwordStrength.label === 'Fair'
                          ? 2
                          : formData.password.length > 0
                          ? 1
                          : 0;
                      const barColor =
                        passwordStrength.label === 'Strong'
                          ? 'bg-emerald-500'
                          : passwordStrength.label === 'Good'
                          ? 'bg-sky-500'
                          : passwordStrength.label === 'Fair'
                          ? 'bg-amber-400'
                          : 'bg-rose-400';
                      return (
                        <div
                          key={bar}
                          className={`h-1.5 rounded-full transition-colors ${
                            bar <= activeBars ? barColor : 'bg-slate-200'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {[
                      { ok: passwordStrength.minLength, label: '8+ chars' },
                      { ok: passwordStrength.hasUpper, label: 'A–Z' },
                      { ok: passwordStrength.hasLower, label: 'a–z' },
                      { ok: passwordStrength.hasNumber, label: '0–9' },
                      { ok: passwordStrength.hasSpecial, label: '!@#$' },
                    ].map((rule) => (
                      <span
                        key={rule.label}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors ${
                          rule.ok
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : 'bg-white border-slate-200 text-slate-500'
                        }`}
                      >
                        {rule.ok && <Check className="w-3 h-3" />}
                        <span>{rule.label}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Invisible bot honeypot field */}
              <div className="sr-only" aria-hidden="true">
                <label htmlFor="reg-website">Website</label>
                <input
                  id="reg-website"
                  type="text"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                />
              </div>

              <TurnstileWidget
                action="register"
                resetKey={turnstileResetKey}
                onTokenChange={setTurnstileToken}
                onRequirementChange={setTurnstileRequired}
              />

              <div className="pt-1">
                <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={agreeTerms}
                    onChange={(e) => {
                      setAgreeTerms(e.target.checked);
                      clearError();
                    }}
                    className="mt-0.5 rounded accent-[#46178F] w-4 h-4 cursor-pointer shrink-0"
                  />
                  <span>I accept the terms of service and privacy policy.</span>
                </label>
              </div>

              {renderErrorBanner()}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3.5 px-6 rounded-xl bg-[#46178F] hover:bg-[#3A127A] border-b-4 border-[#270A56] active:border-b-0 active:translate-y-1 text-white font-heading font-bold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <span>{isLoading ? 'Sending code...' : 'Sign up'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : (
            /* STAGE 2: OTP Verification */
            <form onSubmit={handleVerifyAndComplete} className="space-y-4 animate-scale-in">
              <div className="p-3.5 rounded-xl bg-purple-50 border border-purple-100 text-xs">
                <div className="flex items-center justify-between font-semibold text-[#46178F] mb-1">
                  <span className="flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Verification code sent</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setStage('details');
                      setOtpDigits(['', '', '', '', '', '']);
                      clearError();
                    }}
                    className="text-[11px] underline cursor-pointer"
                  >
                    Edit
                  </button>
                </div>
                <p className="text-slate-600 text-[11px]">
                  Enter the 6-digit code sent to <strong className="text-slate-900">{formData.email}</strong>
                </p>
              </div>

              <div className="flex justify-center gap-2">
                {otpDigits.map((d, i) => (
                  <input
                    key={i}
                    id={`reg-otp-${i}`}
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={d}
                    onChange={(e) => handleOtpDigitChange(i, e.target.value)}
                    onPaste={handleOtpPaste}
                    onKeyDown={(e) => handleOtpKeyDown(i, e)}
                    className="w-11 h-12 text-center text-xl font-mono font-bold rounded-xl border-2 border-slate-200 bg-slate-50 focus:bg-white focus:border-[#46178F] focus:ring-4 focus:ring-[#46178F]/10 outline-none text-[#46178F] transition-all"
                    autoFocus={i === 0}
                  />
                ))}
              </div>

              {renderErrorBanner()}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3.5 px-6 rounded-xl bg-[#46178F] hover:bg-[#3A127A] border-b-4 border-[#270A56] active:border-b-0 active:translate-y-1 text-white font-heading font-bold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <span>{isLoading ? 'Verifying...' : 'Verify & continue'}</span>
                <CheckCircle2 className="w-4 h-4" />
              </button>

              <div className="flex items-center justify-center text-xs pt-1">
                <button
                  type="button"
                  disabled={resendCooldown > 0 || isLoading}
                  onClick={handleResendOtp}
                  className="text-[#46178F] hover:underline font-semibold disabled:text-slate-400 flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}</span>
                </button>
              </div>
            </form>
          )}

          <div className="mt-6 pt-5 border-t border-slate-100 text-center text-xs text-slate-500">
            <span>Already have an account? </span>
            <Link to="/login" className="font-bold text-[#46178F] hover:underline">
              Log in
            </Link>
          </div>
        </div>
      </main>

      {/* Quiet Bottom Footer */}
      <footer className="relative z-10 p-4 text-center text-xs text-white/65 flex flex-wrap items-center justify-center gap-2">
        <span>Active Learning Platform • RKGlobal EdTech</span>
        <span>•</span>
        <Link to="/" className="hover:text-white transition-colors">Terms</Link>
        <span>•</span>
        <Link to="/" className="hover:text-white transition-colors">Privacy</Link>
      </footer>
    </div>
  );
};

export default RegisterPage;
