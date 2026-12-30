import React from 'react';
import { Clock, Zap } from 'lucide-react';

export interface QuestionCardProps {
  questionIndex: number;
  totalQuestions: number;
  questionText: string;
  category?: string;
  points?: number;
  timeLimit?: number;
}

export const QuestionCard: React.FC<QuestionCardProps> = ({
  questionIndex,
  totalQuestions,
  questionText,
  category = 'Active Assessment',
  points = 1000,
  timeLimit = 30,
}) => {
  const safeTotal = Math.max(1, totalQuestions);
  const progressPct = Math.max(0, Math.min(100, Math.round((questionIndex / safeTotal) * 100)));

  return (
    <div className="w-full bg-white rounded-2xl border border-alix-slate-200 shadow-alix-md relative overflow-hidden">
      {/* Subtle Question Progress Bar */}
      <div
        role="progressbar"
        aria-label={`Question ${questionIndex} of ${safeTotal}`}
        aria-valuenow={questionIndex}
        aria-valuemin={1}
        aria-valuemax={safeTotal}
        className="h-1.5 w-full bg-alix-slate-100"
      >
        <div
          className="h-full bg-[#46178F] transition-[width] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <div className="p-5 sm:p-7">
        {/* Top Meta Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3.5 border-b border-alix-slate-100">
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-2.5 py-1 rounded-md bg-alix-violet-100 text-[#46178F] text-xs font-bold uppercase tracking-wider tabular-nums shrink-0">
              Question {questionIndex} of {safeTotal}
            </span>
            <span className="text-xs font-medium text-alix-slate-600 truncate">
              {category}
            </span>
          </div>

          <div className="flex items-center gap-4 text-xs font-semibold text-alix-slate-600 tabular-nums shrink-0">
            <div className="flex items-center gap-1 text-alix-cyan-700">
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{timeLimit}s</span>
            </div>
            <div className="flex items-center gap-1 text-alix-coral-600">
              <Zap className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              <span>Up to {points} pts</span>
            </div>
          </div>
        </div>

        {/* Main Question Text */}
        <h2 className="text-lg sm:text-2xl lg:text-3xl font-heading font-bold text-alix-indigo leading-snug break-words">
          {questionText}
        </h2>
      </div>
    </div>
  );
};

export default QuestionCard;
