import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import StudentQRScannerModal from '../components/common/StudentQRScannerModal';
import { ALIX_AVATARS, AlixAvatar } from '../components/game/AlixAvatars';
import { RenderAvatarSvg } from '../components/game/AlixSvgAvatars';
import { REALTIME_URL } from '../services/socket';
import {
  Sparkles,
  ArrowRight,
  Camera,
  Shuffle,
  ShieldCheck,
  GraduationCap,
  AlertCircle,
  Lock,
  CheckCircle2,
  Globe,
  Radio,
  Compass,
  Play,
  PenTool,
} from 'lucide-react';

export const JoinPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [pinValue, setPinValue] = useState('');
  const [nickname, setNickname] = useState('');
  const [rollNo, setRollNo] = useState('');
  const [requiresRoster, setRequiresRoster] = useState(false);
  const [sessionCourseName, setSessionCourseName] = useState<string | null>(null);
  const [isLocked, setIsLocked] = useState(false);

  const [selectedAvatar, setSelectedAvatar] = useState<AlixAvatar>(ALIX_AVATARS[0]);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [sessionQuizId, setSessionQuizId] = useState<string | null>(null);
  const [qrDetectedMessage, setQrDetectedMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Team Mode State
  const [isTeamMode, setIsTeamMode] = useState(false);
  const [selectedTeamId, setSelectedTeamId] = useState('team-red');

  const [sessionTeams, setSessionTeams] = useState<any[] | null>(null);

  const DEFAULT_JOIN_SQUADS = [
    { id: 'team-red', name: 'Red Dragons', color: '#E21B3C', icon: '🐉', border: 'border-[#E21B3C]', bg: 'bg-[#E21B3C]/10', text: 'text-[#E21B3C]' },
    { id: 'team-blue', name: 'Blue Titans', color: '#1368CE', icon: '⚡', border: 'border-[#1368CE]', bg: 'bg-[#1368CE]/10', text: 'text-[#1368CE]' },
    { id: 'team-green', name: 'Emerald Knights', color: '#26890C', icon: '🛡️', border: 'border-[#26890C]', bg: 'bg-[#26890C]/10', text: 'text-[#26890C]' },
    { id: 'team-yellow', name: 'Golden Eagles', color: '#D89E00', icon: '🦅', border: 'border-[#D89E00]', bg: 'bg-[#D89E00]/10', text: 'text-[#D89E00]' },
    { id: 'team-purple', name: 'Purple Phantoms', color: '#864CBF', icon: '🔮', border: 'border-[#864CBF]', bg: 'bg-[#864CBF]/10', text: 'text-[#864CBF]' },
    { id: 'team-orange', name: 'Orange Blaze', color: '#E65100', icon: '🔥', border: 'border-[#E65100]', bg: 'bg-[#E65100]/10', text: 'text-[#E65100]' },
    { id: 'team-cyan', name: 'Cyan Comets', color: '#00A896', icon: '☄️', border: 'border-[#00A896]', bg: 'bg-[#00A896]/10', text: 'text-[#00A896]' },
    { id: 'team-silver', name: 'Silver Wolves', color: '#546E7A', icon: '🐺', border: 'border-[#546E7A]', bg: 'bg-[#546E7A]/10', text: 'text-[#546E7A]' },
  ];

  const SQUADS = sessionTeams && sessionTeams.length > 0 ? sessionTeams : DEFAULT_JOIN_SQUADS;

  // Check URL query parameters (e.g. from camera QR scan: /join?pin=842915)
  useEffect(() => {
    const urlPin = searchParams.get('pin');
    if (urlPin && urlPin.length === 6) {
      setPinValue(urlPin.toUpperCase());
      setQrDetectedMessage(`PIN ${urlPin} detected from projector scan!`);
      checkSessionRequirements(urlPin.toUpperCase());
    }
  }, [searchParams]);

  const checkSessionRequirements = async (code: string) => {
    const cleaned = code.replace(/\s+/g, '').toUpperCase();
    if (cleaned.length !== 6) return;
    try {
      const res = await fetch(`${REALTIME_URL}/api/sessions/${cleaned}`);
      if (res.ok) {
        const data = await res.json();
        if (data.session) {
          setIsLocked(!!data.session.isLocked);
          setRequiresRoster(!!data.session.requireRoster);
          setIsTeamMode(data.session.gameMode === 'team');
          if (Array.isArray(data.session.teams)) setSessionTeams(data.session.teams);
          if (data.session.quizId) setSessionQuizId(data.session.quizId);
          setSessionCourseName(
            data.session.roster
              ? `${data.session.roster.courseCode} (${data.session.roster.section})`
              : data.session.quizTitle
          );
        }
      }
    } catch {
      // quiet
    }
  };

  const handlePinInput = (val: string) => {
    // Only accept alphanumeric characters, up to 6
    const cleaned = val.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6);
    setPinValue(cleaned);
    setError(null);
    setQrDetectedMessage(null);

    if (cleaned.length === 6) {
      checkSessionRequirements(cleaned);
    } else {
      setRequiresRoster(false);
      setSessionCourseName(null);
      setIsLocked(false);
    }
  };

  const handleQRDetected = (detectedPin: string) => {
    const cleaned = detectedPin.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6);
    setPinValue(cleaned);
    setQrDetectedMessage(`PIN ${cleaned} loaded from Camera!`);
    checkSessionRequirements(cleaned);
  };

  const handleRandomizeAvatar = () => {
    const random = ALIX_AVATARS[Math.floor(Math.random() * ALIX_AVATARS.length)];
    setSelectedAvatar(random);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPin = pinValue.trim().toUpperCase();

    if (cleanPin.length < 6) {
      setError('Please enter the full 6-digit Game PIN.');
      return;
    }

    if (isLocked) {
      setError('This session is locked by the instructor. No late entries permitted.');
      return;
    }

    const urlQuizId = searchParams.get('quizId') || searchParams.get('sessionId') || sessionQuizId || '';

    // If session requires roster, verify Roll Number
    if (requiresRoster) {
      if (!rollNo.trim()) {
        setError('Please enter your University Roll Number.');
        return;
      }

      setIsSubmitting(true);
      setError(null);

      try {
        const verifyRes = await fetch(`${REALTIME_URL}/api/rosters/verify-student`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pin: cleanPin,
            rollNo: rollNo.trim().toUpperCase(),
          }),
        });

        const verifyData = await verifyRes.json();

        if (!verifyRes.ok || !verifyData.allowed) {
          setError(verifyData.message || 'Access Denied: You are not enrolled in this section roster.');
          setIsSubmitting(false);
          return;
        }

        const verifiedName = verifyData.student?.name || nickname.trim();
        if (!verifiedName) {
          setError('Please enter your name to join.');
          setIsSubmitting(false);
          return;
        }

        navigate(
          `/play/${cleanPin}?name=${encodeURIComponent(verifiedName)}&rollNo=${encodeURIComponent(
            rollNo.trim().toUpperCase()
          )}&avatar=${selectedAvatar.id}${urlQuizId ? `&quizId=${encodeURIComponent(urlQuizId)}` : ''}${
            isTeamMode ? `&teamId=${encodeURIComponent(selectedTeamId)}` : ''
          }`
        );
      } catch (err: any) {
        setError(err.message || 'Network error verifying enrollment with classroom server.');
        setIsSubmitting(false);
      }
      return;
    }

    // Open session: strictly require student nickname / name (no auto fallback)
    if (!nickname.trim()) {
      setError('Please enter your name or nickname to enter the game.');
      return;
    }

    const finalNickname = nickname.trim();

    setIsSubmitting(true);
    setTimeout(() => {
      navigate(
        `/play/${cleanPin}?name=${encodeURIComponent(finalNickname)}&avatar=${selectedAvatar.id}${
          urlQuizId ? `&quizId=${encodeURIComponent(urlQuizId)}` : ''
        }${isTeamMode ? `&teamId=${encodeURIComponent(selectedTeamId)}` : ''}`
      );
    }, 250);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#46178F] via-[#350F6E] to-[#1E0938] text-white flex flex-col justify-between selection:bg-alix-violet-400 selection:text-white relative overflow-hidden select-none">
      {/* Subtle Kahoot-style radial backdrop curves */}
      <div className="absolute -top-40 -left-40 w-[600px] h-[600px] bg-white/[0.04] rounded-full blur-2xl pointer-events-none" />
      <div className="absolute -bottom-40 -right-40 w-[700px] h-[700px] bg-alix-violet-500/[0.12] rounded-full blur-3xl pointer-events-none" />
      <div className="absolute top-1/3 -right-20 w-[400px] h-[400px] bg-alix-cyan-400/[0.08] rounded-full blur-3xl pointer-events-none" />

      {/* Sleek Kahoot-style Top Navigation Bar */}
      <header className="p-3 sm:p-4 flex items-center justify-between max-w-7xl mx-auto w-full z-20">
        {/* Left: Brand Tag (Kahoot! GO style) */}
        <div className="flex items-center gap-2 sm:gap-3">
          <Link
            to="/"
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-2xl bg-[#5926A3] hover:bg-[#682BC2] border-b-4 border-[#3A1470] shadow-[0_3px_0_#2B0C54] active:translate-y-0.5 active:border-b-2 active:shadow-none text-xs font-heading font-black text-white tracking-wide transition-all group"
          >
            <span className="flex items-center">
              <span>ALIX</span>
              <span className="text-[#00D2D3] animate-bounce font-black ml-0.5">!</span>
            </span>
            <span className="px-1.5 py-0.5 rounded-lg text-[10px] font-black bg-[#00D2D3] text-[#0A1A2F] tracking-wider ml-0.5 shadow-xs">
              GO
            </span>
          </Link>

          {/* Mode Switcher Pills (Kahoot! top menu) */}
          <nav className="hidden md:flex items-center gap-2">
            <Link
              to="/dashboard"
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-heading font-black bg-[#26890C] hover:bg-[#20740A] border-b-4 border-[#175407] shadow-[0_3px_0_#0f3d04] active:translate-y-0.5 active:border-b-2 active:shadow-none text-white transition-all"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Activities</span>
            </Link>

            <Link
              to="/dashboard?view=rosters"
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-heading font-black bg-[#E66C1C] hover:bg-[#D45E12] border-b-4 border-[#A84507] shadow-[0_3px_0_#7c3305] active:translate-y-0.5 active:border-b-2 active:shadow-none text-white transition-all"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-amber-200" />
              <span>Rosters</span>
            </Link>

            <Link
              to="/dashboard"
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-heading font-black bg-[#1368CE] hover:bg-[#0E58B3] border-b-4 border-[#093D7E] shadow-[0_3px_0_#062b59] active:translate-y-0.5 active:border-b-2 active:shadow-none text-white transition-all"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>Present</span>
            </Link>

            <Link
              to="/create"
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-heading font-black bg-[#E21B3C] hover:bg-[#C21632] border-b-4 border-[#941126] shadow-[0_3px_0_#6b0c1b] active:translate-y-0.5 active:border-b-2 active:shadow-none text-white transition-all"
            >
              <PenTool className="w-3.5 h-3.5" />
              <span>Make</span>
            </Link>

            <div
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-heading font-black bg-[#531B94] border-b-4 border-[#350F6E] shadow-[0_3px_0_#220847] border border-white/20 text-white"
            >
              <span className="flex items-center gap-0.5 text-[10px] font-mono">
                <span className="text-[#E21B5A]">▲</span>
                <span className="text-[#00D2D3]">◆</span>
                <span className="text-[#E66C1C]">●</span>
                <span className="text-[#26890C]">■</span>
              </span>
              <span>Join</span>
            </div>
          </nav>
        </div>

        {/* Right: Quick shortcuts in clean white shade */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setIsScannerOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 border-b-4 border-white/25 shadow-[0_3px_0_rgba(0,0,0,0.3)] backdrop-blur-md text-xs font-heading font-black text-white transition-all cursor-pointer active:translate-y-0.5 active:border-b-2 active:shadow-none"
            title="Scan Projector QR Code"
          >
            <Camera className="w-3.5 h-3.5 text-[#00D2D3]" />
            <span className="hidden sm:inline">Camera Scan</span>
          </button>

          <Link
            to="/login"
            className="px-4 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-[#46178F] font-heading font-black text-xs border-b-4 border-slate-300 shadow-[0_3px_0_#cbd5e1] transition-all active:translate-y-0.5 active:border-b-2 active:shadow-none"
          >
            Teacher Login
          </Link>
        </div>
      </header>

      {/* Main Hero & Floating Kahoot-style Card */}
      <main id="main-content" className="flex-1 flex flex-col items-center justify-center p-4 sm:p-6 z-10 my-auto pb-safe">
        {/* Giant Centered Brand Wordmark */}
        <div className="text-center mb-6 animate-fade-in" translate="no">
          <h1 className="text-5xl sm:text-7xl font-heading font-black tracking-tight text-white drop-shadow-[0_4px_16px_rgba(0,0,0,0.35)] flex items-center justify-center">
            <span>ALIX</span>
            <span className="text-[#00D2D3] ml-0.5">!</span>
          </h1>
          <p className="text-xs sm:text-sm text-white/85 font-bold tracking-wider mt-1 uppercase">
            Active Learning Platform
          </p>
        </div>

        {/* Floating White Card */}
        <div className="w-full max-w-[360px] sm:max-w-[390px] bg-white text-slate-900 rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.4)] p-6 sm:p-7 relative border border-white/20 animate-scale-in">
          {/* Locked Alert */}
          {isLocked && (
            <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
              <Lock className="w-4 h-4 text-rose-600 shrink-0" />
              <span>Room Locked by Instructor</span>
            </div>
          )}

          {/* Roster Protection Badge */}
          {requiresRoster && (
            <div className="mb-4 p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="truncate">
                {sessionCourseName || 'Protected Section'} • Roll No Required
              </span>
            </div>
          )}

          {/* QR Scan Message */}
          {qrDetectedMessage && (
            <div className="mb-4 p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2 animate-scale-in">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{qrDetectedMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Unified Game PIN Input */}
            <div>
              <label
                htmlFor="game-pin-input"
                className="block text-center text-xs font-black text-slate-600 uppercase tracking-widest mb-1.5"
              >
                Game PIN
              </label>
              <input
                id="game-pin-input"
                name="pin"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                spellCheck={false}
                maxLength={6}
                value={pinValue}
                onChange={(e) => handlePinInput(e.target.value)}
                placeholder="Enter 6-digit PIN…"
                className="w-full py-3.5 px-4 text-center text-xl sm:text-2xl font-mono font-black tabular-nums text-slate-900 placeholder-slate-400 bg-white border-2 border-slate-300 rounded-xl focus:border-[#46178F] focus:ring-4 focus:ring-[#46178F]/15 outline-none transition-[border-color,box-shadow] duration-150 shadow-inner tracking-widest"
              />
            </div>

            {/* University Roll Number (when section roster protection is active) */}
            {requiresRoster ? (
              <div className="animate-fade-in space-y-1">
                <div className="relative">
                  <input
                    id="student-roll-input"
                    name="rollNo"
                    type="text"
                    required
                    spellCheck={false}
                    autoComplete="off"
                    aria-label="University Roll Number"
                    value={rollNo}
                    onChange={(e) => setRollNo(e.target.value.toUpperCase())}
                    placeholder="University Roll Number…"
                    className="w-full py-3 px-4 text-center text-sm font-mono font-bold text-alix-indigo placeholder-alix-slate-400 bg-white border-2 border-emerald-500 rounded-xl focus:ring-4 focus:ring-emerald-200 outline-none uppercase tracking-wider"
                  />
                  <GraduationCap className="w-4 h-4 text-emerald-600 absolute left-3.5 top-3.5 pointer-events-none" aria-hidden="true" />
                </div>
                <p className="text-[11px] text-center text-slate-500">
                  Strictly 1 device per student. Verified against section roster.
                </p>
              </div>
            ) : (
              /* Nickname / Display Name */
              <div>
                <label htmlFor="student-nickname-input" className="sr-only">
                  Your Name or Nickname
                </label>
                <input
                  id="student-nickname-input"
                  name="nickname"
                  type="text"
                  required
                  maxLength={24}
                  autoComplete="nickname"
                  value={nickname}
                  onChange={(e) => {
                    setNickname(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Your name or nickname…"
                  className="w-full py-3.5 px-4 text-center text-base font-bold text-slate-900 placeholder-slate-400 bg-white border-2 border-slate-300 rounded-xl focus:border-[#46178F] focus:ring-4 focus:ring-[#46178F]/15 outline-none transition-[border-color,box-shadow] duration-150 shadow-inner"
                />
              </div>
            )}

            {/* Mascot Avatar Mini Bar */}
            <div className="pt-1">
              <div className="flex items-center justify-between mb-1.5 px-1">
                <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  Mascot
                </span>
                <button
                  type="button"
                  onClick={handleRandomizeAvatar}
                  aria-label="Choose a random mascot avatar"
                  className="text-[11px] font-bold text-[#46178F] hover:underline flex items-center gap-1 cursor-pointer min-h-[28px] px-1.5 rounded"
                >
                  <Shuffle className="w-3 h-3" aria-hidden="true" />
                  <span>Random</span>
                </button>
              </div>

              <div className="flex items-center justify-center gap-2" role="radiogroup" aria-label="Select mascot avatar">
                {ALIX_AVATARS.slice(0, 5).map((av) => (
                  <button
                    key={av.id}
                    type="button"
                    role="radio"
                    aria-checked={selectedAvatar.id === av.id}
                    aria-label={`Select ${av.name} avatar`}
                    onClick={() => setSelectedAvatar(av)}
                    className={`w-11 h-11 rounded-xl flex items-center justify-center p-0.5 transition-[transform,box-shadow] duration-150 cursor-pointer ${
                      selectedAvatar.id === av.id
                        ? 'ring-3 ring-alix-violet-600 scale-110 shadow-md'
                        : 'opacity-60 hover:opacity-100 hover:scale-105'
                    } bg-gradient-to-tr ${av.bgGradient}`}
                    title={av.name}
                  >
                    <RenderAvatarSvg avatarId={av.id} size={28} />
                  </button>
                ))}
              </div>
            </div>

            {/* Team / Squad Selection (When Team Mode is enabled) */}
            {isTeamMode && (
              <div className="pt-2 border-t border-slate-100 animate-fade-in">
                <div className="flex items-center justify-between mb-2 px-1">
                  <span className="text-[11px] font-black text-indigo-700 uppercase tracking-wider flex items-center gap-1">
                    <span>👥</span>
                    <span>Choose Your Squad *</span>
                  </span>
                  <span className="text-[10px] font-bold text-slate-400">Team vs Team</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {SQUADS.map((sq) => {
                    const isSelected = selectedTeamId === sq.id;
                    return (
                      <button
                        key={sq.id}
                        type="button"
                        onClick={() => setSelectedTeamId(sq.id)}
                        className={`p-2.5 rounded-xl border-2 text-left transition-all flex items-center gap-2 cursor-pointer ${
                          isSelected
                            ? `${sq.border} ${sq.bg} ring-2 ring-indigo-200 shadow-sm scale-[1.02]`
                            : 'border-slate-200 bg-white hover:border-slate-300 opacity-80 hover:opacity-100'
                        }`}
                      >
                        <span className="text-xl shrink-0">{sq.icon}</span>
                        <div className="min-w-0 flex-1">
                          <div className={`text-xs font-black truncate ${isSelected ? sq.text : 'text-slate-900'}`}>
                            {sq.name}
                          </div>
                          <div className="text-[9px] font-bold text-slate-400">
                            {isSelected ? '✓ Selected' : 'Tap to join'}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Error Message */}
            {error && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold text-center animate-shake">
                {error}
              </div>
            )}

            {/* Tactile 3D Join Button */}
            <button
              type="submit"
              disabled={isSubmitting || isLocked || pinValue.length < 6}
              className="w-full py-3.5 px-4 bg-[#0B63E5] hover:bg-[#0952c4] border-b-4 border-[#063b8d] shadow-[0_4px_0_#04265c] active:translate-y-1 active:border-b-2 active:shadow-none disabled:bg-slate-200 disabled:border-slate-300 disabled:shadow-none disabled:translate-y-0 text-white font-heading font-black text-base uppercase tracking-wider rounded-xl transition-all duration-100 flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
            >
              <span>{isSubmitting ? 'Entering Room...' : 'Join'}</span>
              {!isSubmitting && <ArrowRight className="w-4 h-4 stroke-[3]" />}
            </button>
          </form>

          {/* Camera Scan Link */}
          <div className="mt-4 pt-3 border-t border-slate-100 text-center">
            <button
              type="button"
              onClick={() => setIsScannerOpen(true)}
              className="text-xs font-bold text-slate-700 hover:text-indigo-600 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Camera className="w-3.5 h-3.5 text-indigo-600" />
              <span>Scan Classroom Projector QR Code</span>
            </button>
          </div>
        </div>

        {/* Kahoot-style Disclaimer */}
        <div className="mt-6 text-center text-xs text-white/80 space-y-2">
          <p>
            Get started for FREE at{' '}
            <Link to="/login" className="text-white font-bold underline underline-offset-4 hover:text-alix-cyan-300">
              {typeof window !== 'undefined' ? window.location.host : 'alix-alp.vercel.app'}
            </Link>
          </p>
          <div className="flex items-center justify-center gap-2 text-[11px] text-white/60">
            <Link to="/" className="hover:text-white transition-colors">Terms</Link>
            <span>|</span>
            <Link to="/" className="hover:text-white transition-colors">Privacy</Link>
            <span>|</span>
            <Link to="/" className="hover:text-white transition-colors">University Notice</Link>
          </div>
        </div>
      </main>

      {/* Optical QR Scanner Modal */}
      <StudentQRScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onDetected={handleQRDetected}
      />

      {/* Bottom Footer */}
      <footer className="p-4 text-center text-xs text-white/60 z-10 flex flex-wrap items-center justify-center gap-4">
        <span>Active Learning Platform • ALIX • RKGlobal EdTech</span>
        <span>•</span>
        <Link to="/" className="hover:text-white transition-colors">Privacy</Link>
        <span>•</span>
        <Link to="/" className="hover:text-white transition-colors">Classroom Security</Link>
      </footer>
    </div>
  );
};

export default JoinPage;
