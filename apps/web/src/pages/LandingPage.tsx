import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import {
  Gamepad2,
  BarChart2,
  Users2,
  PlusSquare,
  Sparkles,
  ArrowRight,
  CheckCircle2,
  ShieldCheck,
  Zap,
  Flame,
  Trophy,
  Gift,
  RotateCcw,
  Crown,
  Swords,
  Radio,
} from 'lucide-react';

/**
 * Interactive Gaming Arena Grid & Floating Geometric Shapes Backdrop
 * Pure lightweight SVG + CSS glow — zero WebGL or heavy runtime overhead.
 */
const GamingArenaBackdrop: React.FC = () => {
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none select-none z-0" aria-hidden="true">
      {/* Subtle Neon Perspective Grid */}
      <svg className="w-full h-full opacity-35" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
        <defs>
          <pattern id="arena-cyber-grid" width="48" height="48" patternUnits="userSpaceOnUse">
            <path d="M 48 0 L 0 0 0 48" fill="none" stroke="rgba(167, 139, 250, 0.22)" strokeWidth="1" />
            <circle cx="0" cy="0" r="1.5" fill="rgba(34, 211, 238, 0.45)" />
          </pattern>
          <radialGradient id="arena-spotlight" cx="50%" cy="35%" r="60%">
            <stop offset="0%" stopColor="#6D28D9" stopOpacity="0.45" />
            <stop offset="55%" stopColor="#2E1065" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#0E041E" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="100%" height="100%" fill="url(#arena-cyber-grid)" />
        <rect width="100%" height="100%" fill="url(#arena-spotlight)" />
      </svg>

      {/* Ambient Arcade Glow Orbs */}
      <div className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-[#E21B5A]/20 blur-[110px]" />
      <div className="absolute top-1/3 -right-24 w-[420px] h-[420px] rounded-full bg-[#00D2D3]/18 blur-[120px]" />
      <div className="absolute -bottom-28 left-1/3 w-96 h-96 rounded-full bg-[#7C3AED]/25 blur-[110px]" />

      {/* Floating Tactile Game Controller Symbols (calm, non-bouncing) */}
      <div className="hidden lg:flex absolute top-14 left-12 w-12 h-12 rounded-2xl bg-[#E21B3C]/20 border border-[#E21B3C]/40 items-center justify-center text-[#FF5C77] text-xl font-black rotate-12 shadow-lg">
        ▲
      </div>
      <div className="hidden lg:flex absolute bottom-16 left-20 w-11 h-11 rounded-2xl bg-[#1368CE]/20 border border-[#3B82F6]/40 items-center justify-center text-[#60A5FA] text-xl font-black -rotate-12 shadow-lg">
        ◆
      </div>
      <div className="hidden lg:flex absolute top-20 right-16 w-12 h-12 rounded-2xl bg-[#D89E00]/20 border border-amber-400/40 items-center justify-center text-amber-300 text-xl font-black -rotate-6 shadow-lg">
        ●
      </div>
      <div className="hidden lg:flex absolute bottom-20 right-14 w-11 h-11 rounded-2xl bg-[#26890C]/20 border border-emerald-400/40 items-center justify-center text-emerald-300 text-xl font-black rotate-12 shadow-lg">
        ■
      </div>
    </div>
  );
};

interface DemoVaultReward {
  title: string;
  effect: string;
  icon: string;
  badgeColor: string;
}

const DEMO_VAULT_REWARDS: DemoVaultReward[] = [
  {
    title: '2x Double Points!',
    effect: 'Your next correct answer scores double!',
    icon: '⚡',
    badgeColor: 'bg-cyan-400 text-slate-950',
  },
  {
    title: 'Aegis Shield Activated!',
    effect: 'Protected against the next Point Trap!',
    icon: '🛡️',
    badgeColor: 'bg-blue-500 text-white',
  },
  {
    title: '+300 Bonus Treasure!',
    effect: 'Instant +300 bonus points added to score!',
    icon: '💎',
    badgeColor: 'bg-amber-400 text-slate-950',
  },
];

const DEMO_OPTIONS = [
  { label: 'Memoization', shape: '▲', bg: 'bg-[#E21B3C] hover:bg-[#CE1535]', border: 'border-[#960F26]', isCorrect: true },
  { label: 'Greedy Choice', shape: '◆', bg: 'bg-[#1368CE] hover:bg-[#105AB5]', border: 'border-[#093D7E]', isCorrect: false },
  { label: 'Randomization', shape: '●', bg: 'bg-[#D89E00] hover:bg-[#BF8C00]', border: 'border-[#8C6700]', isCorrect: false },
  { label: 'Backtracking', shape: '■', bg: 'bg-[#26890C] hover:bg-[#20740A]', border: 'border-[#154F06]', isCorrect: false },
];

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const [quickPin, setQuickPin] = useState('');

  // Interactive Hero Mini-Arena state
  const [demoPickedIdx, setDemoPickedIdx] = useState<number | null>(null);
  const [demoScore, setDemoScore] = useState<number>(1250);
  const [demoStreak, setDemoStreak] = useState<number>(2);
  const [demoVaultReward, setDemoVaultReward] = useState<DemoVaultReward | null>(null);

  const handleQuickJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickPin.replace(/\s+/g, '').trim();
    if (cleaned) {
      navigate(`/join?pin=${encodeURIComponent(cleaned)}`);
    } else {
      navigate('/join');
    }
  };

  const handleDemoPick = (idx: number) => {
    if (demoPickedIdx !== null) return;
    setDemoPickedIdx(idx);
    if (DEMO_OPTIONS[idx].isCorrect) {
      setDemoScore((prev) => prev + 1000);
      setDemoStreak((prev) => prev + 1);
    } else {
      setDemoStreak(0);
    }
  };

  const handleOpenDemoVault = (boxIdx: number) => {
    if (demoVaultReward) return;
    const reward = DEMO_VAULT_REWARDS[boxIdx % DEMO_VAULT_REWARDS.length];
    setDemoVaultReward(reward);
    if (boxIdx === 2) {
      setDemoScore((prev) => prev + 300);
    }
  };

  const handleResetDemo = () => {
    setDemoPickedIdx(null);
    setDemoVaultReward(null);
    setDemoScore(1250);
    setDemoStreak(2);
  };

  const gameModes = [
    {
      name: 'Live Speed Arena',
      tag: 'SPEED MODE',
      tagline: 'Multiplayer Speed & Streak Combos',
      desc: 'High-energy live battles with ticking countdowns, speed-bonus scoring, multi-select rounds, and animated podium finishes.',
      icon: Gamepad2,
      shape: '▲',
      topBar: 'from-[#E21B3C] to-[#FF5C77]',
      borderHover: 'hover:border-[#E21B3C]',
      iconBg: 'bg-[#E21B3C] shadow-[0_4px_0_#960F26]',
      tagStyle: 'bg-rose-100 text-[#C81232] border-rose-200',
    },
    {
      name: 'ALIX Mystery Vault',
      tag: 'SURPRISE LOOT',
      tagline: '2x/3x Multipliers, Shields & Traps',
      desc: 'Trigger surprise treasure chests mid-quiz! Learners unlock Double Points, Triple Boosts, Aegis Shields, or dodge Point Traps.',
      icon: Gift,
      shape: '★',
      topBar: 'from-amber-400 to-yellow-500',
      borderHover: 'hover:border-amber-500',
      iconBg: 'bg-amber-500 shadow-[0_4px_0_#92400E]',
      tagStyle: 'bg-amber-100 text-amber-900 border-amber-300',
    },
    {
      name: 'Squad Team Battles',
      tag: 'SQUAD PVP',
      tagline: 'Collaborative Cohort Showdowns',
      desc: 'Rally students into Red Dragons, Blue Titans, or custom class squads where combined mastery drives team victory.',
      icon: Users2,
      shape: '■',
      topBar: 'from-[#00A6A6] to-cyan-400',
      borderHover: 'hover:border-[#00A6A6]',
      iconBg: 'bg-[#00A6A6] shadow-[0_4px_0_#006B6B]',
      tagStyle: 'bg-teal-100 text-teal-900 border-teal-200',
    },
    {
      name: 'ALIX AI Quiz Studio',
      tag: 'NEURAL AI',
      tagline: 'PDF, DOCX & Slide Synthesis',
      desc: 'Drop in lecture PDFs, Word docs, or PowerPoint decks to extract verified questions, cognitive traps, and flashcards in seconds.',
      icon: Sparkles,
      shape: '⚡',
      topBar: 'from-[#7C3AED] to-[#46178F]',
      borderHover: 'hover:border-[#7C3AED]',
      iconBg: 'bg-[#46178F] shadow-[0_4px_0_#240A4B]',
      tagStyle: 'bg-purple-100 text-[#46178F] border-purple-200',
    },
    {
      name: 'Peer Debate & Polls',
      tag: 'ACTIVE DEBATE',
      tagline: 'Harvard Peer Instruction & Live Charts',
      desc: 'Spot split misconceptions on live response charts, launch timed peer discussions, and unlock instant revotes.',
      icon: BarChart2,
      shape: '◆',
      topBar: 'from-[#1368CE] to-sky-400',
      borderHover: 'hover:border-[#1368CE]',
      iconBg: 'bg-[#1368CE] shadow-[0_4px_0_#093D7E]',
      tagStyle: 'bg-blue-100 text-[#0D4FA3] border-blue-200',
    },
    {
      name: 'Anti-Proxy Rosters',
      tag: 'SHIELD GUARD',
      tagline: 'Verified Roll Number Gatekeeping',
      desc: 'Whitelist Excel & CSV student rosters with rolling QR PINs to eliminate proxy joins and export clean attendance CSVs.',
      icon: ShieldCheck,
      shape: '🛡️',
      topBar: 'from-[#26890C] to-emerald-400',
      borderHover: 'hover:border-[#26890C]',
      iconBg: 'bg-[#26890C] shadow-[0_4px_0_#154F06]',
      tagStyle: 'bg-emerald-100 text-emerald-900 border-emerald-200',
    },
  ];

  const quests = [
    {
      step: '01',
      label: 'LEVEL 1',
      title: 'Forge Your Activity',
      desc: 'Build single-choice, multi-select, True/False, or Poll decks manually — or upload a PDF/PPTX to ALIX AI Studio.',
      badgeBg: 'bg-[#46178F] shadow-[0_4px_0_#240A4B]',
      accentText: 'text-[#46178F]',
    },
    {
      step: '02',
      label: 'LEVEL 2',
      title: 'Launch the Live PIN',
      desc: 'Project the auditorium lobby with QR & 6-digit PIN. Students join straight from any mobile browser in 3 seconds.',
      badgeBg: 'bg-[#1368CE] shadow-[0_4px_0_#093D7E]',
      accentText: 'text-[#1368CE]',
    },
    {
      step: '03',
      label: 'LEVEL 3',
      title: 'Battle, Loot & Master',
      desc: 'Run live questions, unlock Mystery Vaults, broadcast AI concept flashcards, and export instant attendance & analytics.',
      badgeBg: 'bg-[#26890C] shadow-[0_4px_0_#154F06]',
      accentText: 'text-[#26890C]',
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F6FA] text-[#252525] selection:bg-[#46178F] selection:text-white">
      {/* Sticky Top Navbar */}
      <Navbar />

      {/* ─── 1. NEXT-LEVEL GAMING ARENA HERO ─────────────────────────────────── */}
      <section
        id="main-content"
        className="relative overflow-hidden pt-10 pb-16 lg:pt-16 lg:pb-24 bg-gradient-to-br from-[#130529] via-[#260D52] to-[#110628] text-white border-b-4 border-[#46178F]"
      >
        <GamingArenaBackdrop />

        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* Left Column: High-Impact Headline, Quick PIN Bar & Tactile 3D CTAs */}
            <div className="lg:col-span-6 text-center lg:text-left space-y-6">
              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-heading font-black text-white tracking-tight leading-[1.06] drop-shadow-md">
                Turn Every Lecture Into a{' '}
                <span className="bg-gradient-to-r from-[#22D3EE] via-[#A78BFA] to-[#FBBF24] bg-clip-text text-transparent">
                  Live Game Arena.
                </span>
              </h1>

              <p className="text-base sm:text-lg text-purple-100/85 max-w-xl mx-auto lg:mx-0 font-medium leading-relaxed">
                Real-time multiplayer quizzes, surprise Mystery Vaults, squad battles, and AI-powered concept mastery — built for instant mobile play with zero app downloads.
              </p>

              {/* Inline Arcade Game PIN Quick-Join Bar */}
              <form
                onSubmit={handleQuickJoinSubmit}
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 p-2 rounded-2xl bg-white/10 border border-white/20 backdrop-blur-md shadow-2xl max-w-xl mx-auto lg:mx-0"
              >
                <div className="flex-1 flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#0D031F]/80 border border-white/15">
                  <span className="flex items-center gap-0.5 text-xs shrink-0">
                    <span className="text-[#E21B3C]">▲</span>
                    <span className="text-[#3B82F6]">◆</span>
                    <span className="text-amber-400">●</span>
                    <span className="text-emerald-400">■</span>
                  </span>
                  <input
                    type="text"
                    name="quickPin"
                    aria-label="Enter 6-digit Game PIN"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    spellCheck={false}
                    maxLength={8}
                    value={quickPin}
                    onChange={(e) => setQuickPin(e.target.value)}
                    placeholder="Enter 6-digit Game PIN…"
                    className="w-full bg-transparent text-white placeholder-purple-300/65 font-mono font-black tabular-nums text-sm sm:text-base tracking-widest outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="px-6 py-3 rounded-xl bg-[#00D2D3] hover:bg-[#00BDBD] border-b-4 border-[#008C8C] active:border-b-0 active:translate-y-1 text-slate-950 font-heading font-black text-sm sm:text-base transition-all flex items-center justify-center gap-2 cursor-pointer shrink-0 shadow-lg"
                >
                  <Swords className="w-4 h-4 stroke-[2.75]" />
                  <span>Join Arena</span>
                  <ArrowRight className="w-4 h-4 stroke-[3]" />
                </button>
              </form>

              {/* Educator Action Buttons */}
              <div className="flex flex-wrap items-center justify-center lg:justify-start gap-3 pt-1">
                <Link
                  to="/create"
                  className="px-6 py-3.5 rounded-xl bg-[#1368CE] hover:bg-[#0E58B3] border-b-4 border-[#093D7E] active:border-b-0 active:translate-y-1 text-white font-heading font-black text-sm sm:text-base shadow-lg transition-all flex items-center gap-2 cursor-pointer"
                >
                  <PlusSquare className="w-4 h-4 stroke-[2.5]" />
                  <span>Create Activity</span>
                </Link>

                <Link
                  to="/dashboard"
                  className="px-6 py-3.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/25 border-b-4 border-b-black/40 active:border-b active:translate-y-1 text-white font-heading font-black text-sm sm:text-base backdrop-blur-sm transition-all flex items-center gap-2 cursor-pointer"
                >
                  <Crown className="w-4 h-4 text-amber-300" />
                  <span>Educator Hub</span>
                </Link>
              </div>

              {/* Compact Capability HUD Strip */}
              <div className="pt-4 flex flex-wrap items-center justify-center lg:justify-start gap-x-6 gap-y-2 text-xs font-bold text-purple-200/90">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  Zero App Downloads
                </span>
                <span className="flex items-center gap-1.5">
                  <Zap className="w-4 h-4 text-cyan-300" />
                  Live Projector Sync
                </span>
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-amber-300" />
                  Anti-Proxy Whitelist
                </span>
              </div>
            </div>

            {/* Right Column: Interactive Playable Live Arena Demo Console */}
            <div className="lg:col-span-6">
              <div className="relative rounded-3xl bg-[#0D041E]/95 border-2 border-purple-500/40 shadow-[0_14px_45px_rgba(0,0,0,0.55),0_6px_0_#3B0764] p-4 sm:p-6 space-y-4 backdrop-blur-xl">
                {/* Console Top HUD Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/15">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[10px] font-black uppercase tracking-wider">
                      <Radio className="w-3 h-3 animate-pulse" />
                      <span>Try Live Demo</span>
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-300 text-[10px] font-black">
                      <Flame className="w-3 h-3 fill-current" />
                      <span>{demoStreak}x Streak</span>
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <div
                      aria-live="polite"
                      className="px-3 py-1 rounded-xl bg-white/10 border border-white/15 flex items-center gap-1.5 text-xs font-mono font-black tabular-nums text-cyan-300"
                    >
                      <Trophy className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                      <span>{demoScore.toLocaleString()} PTS</span>
                    </div>
                    {demoPickedIdx !== null && (
                      <button
                        type="button"
                        onClick={handleResetDemo}
                        aria-label="Replay interactive preview"
                        title="Replay interactive preview"
                        className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white/80 hover:text-white transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Question Prompt */}
                <div className="space-y-1">
                  <div className="text-[11px] font-black uppercase tracking-wider text-purple-300">
                    Question 3 of 5 • Interactive Preview
                  </div>
                  <h2 className="text-base sm:text-lg font-heading font-extrabold text-white leading-snug">
                    Which technique stores subproblem results to avoid redundant work in Dynamic Programming?
                  </h2>
                </div>

                {/* 4 Tactile 3D Arcade Answer Buttons */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {DEMO_OPTIONS.map((opt, idx) => {
                    const isSelected = demoPickedIdx === idx;
                    const isRevealed = demoPickedIdx !== null;

                    let visualClass = `${opt.bg} border-b-4 ${opt.border} text-white`;
                    if (isRevealed) {
                      if (opt.isCorrect) {
                        visualClass = `${opt.bg} border-b-4 ${opt.border} text-white ring-4 ring-emerald-300 brightness-110`;
                      } else if (isSelected) {
                        visualClass = 'bg-rose-950/90 border-b-4 border-rose-900 text-rose-200 ring-2 ring-rose-400';
                      } else {
                        visualClass = 'bg-white/5 border-b-4 border-black/40 text-white/40';
                      }
                    }

                    return (
                      <button
                        key={opt.label}
                        type="button"
                        disabled={isRevealed}
                        onClick={() => handleDemoPick(idx)}
                        className={`p-3.5 rounded-xl font-heading font-extrabold text-xs sm:text-sm flex items-center justify-between gap-2 transition-all active:border-b-0 active:translate-y-1 disabled:active:translate-y-0 cursor-pointer disabled:cursor-default shadow-md ${visualClass}`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span className="w-7 h-7 rounded-lg bg-black/25 flex items-center justify-center text-xs font-black shrink-0">
                            {opt.shape}
                          </span>
                          <span className="truncate">{opt.label}</span>
                        </span>
                        {isRevealed && opt.isCorrect && (
                          <span className="px-1.5 py-0.5 rounded bg-white text-emerald-700 text-[10px] font-black shrink-0">
                            ✓ +1000
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Live Interactive Mystery Vault Unlock Strip */}
                {demoPickedIdx === null ? (
                  <div className="p-3 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between text-xs text-purple-200">
                    <span className="font-semibold">👆 Tap any answer tile above to test the arena feel!</span>
                    <span className="font-mono text-cyan-300 font-bold">PIN: 240 743</span>
                  </div>
                ) : !demoVaultReward ? (
                  <div className="p-3.5 rounded-2xl bg-gradient-to-r from-amber-500/20 via-yellow-400/15 to-amber-500/20 border border-amber-300/40 space-y-2.5 animate-fade-in">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-heading font-black text-amber-300 flex items-center gap-1.5">
                        <Sparkles className="w-4 h-4" />
                        <span>
                          {DEMO_OPTIONS[demoPickedIdx].isCorrect
                            ? 'Correct! Mystery Vault Unlocked — Pick 1 Chest:'
                            : 'Good try! Mystery Vault Round — Pick 1 Chest:'}
                        </span>
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {[0, 1, 2].map((bIdx) => (
                        <button
                          key={bIdx}
                          type="button"
                          onClick={() => handleOpenDemoVault(bIdx)}
                          className="py-2.5 px-2 rounded-xl bg-gradient-to-b from-amber-300 via-amber-400 to-yellow-600 border-b-4 border-amber-900 active:border-b-0 active:translate-y-1 text-amber-950 font-heading font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer hover:brightness-105 transition-all shadow-md"
                        >
                          <span className="text-base">🎁</span>
                          <span>Vault #{bIdx + 1}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-between gap-3 animate-fade-in">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-2xl shrink-0">
                        {demoVaultReward.icon}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-heading font-black text-white flex items-center gap-2 flex-wrap">
                          <span>{demoVaultReward.title}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${demoVaultReward.badgeColor}`}>
                            BUFF ARMED
                          </span>
                        </div>
                        <div className="text-[11px] text-emerald-200 truncate">{demoVaultReward.effect}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleResetDemo}
                      className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-black shrink-0 cursor-pointer transition-colors"
                    >
                      Replay
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 2. GAME MODES & POWER-UPS GRID ──────────────────────────────────── */}
      <section className="py-16 sm:py-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        <div className="text-center max-w-3xl mx-auto mb-12 space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-widest text-[#46178F]">
            <Gamepad2 className="w-4 h-4" />
            <span>Arcade Power-Ups & Modes</span>
          </div>
          <h2 className="text-3xl sm:text-4xl font-heading font-black text-[#1E1B4B] tracking-tight">
            Built for High-Energy Classrooms
          </h2>
          <p className="text-slate-600 text-sm sm:text-base max-w-xl mx-auto font-medium">
            Every mechanic students love from modern games — paired with rock-solid university assessment integrity.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
          {gameModes.map((m) => {
            const Icon = m.icon;
            return (
              <div
                key={m.name}
                className={`group relative overflow-hidden rounded-2xl bg-white border-2 border-slate-200 border-b-[5px] ${m.borderHover} shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all duration-150 flex flex-col`}
              >
                {/* Vibrant Top Energy Accent Strip */}
                <div className={`h-1.5 w-full bg-gradient-to-r ${m.topBar}`} />

                <div className="p-6 flex-1 flex flex-col">
                  <div className="flex items-center justify-between mb-4">
                    <div
                      className={`w-12 h-12 rounded-2xl flex items-center justify-center text-white transition-transform group-hover:scale-105 ${m.iconBg}`}
                    >
                      <Icon className="w-6 h-6" />
                    </div>
                    <span
                      className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-lg border ${m.tagStyle}`}
                    >
                      {m.shape} {m.tag}
                    </span>
                  </div>

                  <h3 className="text-lg font-heading font-black text-slate-900 mb-1">
                    {m.name}
                  </h3>
                  <div className="text-xs font-extrabold text-[#46178F] mb-2">
                    {m.tagline}
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-medium">
                    {m.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ─── 3. QUEST PROGRESSION: 3 STEPS TO LAUNCH ─────────────────────────── */}
      <section className="py-16 bg-white border-y border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12 space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-widest text-[#1368CE]">
              <Trophy className="w-4 h-4 text-amber-500" />
              <span>3-Step Classroom Quest</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-heading font-black text-slate-900">
              From Lecture Slides to Live Arena in 2 Minutes
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {quests.map((q) => (
              <div
                key={q.step}
                className="relative p-6 rounded-2xl bg-[#F8F9FC] border-2 border-slate-200 border-b-4 text-center space-y-3 hover:border-purple-300 transition-all"
              >
                <div
                  className={`w-12 h-12 mx-auto rounded-2xl text-white font-heading font-black text-lg flex items-center justify-center ${q.badgeBg}`}
                >
                  {q.step}
                </div>
                <div className={`text-[10px] font-black uppercase tracking-widest ${q.accentText}`}>
                  {q.label}
                </div>
                <h3 className="text-base sm:text-lg font-heading font-black text-slate-900">
                  {q.title}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 font-medium leading-relaxed">
                  {q.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── 4. CLOSING ARCADE CTA BANNER ────────────────────────────────────── */}
      <section className="py-12 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto w-full">
        <div className="rounded-3xl bg-gradient-to-r from-[#240A4B] via-[#3A1278] to-[#1A0838] p-8 sm:p-10 text-white shadow-xl border-2 border-purple-500/30 flex flex-col md:flex-row items-center justify-between gap-6 relative overflow-hidden">
          <div className="absolute -right-16 -top-16 w-64 h-64 rounded-full bg-cyan-400/15 blur-3xl pointer-events-none" />
          <div className="relative z-10 text-center md:text-left space-y-2 max-w-xl">
            <h2 className="text-2xl sm:text-3xl font-heading font-black text-white tracking-tight">
              Ready to Level Up Your Next Lecture?
            </h2>
            <p className="text-xs sm:text-sm text-purple-200 font-medium">
              Start hosting live games, Mystery Vault rounds, and real-time analytics directly from your browser.
            </p>
          </div>
          <div className="relative z-10 flex flex-wrap items-center justify-center gap-3 shrink-0">
            <Link
              to="/join"
              className="px-6 py-3 rounded-xl bg-[#00D2D3] hover:bg-[#00BDBD] border-b-4 border-[#008C8C] active:border-b-0 active:translate-y-1 text-slate-950 font-heading font-black text-sm transition-all flex items-center gap-2 cursor-pointer shadow-lg"
            >
              <Gamepad2 className="w-4 h-4" />
              <span>Join with PIN</span>
            </Link>
            <Link
              to="/dashboard"
              className="px-6 py-3 rounded-xl bg-white hover:bg-slate-100 border-b-4 border-slate-300 active:border-b-0 active:translate-y-1 text-[#240A4B] font-heading font-black text-sm transition-all flex items-center gap-2 cursor-pointer shadow-lg"
            >
              <span>Launch Dashboard</span>
              <ArrowRight className="w-4 h-4 stroke-[2.5]" />
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <Footer />
    </div>
  );
};

export default LandingPage;
