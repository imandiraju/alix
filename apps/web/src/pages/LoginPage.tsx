import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import AlixLogo from '../components/common/AlixLogo';
import TurnstileWidget from '../components/common/TurnstileWidget';
import { useAuth } from '../context/AuthContext';
import {
  Lock,
  Mail,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  RotateCcw,
  Eye,
  EyeOff,
  ShieldAlert,
} from 'lucide-react';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { isAuthenticated, login, sendOtp, verifyOtp } = useAuth();

  const redirectPath = searchParams.get('redirect') || '/dashboard';
  const initialEmail = searchParams.get('email') || '';

  const [authMode, setAuthMode] = useState<'otp' | 'password'>('password');
  const [otpStep, setOtpStep] = useState<'request' | 'verify'>('request');
  const [otpDigits, setOtpDigits] = useState(['', '', '', '', '', '']);
  const [resendCooldown, setResendCooldown] = useState(0);

  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileRequired, setTurnstileRequired] = useState(false);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [lockoutSeconds, setLockoutSeconds] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  // Redirect if already signed in
  useEffect(() => {
    if (isAuthenticated) {
      navigate(redirectPath, { replace: true });
    }
  }, [isAuthenticated, navigate, redirectPath]);

  // Leak-free resend cooldown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setTimeout(() => setResendCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [resendCooldown]);

  // Live brute-force lockout countdown timer
  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const id = window.setTimeout(() => setLockoutSeconds((prev) => Math.max(0, prev - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [lockoutSeconds]);

  const formatCountdown = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const clearError = () => {
    setError(null);
    setErrorCode(null);
  };

  const handleRequestOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanedEmail = email.trim();
    if (!cleanedEmail || !EMAIL_REGEX.test(cleanedEmail)) {
      setError('Please enter a valid email address.');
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
      await sendOtp(cleanedEmail, 'login', undefined, {
        turnstileToken,
        website: honeypot,
      });
      setOtpDigits(['', '', '', '', '', '']);
      setOtpStep('verify');
      setResendCooldown(30);
    } catch (err: any) {
      setError(err.message || 'Failed to send code. Please retry.');
      setErrorCode(err.code || null);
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

    // Handle multi-digit paste/autofill directly into an input
    if (digitsOnly.length > 1) {
      const next = ['', '', '', '', '', ''];
      digitsOnly
        .slice(0, 6)
        .split('')
        .forEach((d, idx) => {
          next[idx] = d;
        });
      setOtpDigits(next);
      const focusIdx = Math.min(digitsOnly.length, 5);
      document.getElementById(`otp-box-${focusIdx}`)?.focus();
      return;
    }

    const cleaned = digitsOnly.slice(-1);
    const updated = [...otpDigits];
    updated[index] = cleaned;
    setOtpDigits(updated);

    if (cleaned && index < 5) {
      document.getElementById(`otp-box-${index + 1}`)?.focus();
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
    document.getElementById(`otp-box-${Math.min(pasted.length, 5)}`)?.focus();
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      document.getElementById(`otp-box-${index - 1}`)?.focus();
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = otpDigits.join('');
    if (code.length < 6) {
      setError('Enter the complete 6-digit code.');
      setErrorCode(null);
      return;
    }

    setIsLoading(true);
    clearError();
    try {
      const result = await verifyOtp(email.trim(), code, 'login');
      if (result.verified && result.user) {
        navigate(redirectPath, { replace: true });
      } else {
        setError('No account found with this email. Please sign up first.');
        setErrorCode('ACCOUNT_NOT_FOUND');
      }
    } catch (err: any) {
      setError(err.message || 'Verification failed.');
      setErrorCode(err.code || null);
    } finally {
      setIsLoading(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedEmail = email.trim();
    if (!cleanedEmail || !EMAIL_REGEX.test(cleanedEmail)) {
      setError('Please enter a valid email address.');
      setErrorCode(null);
      return;
    }
    if (!password) {
      setError('Enter your password.');
      setErrorCode(null);
      return;
    }

    if (lockoutSeconds > 0) {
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
      await login(cleanedEmail, password, {
        turnstileToken,
        website: honeypot,
      });
      navigate(redirectPath, { replace: true });
    } catch (err: any) {
      setError(err.message || 'Invalid credentials.');
      setErrorCode(err.code || null);
      setTurnstileResetKey((prev) => prev + 1);
      if (
        (err.code === 'ACCOUNT_LOCKED' || err.code === 'RATE_LIMITED') &&
        typeof err.retryAfter === 'number' &&
        err.retryAfter > 0
      ) {
        setLockoutSeconds(err.retryAfter);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const renderErrorBanner = () => {
    if (!error) return null;
    const isLocked = errorCode === 'ACCOUNT_LOCKED' || errorCode === 'RATE_LIMITED';
    return (
      <div
        role="alert"
        className={`p-3 rounded-xl border text-xs font-medium text-center space-y-2 ${
          isLocked
            ? 'bg-amber-50 border-amber-200 text-amber-900'
            : 'bg-rose-50 border-rose-200 text-rose-700'
        }`}
      >
        <div className="flex items-start justify-center gap-1.5">
          {isLocked && <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />}
          <p>{error}</p>
        </div>
        {isLocked && lockoutSeconds > 0 && (
          <p className="text-[11px] font-mono font-bold text-amber-700 tabular-nums">
            Try password again in {formatCountdown(lockoutSeconds)}
          </p>
        )}
        {errorCode === 'ACCOUNT_LOCKED' && authMode === 'password' && (
          <button
            type="button"
            onClick={() => {
              setAuthMode('otp');
              setOtpStep('request');
              setTurnstileResetKey((prev) => prev + 1);
              clearError();
            }}
            className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-[#46178F] hover:bg-[#3A127A] text-white font-bold text-xs transition-colors cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Sign in with Email OTP instead</span>
          </button>
        )}
        {errorCode === 'ACCOUNT_NOT_FOUND' && (
          <Link
            to={`/register?email=${encodeURIComponent(email.trim())}`}
            className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-[#46178F] hover:bg-[#3A127A] text-white font-bold text-xs transition-colors"
          >
            <span>Sign up with this email</span>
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
            to="/register"
            className="px-4 py-2 rounded-xl bg-[#00D2D3] hover:bg-[#00BEBF] border-b-[3px] border-[#008C8C] active:border-b-0 active:translate-y-0.5 text-slate-950 font-heading font-bold text-xs transition-all shadow-sm"
          >
            Sign up
          </Link>
        </div>
      </header>

      {/* Centered Clean Elevated Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-6">
        <div className="w-full max-w-[420px] bg-white text-slate-900 rounded-3xl shadow-[0_24px_60px_rgba(15,4,35,0.45)] p-7 sm:p-9 animate-scale-in">
          <div className="text-center mb-6">
            <h1 className="text-2xl font-heading font-extrabold text-slate-900 tracking-tight">
              Welcome back
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Sign in to host quizzes and view live insights
            </p>
          </div>

          {searchParams.get('redirect') && (
            <div className="mb-5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Please sign in to continue to your activity</span>
            </div>
          )}

          {/* Clean Mode Switcher */}
          <div className="grid grid-cols-2 bg-slate-100 p-1 rounded-xl mb-6 text-xs">
            <button
              type="button"
              onClick={() => {
                setAuthMode('password');
                clearError();
              }}
              className={`py-2 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                authMode === 'password'
                  ? 'bg-white text-slate-900 shadow-xs font-bold'
                  : 'text-slate-500 hover:text-slate-800 font-medium'
              }`}
            >
              <Lock className="w-3.5 h-3.5 text-[#46178F]" />
              <span>Password</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('otp');
                clearError();
              }}
              className={`py-2 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                authMode === 'otp'
                  ? 'bg-white text-slate-900 shadow-xs font-bold'
                  : 'text-slate-500 hover:text-slate-800 font-medium'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5 text-[#00A6A6]" />
              <span>Email OTP</span>
            </button>
          </div>

          {/* MODE 1: Email OTP */}
          {authMode === 'otp' && (
            <>
              {otpStep === 'request' ? (
                <form onSubmit={handleRequestOtp} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Email address
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Mail className="w-4 h-4" />
                      </div>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          clearError();
                        }}
                        placeholder="you@university.edu"
                        required
                        className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#46178F] focus:ring-4 focus:ring-[#46178F]/10 outline-none text-sm text-slate-900 placeholder-slate-400 transition-all"
                      />
                    </div>
                  </div>

                  {/* Invisible bot honeypot field */}
                  <div className="sr-only" aria-hidden="true">
                    <label htmlFor="otp-website">Website</label>
                    <input
                      id="otp-website"
                      type="text"
                      name="website"
                      tabIndex={-1}
                      autoComplete="off"
                      value={honeypot}
                      onChange={(e) => setHoneypot(e.target.value)}
                    />
                  </div>

                  <TurnstileWidget
                    action="otp"
                    resetKey={turnstileResetKey}
                    onTokenChange={setTurnstileToken}
                    onRequirementChange={setTurnstileRequired}
                  />

                  {renderErrorBanner()}

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-3.5 px-6 rounded-xl bg-[#46178F] hover:bg-[#3A127A] border-b-4 border-[#270A56] active:border-b-0 active:translate-y-1 text-white font-heading font-bold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <span>{isLoading ? 'Sending code...' : 'Send login code'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyOtp} className="space-y-4 animate-scale-in">
                  <div className="p-3.5 rounded-xl bg-purple-50 border border-purple-100 text-xs">
                    <div className="flex items-center justify-between font-semibold text-[#46178F] mb-1">
                      <span className="flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5" />
                        <span>Code sent</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setOtpStep('request');
                          setOtpDigits(['', '', '', '', '', '']);
                          clearError();
                        }}
                        className="text-[11px] underline cursor-pointer"
                      >
                        Change
                      </button>
                    </div>
                    <p className="text-slate-600 text-[11px]">
                      Enter the 6-digit code sent to <strong className="text-slate-900">{email}</strong>
                    </p>
                  </div>

                  <div className="flex justify-center gap-2">
                    {otpDigits.map((digit, idx) => (
                      <input
                        key={idx}
                        id={`otp-box-${idx}`}
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={digit}
                        onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                        onPaste={handleOtpPaste}
                        onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                        className="w-11 h-12 text-center text-xl font-mono font-bold rounded-xl border-2 border-slate-200 bg-slate-50 focus:bg-white focus:border-[#46178F] focus:ring-4 focus:ring-[#46178F]/10 outline-none text-[#46178F] transition-all"
                        autoFocus={idx === 0}
                      />
                    ))}
                  </div>

                  {renderErrorBanner()}

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-3.5 px-6 rounded-xl bg-[#46178F] hover:bg-[#3A127A] border-b-4 border-[#270A56] active:border-b-0 active:translate-y-1 text-white font-heading font-bold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <span>{isLoading ? 'Verifying...' : 'Verify & log in'}</span>
                    <CheckCircle2 className="w-4 h-4" />
                  </button>

                  <div className="flex items-center justify-center text-xs pt-1">
                    <button
                      type="button"
                      disabled={resendCooldown > 0 || isLoading}
                      onClick={() => handleRequestOtp()}
                      className="text-[#46178F] hover:underline font-semibold disabled:text-slate-400 flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}</span>
                    </button>
                  </div>
                </form>
              )}
            </>
          )}

          {/* MODE 2: Password */}
          {authMode === 'password' && (
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Email address
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Mail className="w-4 h-4" />
                  </div>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      clearError();
                    }}
                    placeholder="you@university.edu"
                    required
                    autoFocus
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#46178F] focus:ring-4 focus:ring-[#46178F]/10 outline-none text-sm text-slate-900 placeholder-slate-400 transition-all"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-700">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('otp');
                      clearError();
                    }}
                    className="text-xs text-[#46178F] hover:underline cursor-pointer font-medium"
                  >
                    Use email OTP
                  </button>
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearError();
                    }}
                    placeholder="••••••••"
                    required
                    className="w-full pl-10 pr-11 py-3 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#46178F] focus:ring-4 focus:ring-[#46178F]/10 outline-none text-sm text-slate-900 placeholder-slate-400 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

                  {/* Invisible bot honeypot field */}
                  <div className="sr-only" aria-hidden="true">
                    <label htmlFor="login-website">Website</label>
                    <input
                      id="login-website"
                      type="text"
                      name="website"
                      tabIndex={-1}
                      autoComplete="off"
                      value={honeypot}
                      onChange={(e) => setHoneypot(e.target.value)}
                    />
                  </div>

                  <TurnstileWidget
                    action="login"
                    resetKey={turnstileResetKey}
                    onTokenChange={setTurnstileToken}
                    onRequirementChange={setTurnstileRequired}
                  />

                  {renderErrorBanner()}

                  <button
                    type="submit"
                    disabled={isLoading || lockoutSeconds > 0}
                    className="w-full py-3.5 px-6 rounded-xl bg-[#46178F] hover:bg-[#3A127A] border-b-4 border-[#270A56] active:border-b-0 active:translate-y-1 text-white font-heading font-bold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <span>
                      {lockoutSeconds > 0
                        ? `Locked (${formatCountdown(lockoutSeconds)})`
                        : isLoading
                        ? 'Signing in...'
                        : 'Log in'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
            </form>
          )}

          {/* Subtle Footer Link */}
          <div className="mt-6 pt-5 border-t border-slate-100 text-center text-xs text-slate-500">
            <span>Don't have an account? </span>
            <Link to="/register" className="font-bold text-[#46178F] hover:underline">
              Sign up free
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

export default LoginPage;
