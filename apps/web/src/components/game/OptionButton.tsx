import React from 'react';

export interface OptionButtonProps {
  index: number; // 0, 1, 2, 3
  text: string;
  selected?: boolean;
  isCorrect?: boolean;
  isRevealed?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  showDetails?: boolean;
  count?: number;
  percentage?: number;
  colorOnly?: boolean;
  multiSelect?: boolean;
}

const OPTION_THEMES = [
  {
    letter: 'A',
    keyHint: '1',
    shape: '▲',
    colorName: 'red',
    solidBg: 'bg-[#E21B3C] hover:bg-[#D01735] text-white shadow-[0_4px_0_#9E1329]',
    selectedRing: 'ring-4 ring-white shadow-xl scale-[1.01]',
    badgeBg: 'bg-black/20 text-white',
  },
  {
    letter: 'B',
    keyHint: '2',
    shape: '◆',
    colorName: 'blue',
    solidBg: 'bg-[#1368CE] hover:bg-[#105AB3] text-white shadow-[0_4px_0_#0D4589]',
    selectedRing: 'ring-4 ring-white shadow-xl scale-[1.01]',
    badgeBg: 'bg-black/20 text-white',
  },
  {
    letter: 'C',
    keyHint: '3',
    shape: '●',
    colorName: 'amber',
    solidBg: 'bg-[#D89E00] hover:bg-[#BF8C00] text-white shadow-[0_4px_0_#8C6700]',
    selectedRing: 'ring-4 ring-white shadow-xl scale-[1.01]',
    badgeBg: 'bg-black/20 text-white',
  },
  {
    letter: 'D',
    keyHint: '4',
    shape: '■',
    colorName: 'green',
    solidBg: 'bg-[#26890C] hover:bg-[#20740A] text-white shadow-[0_4px_0_#175407]',
    selectedRing: 'ring-4 ring-white shadow-xl scale-[1.01]',
    badgeBg: 'bg-black/20 text-white',
  },
];

export const OptionButton: React.FC<OptionButtonProps> = ({
  index,
  text,
  selected = false,
  isCorrect,
  isRevealed = false,
  disabled = false,
  onClick,
  showDetails = false,
  count = 0,
  percentage = 0,
  colorOnly = false,
  multiSelect = false,
}) => {
  const theme = OPTION_THEMES[index % OPTION_THEMES.length];

  let stateClasses = theme.solidBg;

  if (selected) {
    stateClasses = `${theme.solidBg} ${theme.selectedRing}`;
  }

  if (isRevealed) {
    if (isCorrect) {
      stateClasses = `${theme.solidBg} ring-4 ring-emerald-300 shadow-xl brightness-110`;
    } else if (selected && !isCorrect) {
      stateClasses = 'bg-rose-950/85 text-rose-200 shadow-[0_3px_0_#4C0519] opacity-80';
    } else {
      stateClasses = 'bg-slate-700/65 text-slate-300 shadow-[0_3px_0_#1E293B] opacity-45';
    }
  }

  const ariaProps = multiSelect
    ? { role: 'checkbox' as const, 'aria-checked': selected }
    : { 'aria-pressed': selected };

  const accessibleLabel = `Option ${theme.letter}${text ? `: ${text}` : ''}${
    isRevealed && isCorrect ? ' (Correct answer)' : ''
  }`;

  if (colorOnly) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        aria-label={accessibleLabel}
        {...ariaProps}
        className={`relative w-full min-h-[112px] p-6 sm:p-10 rounded-2xl transition-[transform,opacity,background-color,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] flex items-center justify-center group active:translate-y-[2px] active:shadow-none disabled:active:translate-y-0 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white ${stateClasses}`}
      >
        <div
          aria-hidden="true"
          className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl flex items-center justify-center font-black text-3xl sm:text-4xl shadow-inner transition-transform duration-150 group-hover:scale-105 bg-black/20 text-white"
        >
          <span className="drop-shadow-md">{theme.shape}</span>
        </div>
        <span
          aria-hidden="true"
          className="hidden sm:inline-flex absolute bottom-2.5 left-3 px-1.5 py-0.5 rounded bg-black/25 text-[10px] font-mono font-bold text-white/80"
        >
          {theme.keyHint}
        </span>
        {multiSelect && (
          <div
            aria-hidden="true"
            className={`absolute top-3 right-3 w-7 h-7 rounded-lg border-2 flex items-center justify-center font-black text-sm transition-[transform,background-color,border-color] duration-150 ${
              selected
                ? 'bg-white border-white text-emerald-700 shadow-md scale-105'
                : 'bg-black/25 border-white/60 text-transparent'
            }`}
          >
            ✓
          </div>
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={accessibleLabel}
      {...ariaProps}
      className={`relative w-full min-h-[64px] text-left p-4 sm:p-5 rounded-2xl transition-[transform,opacity,background-color,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] flex items-center justify-between group active:translate-y-[2px] active:shadow-none disabled:active:translate-y-0 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white ${stateClasses}`}
    >
      <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1 pr-2">
        {/* Shape Badge */}
        <div
          aria-hidden="true"
          className={`w-10 h-10 sm:w-12 sm:h-12 rounded-xl flex items-center justify-center font-black text-lg shadow-inner transition-transform duration-150 group-hover:scale-105 shrink-0 ${theme.badgeBg}`}
        >
          <span className="text-xl sm:text-2xl drop-shadow">{theme.shape}</span>
        </div>

        {/* Option Text */}
        <span className="text-sm sm:text-base md:text-lg font-heading font-bold leading-snug break-words min-w-0">
          {text}
        </span>
      </div>

      {/* Multi-Select Checkbox Indicator */}
      {multiSelect && !showDetails && (
        <div
          aria-hidden="true"
          className={`w-7 h-7 rounded-lg border-2 flex items-center justify-center font-black text-sm shrink-0 ml-2 transition-[transform,background-color,border-color] duration-150 ${
            selected
              ? 'bg-white border-white text-emerald-700 shadow-md scale-105'
              : 'bg-black/20 border-white/60 text-transparent'
          }`}
        >
          ✓
        </div>
      )}

      {/* Subtle Desktop Keyboard Hint */}
      {!multiSelect && !showDetails && !isRevealed && !disabled && (
        <span
          aria-hidden="true"
          className="hidden md:inline-flex items-center justify-center w-6 h-6 rounded-md bg-black/20 text-[11px] font-mono font-bold text-white/75 shrink-0 ml-2"
        >
          {theme.keyHint}
        </span>
      )}

      {/* Host distribution metrics */}
      {showDetails && (
        <div className="flex items-center gap-3 shrink-0 ml-2 bg-black/25 px-3 py-1.5 rounded-xl">
          <div className="text-right tabular-nums">
            <div className="text-sm font-black text-white">{percentage}%</div>
            <div className="text-[10px] text-white/85">{count} votes</div>
          </div>
          {isCorrect && (
            <div
              aria-hidden="true"
              className="w-6 h-6 rounded-full bg-white text-emerald-700 flex items-center justify-center text-xs font-black shadow-sm"
            >
              ✓
            </div>
          )}
        </div>
      )}
    </button>
  );
};

export default OptionButton;
