import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AlixLogo from '../components/common/AlixLogo';
import { useAuth } from '../context/AuthContext';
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
  Trophy,
  Sparkles,
  BookOpen,
} from 'lucide-react';

/**
 * Lightweight Neon Gaming Arena Backdrop
 * Matches the Landing & Login pages with zero WebGL overhead.
 */
const AuthArenaBackdrop: React.FC = () => {
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none select-none z-0" aria-hidden="true">
      <svg className="w-full h-full opacity-35" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
        <defs>
          <pattern id="reg-arena-grid" width="48" height="48" patternUnits="userSpaceOnUse">
            <path d="M 48 0 L 0 0 0 48" fill="none" stroke="rgba(167, 139, 250, 0.22)" strokeWidth="1" />
            <circle cx="0" cy="0" r="1.5" fill="rgba(34, 211, 238, 0.45)" />
          </pattern>
          <radialGradient id="reg-arena-glow" cx="50%" cy="35%" r="60%">
            <stop offset="0%" stopColor="#6D28D9" stopOpacity="0.45" />
            <stop offset="55%" stopColor="#2E1065" stopOpacity="0.2" />
            <stop offset="100%" stopColor="#0E041E" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="100%" height="100%" fill="url(#reg-arena-grid)" />
        <rect width="100%" height="100%" fill="url(#reg-arena-glow)" />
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

export const RegisterPage: React.FC = () => {
  const navigate = useNavigate();
  const { register, sendOtp, verifyOtp } = useAuth();

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    institution: '',
    department: '',
    password: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);

  // Registration Stage: 'details' | 'otp_verify'
  const [stage, setStage] = useState<'details' | 'otp_verify'>('details');
  const [otpDigits, setOtpDigits] = useState(['', '', '', '', '', '']);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const triggerResendCooldown = () => {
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
  };

  const handleDetailsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.email.trim()) {
      setError('Please fill in all required fields.');
      return;
    }
    if (!agreeTerms) {
      setError('Please accept the terms to continue.');
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      await sendOtp(formData.email);
      setStage('otp_verify');
      triggerResendCooldown();
    } catch {
      setError('Could not send verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0) return;
    setError(null);
    try {
      await sendOtp(formData.email);
      triggerResendCooldown();
    } catch {
      setError('Could not resend verification code.');
    }
  };

  const handleOtpDigitChange = (index: number, val: string) => {
    const cleaned = val.replace(/\D/g, '').slice(-1);
    const updated = [...otpDigits];
    updated[index] = cleaned;
    setOtpDigits(updated);
    setError(null);

    if (cleaned && index < 5) {
      document.getElementById(`reg-otp-${index + 1}`)?.focus();
    }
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
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const result = await verifyOtp(formData.email, code);
      if (result.verified) {
        await register(formData);
        navigate('/dashboard');
      } else {
        setError('Invalid or expired code.');
      }
    } catch (err: any) {
      setError(err.message || 'Verification failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const questSteps = [
    {
      num: '01',
      title: 'Build Educator Profile',
      desc: 'Add your name, university, and department to unlock your workspace.',
      active: stage === 'details',
      done: stage === 'otp_verify',
    },
    {
      num: '02',
      title: 'Verify Email Code',
      desc: 'Confirm your 6-digit verification code to secure your host pass.',
      active: stage === 'otp_verify',
      done: false,
    },
    {
      num: '03',
      title: 'Launch Live Arenas',
      desc: 'Host multiplayer quizzes, Mystery Vaults, squad battles, and AI decks.',
      active: false,
      done: false,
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
            to="/login"
            className="px-4 py-2 rounded-xl bg-[#1368CE] hover:bg-[#0E58B3] border-b-4 border-[#093D7E] active:border-b-0 active:translate-y-1 text-white font-heading font-black text-xs transition-all shadow-lg cursor-pointer"
          >
            Log in
          </Link>
        </div>
      </header>

      {/* Main Split Arena */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-6 sm:py-10">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left Side: 3-Step Educator Quest Progression (Desktop) */}
          <div className="hidden lg:block lg:col-span-5 space-y-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/10 border border-white/15 text-amber-300 text-xs font-heading font-black uppercase tracking-wider">
                <Trophy className="w-3.5 h-3.5" />
                <span>Free Educator Pass</span>
              </div>
              <h1 className="text-4xl xl:text-5xl font-heading font-black text-white tracking-tight leading-[1.08] drop-shadow-md">
                Unlock Your{' '}
                <span className="bg-gradient-to-r from-[#22D3EE] via-[#A78BFA] to-[#FBBF24] bg-clip-text text-transparent">
                  Teaching Arena.
                </span>
              </h1>
              <p className="text-sm xl:text-base text-purple-100/85 leading-relaxed font-medium">
                Set up your faculty account in 60 seconds and start running high-energy classroom games immediately.
              </p>
            </div>

            {/* Dynamic Quest Tracker */}
            <div className="space-y-3 pt-1">
              {questSteps.map((step) => (
                <div
                  key={step.num}
                  className={`flex items-start gap-3.5 p-3.5 rounded-2xl border backdrop-blur-md transition-all ${
                    step.active
                      ? 'bg-purple-500/20 border-cyan-400/60 shadow-lg'
                      : step.done
                        ? 'bg-emerald-500/15 border-emerald-400/40'
                        : 'bg-white/5 border-white/10 opacity-75'
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-xl font-heading font-black text-xs flex items-center justify-center shrink-0 ${
                      step.done
                        ? 'bg-emerald-500 text-white shadow-[0_3px_0_#065F46]'
                        : step.active
                          ? 'bg-[#00D2D3] text-slate-950 shadow-[0_3px_0_#008C8C]'
                          : 'bg-white/10 text-purple-200 border border-white/15'
                    }`}
                  >
                    {step.done ? <CheckCircle2 className="w-4 h-4" /> : step.num}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-heading font-black text-white flex items-center gap-2">
                      <span>{step.title}</span>
                      {step.active && (
                        <span className="px-1.5 py-0.5 rounded bg-cyan-400/20 text-cyan-300 text-[9px] uppercase tracking-wider">
                          Active
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-purple-200/80 leading-relaxed mt-0.5">{step.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right Side: Tactile 3D Arcade Sign Up Card */}
          <div className="lg:col-span-7 w-full max-w-[500px] mx-auto">
            <div className="relative rounded-3xl bg-[#0D041E]/92 border-2 border-purple-500/40 shadow-[0_18px_50px_rgba(0,0,0,0.55),0_6px_0_#3B0764] overflow-hidden backdrop-blur-xl animate-scale-in">
              {/* Top Neon Energy Bar */}
              <div className="h-1.5 w-full bg-gradient-to-r from-[#00D2D3] via-[#A78BFA] to-[#FBBF24]" />

              <div className="p-6 sm:p-8">
                {/* Header */}
                <div className="text-center mb-6">
                  <div className="w-12 h-12 mx-auto mb-3 rounded-2xl bg-gradient-to-br from-[#1368CE] to-[#46178F] border-b-4 border-[#093D7E] flex items-center justify-center text-white shadow-lg">
                    {stage === 'details' ? (
                      <Sparkles className="w-6 h-6 text-amber-300" />
                    ) : (
                      <KeyRound className="w-6 h-6 text-cyan-300" />
                    )}
                  </div>
                  <h2 className="text-2xl font-heading font-black text-white tracking-tight">
                    {stage === 'details' ? 'Create Educator Account' : 'Verify Your Email'}
                  </h2>
                  <p className="text-xs text-purple-200/80 mt-1 font-medium">
                    {stage === 'details'
                      ? 'Create, host, and play interactive active learning games'
                      : `Enter the 6-digit verification code sent to ${formData.email}`}
                  </p>
                </div>

                {/* STAGE 1: Profile Details */}
                {stage === 'details' ? (
                  <form onSubmit={handleDetailsSubmit} className="space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="block text-[11px] font-heading font-bold uppercase tracking-wider text-purple-200 mb-1">
                          Full Name
                        </label>
                        <div className="relative">
                          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-purple-300/70">
                            <User className="w-4 h-4" />
                          </div>
                          <input
                            type="text"
                            value={formData.name}
                            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                            placeholder="Dr. Priya Sharma"
                            required
                            autoFocus
                            className="w-full pl-9 pr-3 py-2.5 rounded-xl border-2 border-purple-500/30 bg-[#160830] hover:border-purple-400/50 focus:bg-[#1B0A3B] focus:border-[#00D2D3] focus:ring-2 focus:ring-[#00D2D3]/20 text-sm text-white placeholder-purple-300/45 font-medium outline-none transition-all"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-heading font-bold uppercase tracking-wider text-purple-200 mb-1">
                          Email Address
                        </label>
                        <div className="relative">
                          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-purple-300/70">
                            <Mail className="w-4 h-4" />
                          </div>
                          <input
                            type="email"
                            value={formData.email}
                            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                            placeholder="name@university.edu"
                            required
                            className="w-full pl-9 pr-3 py-2.5 rounded-xl border-2 border-purple-500/30 bg-[#160830] hover:border-purple-400/50 focus:bg-[#1B0A3B] focus:border-[#00D2D3] focus:ring-2 focus:ring-[#00D2D3]/20 text-sm text-white placeholder-purple-300/45 font-medium outline-none transition-all"
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-heading font-bold uppercase tracking-wider text-purple-200 mb-1">
                        University / Institution
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-purple-300/70">
                          <Building2 className="w-4 h-4" />
                        </div>
                        <input
                          type="text"
                          value={formData.institution}
                          onChange={(e) => setFormData({ ...formData, institution: e.target.value })}
                          placeholder="e.g. SRM University AP"
                          required
                          className="w-full pl-9 pr-3 py-2.5 rounded-xl border-2 border-purple-500/30 bg-[#160830] hover:border-purple-400/50 focus:bg-[#1B0A3B] focus:border-[#00D2D3] focus:ring-2 focus:ring-[#00D2D3]/20 text-sm text-white placeholder-purple-300/45 font-medium outline-none transition-all"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="block text-[11px] font-heading font-bold uppercase tracking-wider text-purple-200 mb-1">
                          Department
                        </label>
                        <div className="relative">
                          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-purple-300/70">
                            <BookOpen className="w-4 h-4" />
                          </div>
                          <input
                            type="text"
                            value={formData.department}
                            onChange={(e) => setFormData({ ...formData, department: e.target.value })}
                            placeholder="e.g. CSE"
                            required
                            className="w-full pl-9 pr-3 py-2.5 rounded-xl border-2 border-purple-500/30 bg-[#160830] hover:border-purple-400/50 focus:bg-[#1B0A3B] focus:border-[#00D2D3] focus:ring-2 focus:ring-[#00D2D3]/20 text-sm text-white placeholder-purple-300/45 font-medium outline-none transition-all"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-heading font-bold uppercase tracking-wider text-purple-200 mb-1">
                          Password
                        </label>
                        <div className="relative">
                          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-purple-300/70">
                            <Lock className="w-4 h-4" />
                          </div>
                          <input
                            type={showPassword ? 'text' : 'password'}
                            value={formData.password}
                            onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                            placeholder="••••••••"
                            required
                            className="w-full pl-9 pr-10 py-2.5 rounded-xl border-2 border-purple-500/30 bg-[#160830] hover:border-purple-400/50 focus:bg-[#1B0A3B] focus:border-[#00D2D3] focus:ring-2 focus:ring-[#00D2D3]/20 text-sm text-white placeholder-purple-300/45 font-medium outline-none transition-all"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            className="absolute inset-y-0 right-0 pr-3 flex items-center text-purple-300/70 hover:text-white cursor-pointer"
                          >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Terms checkbox */}
                    <div className="pt-1">
                      <label className="flex items-start gap-2.5 text-xs text-purple-200/85 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={agreeTerms}
                          onChange={(e) => setAgreeTerms(e.target.checked)}
                          className="mt-0.5 rounded accent-[#00D2D3] w-4 h-4 cursor-pointer shrink-0"
                        />
                        <span>I accept the ALIX terms of service and privacy policy.</span>
                      </label>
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
                      <span>{isLoading ? 'Sending Verification Code...' : 'Sign Up & Verify Email'}</span>
                      <ArrowRight className="w-4 h-4 stroke-[2.75]" />
                    </button>
                  </form>
                ) : (
                  /* STAGE 2: OTP Verification */
                  <form onSubmit={handleVerifyAndComplete} className="space-y-4 animate-scale-in">
                    <div className="p-3.5 rounded-xl bg-cyan-500/15 border border-cyan-400/35 text-cyan-100 text-xs">
                      <div className="flex items-center justify-between font-bold mb-1">
                        <span className="flex items-center gap-1.5 text-cyan-300">
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>Verification Code Sent!</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setStage('details')}
                          className="text-[11px] text-cyan-300 hover:text-white underline font-bold cursor-pointer"
                        >
                          Edit details
                        </button>
                      </div>
                      <p className="text-purple-100/80 text-[11px]">
                        Enter the 6-digit code sent to <strong className="text-white">{formData.email}</strong>
                      </p>
                    </div>

                    {/* 6-Digit Arcade OTP Boxes */}
                    <div className="flex justify-center gap-2">
                      {otpDigits.map((d, i) => (
                        <input
                          key={i}
                          id={`reg-otp-${i}`}
                          type="text"
                          inputMode="numeric"
                          maxLength={1}
                          value={d}
                          onChange={(e) => handleOtpDigitChange(i, e.target.value)}
                          onKeyDown={(e) => handleOtpKeyDown(i, e)}
                          className="w-11 h-12 text-center text-xl font-mono font-black rounded-xl border-2 border-purple-400/40 bg-[#160830] focus:bg-[#1E0B42] focus:border-[#00D2D3] focus:ring-2 focus:ring-[#00D2D3]/25 outline-none text-cyan-300 transition-all"
                          autoFocus={i === 0}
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
                      <span>{isLoading ? 'Creating Account...' : 'Verify & Unlock Arena'}</span>
                      <CheckCircle2 className="w-4 h-4 stroke-[2.75]" />
                    </button>

                    <div className="flex items-center justify-center text-xs pt-1">
                      <button
                        type="button"
                        disabled={resendCooldown > 0}
                        onClick={handleResendOtp}
                        className="text-cyan-300 hover:text-cyan-200 hover:underline font-bold disabled:text-purple-300/40 flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}</span>
                      </button>
                    </div>
                  </form>
                )}

                <div className="mt-6 pt-5 border-t border-white/10 text-center text-xs text-purple-200/80">
                  <span>Already have an account? </span>
                  <Link
                    to="/login"
                    className="font-heading font-black text-cyan-300 hover:text-cyan-200 hover:underline"
                  >
                    Log in →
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

export default RegisterPage;
