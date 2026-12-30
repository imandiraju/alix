import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import AlixLogo from '../components/common/AlixLogo';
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
  Sparkles,
  Gift,
  ShieldCheck,
  Swords,
  Crown,
} from 'lucide-react';

/**
 * Lightweight Neon Gaming Arena Backdrop
 * Matches the Landing Page aesthetic with zero WebGL overhead.
 */
const AuthArenaBackdrop: React.FC = () => {
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none select-none z-0" aria-hidden="true">
      <svg className="w-full h-full opacity-35" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
        <defs>
          <pattern id="login-arena-grid" width="48" height="48" patternUnits="userSpaceOnUse">
            <path d="M 48 0 L 0 0 0 48" fill="none" stroke="rgba(167, 139, 250, 0.22)" strokeWidth="1" />
            <circle cx="0" cy="0" r="1.5" fill="rgba(34, 211, 238, 0.45)" />
          </pattern>
          <radialGradient id="login-arena-glow" cx="50%" cy="35%" r="60%">
            <stop offset="0%" stopColor="#6D28D9" stopOpacity="0.45" />
            <stop offset="55%" stopColor="#2E1065" stopOpacity="0.2" />
            <stop offset="100%" stopColor="#0E041E" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="100%" height="100%" fill="url(#login-arena-grid)" />
        <rect width="100%" height="100%" fill="url(#login-arena-glow)" />
      </svg>

      {/* Ambient Arcade Glow Orbs */}
      <div className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-[#E21B5A]/20 blur-[110px]" />
      <div className="absolute top-1/3 -right-24 w-[420px] h-[420px] rounded-full bg-[#00D2D3]/18 blur-[120px]" />
      <div className="absolute -bottom-28 left-1/3 w-96 h-96 rounded-full bg-[#7C3AED]/25 blur-[110px]" />

      {/* Floating Tactile Game Controller Symbols */}
      <div className="hidden lg:flex absolute top-24 left-12 w-12 h-12 rounded-2xl bg-[#E21B3C]/20 border border-[#E21B3C]/40 items-center justify-center text-[#FF5C77] text-xl font-black rotate-12 shadow-lg animate-bounce">
        ▲
      </div>
      <div className="hidden lg:flex absolute bottom-20 left-20 w-11 h-11 rounded-2xl bg-[#1368CE]/20 border border-[#3B82F6]/40 items-center justify-center text-[#60A5FA] text-xl font-black -rotate-12 shadow-lg">
        ◆
      </div>
      <div className="hidden lg:flex absolute top-28 right-16 w-12 h-12 rounded-2xl bg-[#D89E00]/20 border border-amber-400/40 items-center justify-center text-amber-300 text-xl font-black -rotate-6 shadow-lg">
        ●
      </div>
      <div className="hidden lg:flex absolute bottom-20 right-16 w-11 h-11 rounded-2xl bg-[#26890C]/20 border border-emerald-400/40 items-center justify-center text-emerald-300 text-xl font-black rotate-12 shadow-lg">
        ■
      </div>
    </div>
  );
};

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { login, sendOtp, verifyOtp } = useAuth();

  const redirectPath = searchParams.get('redirect') || '/dashboard';

  // Login Mode: 'password' | 'otp'
  const [authMode, setAuthMode] = useState<'otp' | 'password'>('password');

  // OTP State
  const [otpStep, setOtpStep] = useState<'request' | 'verify'>('request');
  const [otpDigits, setOtpDigits] = useState(['', '', '', '', '', '']);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Form Fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Handle Requesting OTP
  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setError('Enter your email address.');
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      await sendOtp(email);
      setOtpStep('verify');
      setResendCooldown(30);

      const timer = setInterval(() => {
        setResendCooldown((prev) => {
          if (prev <= 1) {
            clearInterval(timer);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } catch (err: any) {
      setError(err.message || 'Failed to send code. Please retry.');
    } finally {
      setIsLoading(false);
    }
  };

  // Handle OTP digit box change
  const handleOtpDigitChange = (index: number, val: string) => {
    const cleaned = val.replace(/\D/g, '').slice(-1);
    const updated = [...otpDigits];
    updated[index] = cleaned;
    setOtpDigits(updated);
    setError(null);

    if (cleaned && index < 5) {
      document.getElementById(`otp-box-${index + 1}`)?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      document.getElementById(`otp-box-${index - 1}`)?.focus();
    }
  };

  // Handle Verify OTP
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = otpDigits.join('');
    if (code.length < 6) {
      setError('Enter the complete 6-digit code.');
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const result = await verifyOtp(email, code);
      if (result.verified) {
        navigate(redirectPath);
      } else {
        setError('Invalid or expired code.');
      }
    } catch (err: any) {
      setError(err.message || 'Verification failed.');
    } finally {
      setIsLoading(false);
    }
  };

  // Handle Password Submit
  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setError('Enter your email address.');
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      await login(email, password);
      navigate(redirectPath);
    } catch (err: any) {
      setError(err.message || 'Invalid credentials.');
    } finally {
      setIsLoading(false);
    }
  };

  const arenaHighlights = [
    {
      icon: Gift,
      title: 'ALIX Mystery Vaults',
      desc: 'Trigger surprise 2x/3x multipliers, Aegis Shields & bonus chests mid-quiz.',
      iconBg: 'bg-amber-500 shadow-[0_3px_0_#92400E]',
    },
    {
      icon: Sparkles,
      title: 'ALIX AI Quiz Studio',
      desc: 'Turn lecture PDFs, Word docs, or slides into grounded live quizzes in seconds.',
      iconBg: 'bg-[#7C3AED] shadow-[0_3px_0_#3B0764]',
    },
    {
      icon: ShieldCheck,
      title: 'Anti-Proxy Rosters',
      desc: 'Whitelist verified class roll numbers and export instant attendance reports.',
      iconBg: 'bg-[#26890C] shadow-[0_3px_0_#154F06]',
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-[#130529] via-[#260D52] to-[#110628] text-white select-none relative overflow-hidden">
      {/* Neon Arena Backdrop */}
      <AuthArenaBackdrop />

      {/* Top Arcade Header */}
      <header className="relative z-10 p-4 sm:p-6 flex items-center justify-between max-w-6xl mx-auto w-full">
        <Link to="/" className="transition-transform active:scale-95">
          <AlixLogo variant="white" size="md" withTagline={true} withCompanyTag={false} />
        </Link>
        <div className="flex items-center gap-2.5">
          <Link
            to="/join"
            className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 border-b-4 border-b-black/40 active:border-b active:translate-y-0.5 text-xs font-heading font-bold text-white backdrop-blur-sm transition-all cursor-pointer"
          >
            <span className="flex items-center gap-0.5 text-[10px]">
              <span className="text-[#FF5C77]">▲</span>
              <span className="text-[#60A5FA]">◆</span>
              <span className="text-amber-300">●</span>
              <span className="text-emerald-300">■</span>
            </span>
            <span>Join with PIN</span>
          </Link>
          <Link
            to="/register"
            className="px-4 py-2 rounded-xl bg-[#00D2D3] hover:bg-[#00BDBD] border-b-4 border-[#008C8C] active:border-b-0 active:translate-y-1 text-slate-950 font-heading font-black text-xs transition-all shadow-lg cursor-pointer"
          >
            Sign up FREE
          </Link>
        </div>
      </header>

      {/* Main Split Arena */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-6 sm:py-10">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left Side: Host Command Showcase (Desktop) */}
          <div className="hidden lg:block lg:col-span-6 space-y-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/10 border border-white/15 text-cyan-300 text-xs font-heading font-black uppercase tracking-wider">
                <Crown className="w-3.5 h-3.5 text-amber-300" />
                <span>Educator Command Console</span>
              </div>
              <h1 className="text-4xl xl:text-5xl font-heading font-black text-white tracking-tight leading-[1.08] drop-shadow-md">
                Enter the{' '}
                <span className="bg-gradient-to-r from-[#22D3EE] via-[#A78BFA] to-[#FBBF24] bg-clip-text text-transparent">
                  Host Arena.
                </span>
              </h1>
              <p className="text-sm xl:text-base text-purple-100/85 leading-relaxed font-medium max-w-md">
                Sign in to launch live PIN sessions, control projector leaderboards, and review real-time student analytics.
              </p>
            </div>

            <div className="space-y-3 pt-1">
              {arenaHighlights.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="flex items-start gap-3.5 p-3.5 rounded-2xl bg-white/5 border border-white/15 backdrop-blur-md hover:bg-white/10 transition-all"
                  >
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0 ${item.iconBg}`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-heading font-black text-white">{item.title}</div>
                      <p className="text-xs text-purple-200/85 leading-relaxed mt-0.5">{item.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Side: Tactile 3D Arcade Login Card */}
          <div className="lg:col-span-6 w-full max-w-[440px] mx-auto">
            <div className="relative rounded-3xl bg-[#0D041E]/92 border-2 border-purple-500/40 shadow-[0_18px_50px_rgba(0,0,0,0.55),0_6px_0_#3B0764] overflow-hidden backdrop-blur-xl animate-scale-in">
              {/* Top Neon Energy Bar */}
              <div className="h-1.5 w-full bg-gradient-to-r from-[#E21B3C] via-[#A78BFA] to-[#00D2D3]" />

              <div className="p-6 sm:p-8">
                {/* Title */}
                <div className="text-center mb-6">
                  <div className="w-12 h-12 mx-auto mb-3 rounded-2xl bg-gradient-to-br from-[#46178F] to-[#7C3AED] border-b-4 border-[#240A4B] flex items-center justify-center text-white shadow-lg">
                    <Swords className="w-6 h-6 text-cyan-300" />
                  </div>
                  <h2 className="text-2xl font-heading font-black text-white tracking-tight">
                    Player & Host Log In
                  </h2>
                  <p className="text-xs text-purple-200/80 mt-1 font-medium">
                    Access your quizzes, rosters, and live game controls
                  </p>
                </div>

                {/* Auth redirect notice */}
                {searchParams.get('redirect') && (
                  <div className="mb-4 p-3 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-200 text-xs font-semibold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-300 shrink-0" />
                    <span>Sign in to continue to your requested activity.</span>
                  </div>
                )}

                {/* Tactile Mode Toggle (Password / Email OTP) */}
                <div className="grid grid-cols-2 gap-1.5 bg-[#190936] p-1.5 rounded-2xl border border-purple-500/30 mb-6 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('password');
                      setError(null);
                    }}
                    className={`py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer font-heading font-extrabold ${
                      authMode === 'password'
                        ? 'bg-[#46178F] text-white border-b-2 border-[#240A4B] shadow-md'
                        : 'text-purple-200/75 hover:text-white'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5 text-cyan-300" />
                    <span>Password</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('otp');
                      setError(null);
                    }}
                    className={`py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer font-heading font-extrabold ${
                      authMode === 'otp'
                        ? 'bg-[#46178F] text-white border-b-2 border-[#240A4B] shadow-md'
                        : 'text-purple-200/75 hover:text-white'
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5 text-amber-300" />
                    <span>Email OTP</span>
                  </button>
                </div>

                {/* MODE 1: Email OTP */}
                {authMode === 'otp' && (
                  <>
                    {otpStep === 'request' ? (
                      <form onSubmit={handleRequestOtp} className="space-y-4">
                        <div>
                          <label className="block text-[11px] font-heading font-bold uppercase tracking-wider text-purple-200 mb-1.5">
                            Email Address
                          </label>
                          <div className="relative">
                            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-purple-300/70">
                              <Mail className="w-4 h-4" />
                            </div>
                            <input
                              type="email"
                              value={email}
                              onChange={(e) => setEmail(e.target.value)}
                              placeholder="educator@university.edu"
                              required
                              className="w-full pl-10 pr-4 py-3 rounded-xl border-2 border-purple-500/30 bg-[#160830] hover:border-purple-400/50 focus:bg-[#1B0A3B] focus:border-[#00D2D3] focus:ring-2 focus:ring-[#00D2D3]/20 outline-none text-sm text-white placeholder-purple-300/45 font-medium transition-all"
                            />
                          </div>
                        </div>

                        {error && (
                          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-200 text-xs font-semibold text-center">
                            {error}
                          </div>
                        )}

                        <button
                          type="submit"
                          disabled={isLoading}
                          className="w-full py-3.5 px-6 rounded-xl bg-[#00D2D3] hover:bg-[#00BDBD] border-b-4 border-[#008C8C] active:border-b-0 active:translate-y-1 text-slate-950 font-heading font-black text-sm transition-all shadow-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                        >
                          <span>{isLoading ? 'Sending code...' : 'Send 6-Digit Login Code'}</span>
                          <ArrowRight className="w-4 h-4 stroke-[2.75]" />
                        </button>
                      </form>
                    ) : (
                      <form onSubmit={handleVerifyOtp} className="space-y-4 animate-scale-in">
                        {/* OTP Dispatched Banner */}
                        <div className="p-3.5 rounded-xl bg-cyan-500/15 border border-cyan-400/35 text-cyan-100 text-xs">
                          <div className="flex items-center justify-between font-bold mb-1">
                            <span className="flex items-center gap-1.5 text-cyan-300">
                              <Mail className="w-3.5 h-3.5" />
                              <span>Code Dispatched!</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => setOtpStep('request')}
                              className="text-[11px] text-cyan-300 hover:text-white underline font-bold cursor-pointer"
                            >
                              Change email
                            </button>
                          </div>
                          <p className="text-purple-100/80 text-[11px]">
                            Enter the 6-digit code sent to <strong className="text-white">{email}</strong>
                          </p>
                        </div>

                        {/* 6-Digit Arcade OTP Boxes */}
                        <div className="flex justify-center gap-2">
                          {otpDigits.map((digit, idx) => (
                            <input
                              key={idx}
                              id={`otp-box-${idx}`}
                              type="text"
                              inputMode="numeric"
                              maxLength={1}
                              value={digit}
                              onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                              onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                              className="w-11 h-12 text-center text-xl font-mono font-black rounded-xl border-2 border-purple-400/40 bg-[#160830] focus:bg-[#1E0B42] focus:border-[#00D2D3] focus:ring-2 focus:ring-[#00D2D3]/25 outline-none text-cyan-300 transition-all"
                              autoFocus={idx === 0}
                            />
                          ))}
                        </div>

                        {error && (
                          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-200 text-xs font-semibold text-center">
                            {error}
                          </div>
                        )}

                        <button
                          type="submit"
                          disabled={isLoading}
                          className="w-full py-3.5 px-6 rounded-xl bg-[#00D2D3] hover:bg-[#00BDBD] border-b-4 border-[#008C8C] active:border-b-0 active:translate-y-1 text-slate-950 font-heading font-black text-sm transition-all shadow-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                        >
                          <span>{isLoading ? 'Verifying...' : 'Verify & Enter Arena'}</span>
                          <CheckCircle2 className="w-4 h-4 stroke-[2.75]" />
                        </button>

                        <div className="flex items-center justify-center text-xs pt-1">
                          <button
                            type="button"
                            disabled={resendCooldown > 0}
                            onClick={handleRequestOtp}
                            className="text-cyan-300 hover:text-cyan-200 hover:underline font-bold disabled:text-purple-300/40 flex items-center gap-1.5 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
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
                      <label className="block text-[11px] font-heading font-bold uppercase tracking-wider text-purple-200 mb-1.5">
                        Email Address
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-purple-300/70">
                          <Mail className="w-4 h-4" />
                        </div>
                        <input
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="educator@university.edu"
                          required
                          autoFocus
                          className="w-full pl-10 pr-4 py-3 rounded-xl border-2 border-purple-500/30 bg-[#160830] hover:border-purple-400/50 focus:bg-[#1B0A3B] focus:border-[#00D2D3] focus:ring-2 focus:ring-[#00D2D3]/20 outline-none text-sm text-white placeholder-purple-300/45 font-medium transition-all"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[11px] font-heading font-bold uppercase tracking-wider text-purple-200">
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setAuthMode('otp');
                            setError(null);
                          }}
                          className="text-[11px] text-cyan-300 hover:text-cyan-200 hover:underline cursor-pointer font-bold"
                        >
                          Use Email OTP?
                        </button>
                      </div>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-purple-300/70">
                          <Lock className="w-4 h-4" />
                        </div>
                        <input
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••"
                          required
                          className="w-full pl-10 pr-11 py-3 rounded-xl border-2 border-purple-500/30 bg-[#160830] hover:border-purple-400/50 focus:bg-[#1B0A3B] focus:border-[#00D2D3] focus:ring-2 focus:ring-[#00D2D3]/20 outline-none text-sm text-white placeholder-purple-300/45 font-medium transition-all"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-purple-300/70 hover:text-white cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {error && (
                      <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-200 text-xs font-semibold text-center">
                        {error}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isLoading}
                      className="w-full py-3.5 px-6 rounded-xl bg-[#00D2D3] hover:bg-[#00BDBD] border-b-4 border-[#008C8C] active:border-b-0 active:translate-y-1 text-slate-950 font-heading font-black text-sm transition-all shadow-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <span>{isLoading ? 'Entering Arena...' : 'Log In to Arena'}</span>
                      <ArrowRight className="w-4 h-4 stroke-[2.75]" />
                    </button>
                  </form>
                )}

                {/* Register Link */}
                <div className="mt-6 pt-5 border-t border-white/10 text-center text-xs text-purple-200/80">
                  <span>New to ALIX? </span>
                  <Link
                    to="/register"
                    className="font-heading font-black text-cyan-300 hover:text-cyan-200 hover:underline"
                  >
                    Create Free Account →
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 p-4 text-center text-xs text-purple-200/70 flex flex-wrap items-center justify-center gap-2">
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
