import React from 'react';
import { CheckCircle2, Globe, Loader2, X } from 'lucide-react';
import type { RankingProgress } from '../types/capitalgrid.ts';

interface Props {
  progress: RankingProgress;
  onCancel?: () => void;
}

export const LiveRankingProgressCard: React.FC<Props> = ({ progress, onCancel }) => {
  const pct =
    progress.totalCount > 0
      ? Math.min(100, Math.round((progress.completedCount / progress.totalCount) * 100))
      : 0;

  const liveTop5 = [...progress.scoredPreview]
    .filter((r) => !r.macro_veto_flag && !r.inav_veto_flag)
    .sort((a, b) => b.context_score - a.context_score)
    .slice(0, 5);

  const stageLabel =
    progress.phase === 'macro'
      ? `Phase 1/3 · Checking NSE live news & macro regime for ${progress.effectiveTradeDate}...`
      : progress.phase === 'scoring'
      ? `Phase 2/3 · Batch ${progress.currentBatch} of ${progress.totalBatches} · Scoring ${progress.activeBatchSymbols.slice(0, 5).join(', ')}${progress.activeBatchSymbols.length > 5 ? ` +${progress.activeBatchSymbols.length - 5}` : ''}`
      : progress.phase === 'completing'
      ? `Phase 2/3 · Running completion pass on remaining ETFs for 100% AI coverage...`
      : `Phase 3/3 · Computing full audit metrics & saving ${progress.totalCount}/${progress.totalCount} to Firestore...`;

  return (
    <div className="bg-white border border-slate-300 rounded-lg p-5 space-y-4">
      {/* Header Row with Big Live X / 75 Counter */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-900 shrink-0" />
            <span className="truncate">{stageLabel}</span>
          </div>
          <div className="text-xs text-slate-500 font-mono">
            Effective NSE Session: {progress.effectiveTradeDate} ({progress.effectiveDayLabel})
            {progress.isMarketClosed && progress.closureReason
              ? ` · Fallback from ${progress.closureReason}`
              : ''}
            {progress.geminiModel ? ` · Model: ${progress.geminiModel}` : ''}
          </div>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <div className="text-right font-mono tabular-nums">
            <div className="text-2xl font-bold text-slate-900 leading-none">
              {progress.completedCount} / {progress.totalCount}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {pct}% ETFs analyzed · Batch {progress.currentBatch}/{progress.totalBatches}
            </div>
          </div>
          {onCancel && progress.phase !== 'saving' && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
              title="Cancel ranking run"
            >
              <X className="w-3.5 h-3.5" />
              Stop
            </button>
          )}
        </div>
      </div>

      {/* Progress Bar */}
      <div className="w-full h-2.5 bg-slate-100 rounded-sm overflow-hidden border border-slate-200">
        <div
          className="h-full bg-slate-900 transition-all duration-300 ease-out"
          style={{ width: `${Math.max(progress.phase === 'macro' ? 4 : pct, 3)}%` }}
        />
      </div>

      {/* 3-Step Pipeline Status */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="border border-slate-200 rounded-md px-3 py-2.5 bg-slate-50/70">
          <div className="flex items-center justify-between font-medium text-slate-800">
            <span>1. Live News &amp; Macro</span>
            {progress.phase === 'macro' ? (
              <span className="font-mono text-[11px] text-slate-600">Running...</span>
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
            )}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono">
            {progress.phase === 'macro'
              ? 'Querying Google Search for NSE catalysts'
              : progress.searchGrounded
              ? `${progress.searchQueriesCount} queries · ${progress.newsSourcesCount} news sources`
              : 'AI macro briefing ready (no live search)'}
          </div>
        </div>

        <div className="border border-slate-200 rounded-md px-3 py-2.5 bg-slate-50/70">
          <div className="flex items-center justify-between font-medium text-slate-800">
            <span>2. Batch ETF Scoring</span>
            {progress.phase === 'saving' ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
            ) : (
              <span className="font-mono text-[11px] text-slate-700 tabular-nums">
                {progress.completedCount}/{progress.totalCount}
              </span>
            )}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono">
            {progress.phase === 'macro'
              ? `Queued (${progress.totalBatches} fast batches)`
              : `Batch ${progress.currentBatch}/${progress.totalBatches} · 10 ETFs per call`}
          </div>
        </div>

        <div className="border border-slate-200 rounded-md px-3 py-2.5 bg-slate-50/70">
          <div className="flex items-center justify-between font-medium text-slate-800">
            <span>3. Audit &amp; Persistence</span>
            <span className="font-mono text-[11px] text-slate-500">
              {progress.phase === 'saving' ? 'Saving...' : 'Pending'}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono">
            SHA-256 snapshot + Firestore save
          </div>
        </div>
      </div>

      {/* Live Macro Headline once Phase 1 completes */}
      {progress.macroHeadline && (
        <div className="pt-2 border-t border-slate-100 flex items-start gap-2 text-xs text-slate-700">
          <Globe className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-slate-900">Macro Regime: </span>
            {progress.macroHeadline}
          </div>
        </div>
      )}

      {/* Live Top-5 Eligible Leaders Updating After Every Batch */}
      {liveTop5.length > 0 && (
        <div className="pt-2 border-t border-slate-100">
          <div className="text-[11px] font-medium text-slate-500 uppercase tracking-wider mb-2">
            Live Eligible Leaders So Far ({progress.scoredPreview.length} of {progress.totalCount} scored)
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {liveTop5.map((item, idx) => (
              <div
                key={item.symbol}
                className="border border-slate-200 rounded px-2.5 py-2 bg-slate-50/60"
              >
                <div className="flex items-center justify-between font-mono text-xs">
                  <span className="font-semibold text-slate-900">
                    #{idx + 1} {item.symbol}
                  </span>
                  <span className="font-bold text-emerald-700 tabular-nums">
                    {item.context_score.toFixed(1)}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 truncate">
                  {item.micro_sector_driver}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
