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
} from 'lucide-react';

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
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      placeholder="Full name"
                      required
                      autoFocus
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#46178F] focus:ring-4 focus:ring-[#46178F]/10 text-sm text-slate-900 placeholder-slate-400 outline-none transition-all"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Email address
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <Mail className="w-4 h-4" />
                    </div>
                    <input
                      type="email"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      placeholder="you@university.edu"
                      required
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#46178F] focus:ring-4 focus:ring-[#46178F]/10 text-sm text-slate-900 placeholder-slate-400 outline-none transition-all"
                    />
                  </div>
                </div>
              </div>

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
                    onChange={(e) => setFormData({ ...formData, institution: e.target.value })}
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
                    onChange={(e) => setFormData({ ...formData, department: e.target.value })}
                    placeholder="e.g. CSE"
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#46178F] focus:ring-4 focus:ring-[#46178F]/10 text-sm text-slate-900 placeholder-slate-400 outline-none transition-all"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <Lock className="w-4 h-4" />
                    </div>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={formData.password}
                      onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                      placeholder="••••••••"
                      required
                      className="w-full pl-9 pr-10 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#46178F] focus:ring-4 focus:ring-[#46178F]/10 text-sm text-slate-900 placeholder-slate-400 outline-none transition-all"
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

              <div className="pt-1">
                <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={agreeTerms}
                    onChange={(e) => setAgreeTerms(e.target.checked)}
                    className="mt-0.5 rounded accent-[#46178F] w-4 h-4 cursor-pointer shrink-0"
                  />
                  <span>I accept the terms of service and privacy policy.</span>
                </label>
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium text-center">
                  {error}
                </div>
              )}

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
                    onClick={() => setStage('details')}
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
                    maxLength={1}
                    value={d}
                    onChange={(e) => handleOtpDigitChange(i, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(i, e)}
                    className="w-11 h-12 text-center text-xl font-mono font-bold rounded-xl border-2 border-slate-200 bg-slate-50 focus:bg-white focus:border-[#46178F] focus:ring-4 focus:ring-[#46178F]/10 outline-none text-[#46178F] transition-all"
                    autoFocus={i === 0}
                  />
                ))}
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium text-center">
                  {error}
                </div>
              )}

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
                  disabled={resendCooldown > 0}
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
