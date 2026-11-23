import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Newspaper,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { formatPct } from '../lib/math.ts';
import type { IstMarketClockStatus } from '../lib/nseCalendar.ts';
import type {
  NewsAuditRun,
  NewsImpactAction,
  NewsRiskStance,
  PositionStretchNewsAction,
} from '../types/capitalgrid.ts';

interface Props {
  newsAudits: NewsAuditRun[];
  clockStatus: IstMarketClockStatus;
  pickupTimeIst: string;
  briefingTimeIst: string;
  autoPreMarketEnabled: boolean;
  busyAction: string | null;
  onChangePickupTime: (hhmm: string) => void;
  onChangeBriefingTime: (hhmm: string) => void;
  onToggleAutoPreMarket: (enabled: boolean) => void;
  onRunPreMarketNews: (triggeredBy: 'MANUAL_PREMARKET' | 'INTRADAY_REFRESH') => void;
}

const IMPACT_META: Record<
  NewsImpactAction,
  { label: string; textClass: string; bgClass: string }
> = {
  HOLD_STRETCH_BOOST: {
    label: 'Stretch Boost (> +6%)',
    textClass: 'text-indigo-800',
    bgClass: 'bg-indigo-50 border-indigo-200',
  },
  BOOK_AT_6PCT_CAUTION: {
    label: 'Book @ +6% Caution',
    textClass: 'text-amber-900',
    bgClass: 'bg-amber-50 border-amber-200',
  },
  BUY_TAILWIND: {
    label: 'Buy Tailwind',
    textClass: 'text-emerald-800',
    bgClass: 'bg-emerald-50 border-emerald-200',
  },
  MACRO_VETO_WARNING: {
    label: 'Macro Veto Warning',
    textClass: 'text-red-800',
    bgClass: 'bg-red-50 border-red-200',
  },
  NEUTRAL_WATCH: {
    label: 'Neutral Watch',
    textClass: 'text-slate-700',
    bgClass: 'bg-slate-50 border-slate-200',
  },
};

const RISK_STANCE_LABELS: Record<NewsRiskStance, { label: string; className: string }> = {
  RISK_ON: { label: 'RISK-ON (Supportive Trend)', className: 'text-emerald-700' },
  SELECTIVE: { label: 'SELECTIVE (Sector Rotation)', className: 'text-amber-800' },
  DEFENSIVE: { label: 'DEFENSIVE (Protect Gains)', className: 'text-red-700' },
};

const STRETCH_ACTION_LABELS: Record<
  PositionStretchNewsAction,
  { label: string; className: string }
> = {
  STRETCH_HIGHER: { label: 'Stretch Higher (Trail Floor)', className: 'text-indigo-700 font-semibold' },
  HOLD_TIGHT_FLOOR: { label: 'Hold Tight +6% Floor', className: 'text-amber-800 font-semibold' },
  BOOK_6PCT_NOW: { label: 'Book +6% Now (No Greed)', className: 'text-red-700 font-semibold' },
  WAIT_TARGET: { label: 'Hold Toward +6% Target', className: 'text-slate-700 font-medium' },
};

export const NewsAuditView: React.FC<Props> = ({
  newsAudits,
  clockStatus,
  pickupTimeIst,
  briefingTimeIst,
  autoPreMarketEnabled,
  busyAction,
  onChangePickupTime,
  onChangeBriefingTime,
  onToggleAutoPreMarket,
  onRunPreMarketNews,
}) => {
  const [selectedAuditId, setSelectedAuditId] = useState<string>('');
  const [impactFilter, setImpactFilter] = useState<'ALL' | NewsImpactAction>('ALL');

  const activeAudit = useMemo(() => {
    if (selectedAuditId) {
      return newsAudits.find((a) => a.id === selectedAuditId) ?? newsAudits[0] ?? null;
    }
    return newsAudits[0] ?? null;
  }, [newsAudits, selectedAuditId]);

  const filteredItems = useMemo(() => {
    if (!activeAudit) return [];
    if (impactFilter === 'ALL') return activeAudit.items;
    return activeAudit.items.filter((i) => i.impactAction === impactFilter);
  }, [activeAudit, impactFilter]);

  const hasTodayAudit = useMemo(
    () => newsAudits.some((a) => a.auditDate === clockStatus.istDate),
    [newsAudits, clockStatus.istDate]
  );

  const isRunning = busyAction === 'news';

  return (
    <div className="space-y-6">
      {/* Pre-Market Pick-Up Schedule & Control Card */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500 font-mono">
              <Clock className="w-3.5 h-3.5 text-slate-500" />
              <span>
                IST Now: {clockStatus.istDate} {clockStatus.istTimeHHMM} · {clockStatus.windowLabel}
              </span>
            </div>
            <h1 className="mt-1 text-lg font-semibold text-slate-900">
              Strict Pre-Market News Reading &amp; Audit Log
            </h1>
            <p className="mt-0.5 text-xs text-slate-600">
              Full audit of every live news headline read before NSE open: what we read, what we understood, and how it guides buy, stretch, or +6% profit booking.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                onRunPreMarketNews(clockStatus.isMarketOpen ? 'INTRADAY_REFRESH' : 'MANUAL_PREMARKET')
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRunning ? 'animate-spin' : ''}`} />
              {isRunning
                ? 'Reading Live Pre-Market News...'
                : hasTodayAudit
                ? 'Re-Run News Audit Now'
                : 'Run Today’s Pre-Market News Scan'}
            </button>
          </div>
        </div>

        {/* Schedule Config Row */}
        <div className="pt-3.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <div className="inline-flex items-center gap-2">
              <label htmlFor="pickup-time-ist" className="font-medium text-slate-700 whitespace-nowrap">
                Stage 1 News (IST):
              </label>
              <input
                id="pickup-time-ist"
                type="time"
                value={pickupTimeIst}
                onChange={(e) => onChangePickupTime(e.target.value)}
                className="px-2 py-1 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
              />
            </div>

            <div className="inline-flex items-center gap-2">
              <label htmlFor="briefing-time-ist" className="font-medium text-slate-700 whitespace-nowrap">
                Stage 2 Briefing (IST):
              </label>
              <input
                id="briefing-time-ist"
                type="time"
                value={briefingTimeIst}
                onChange={(e) => onChangeBriefingTime(e.target.value)}
                className="px-2 py-1 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
              />
              <span className="text-slate-500">(NSE opens 09:15 IST)</span>
            </div>

            <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={autoPreMarketEnabled}
                onChange={(e) => onToggleAutoPreMarket(e.target.checked)}
                className="rounded border-slate-300 text-slate-900"
              />
              <span>Auto-run {pickupTimeIst} news &amp; {briefingTimeIst} ETF notes daily</span>
            </label>
          </div>

          <div className="flex items-center gap-3">
            {newsAudits.length > 0 && (
              <div className="inline-flex items-center gap-2">
                <label htmlFor="news-audit-history" className="text-slate-500">
                  Audit Archive:
                </label>
                <select
                  id="news-audit-history"
                  value={activeAudit?.id ?? ''}
                  onChange={(e) => setSelectedAuditId(e.target.value)}
                  className="px-2.5 py-1 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
                >
                  {newsAudits.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.auditDate} · {a.items.length} stories ({a.overallRiskStance})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Empty State */}
      {!activeAudit ? (
        <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-3">
          <Newspaper className="w-7 h-7 text-slate-400 mx-auto" />
          <div className="text-base font-semibold text-slate-900">
            No Pre-Market News Audit Saved Yet
          </div>
          <p className="text-xs text-slate-600 max-w-xl mx-auto leading-relaxed">
            Click <strong>Run Today’s Pre-Market News Scan</strong> to read live Indian and global pre-market news via Google Search, log exactly what was read, what was understood, and how it adjusts your +6% booking vs. profit-stretch triggers. Every future day will automatically pick up at <strong>{pickupTimeIst} IST</strong>.
          </p>
          <div className="pt-1">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => onRunPreMarketNews('MANUAL_PREMARKET')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRunning ? 'animate-spin' : ''}`} />
              {isRunning ? 'Reading Live News...' : 'Start First Pre-Market News Audit'}
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Macro & Anti-Greed Synthesis Card */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono text-slate-500">
                  <span>Audit Date: {activeAudit.auditDate}</span>
                  <span>·</span>
                  <span>Pick-Up: {activeAudit.pickupTimeIst} IST</span>
                  <span>·</span>
                  <span>{activeAudit.marketWindowLabel}</span>
                  <span>·</span>
                  <span className={RISK_STANCE_LABELS[activeAudit.overallRiskStance].className + ' font-semibold font-sans'}>
                    {RISK_STANCE_LABELS[activeAudit.overallRiskStance].label}
                  </span>
                </div>
                <h2 className="mt-1.5 text-base font-semibold text-slate-900">
                  {activeAudit.marketRegimeHeadline}
                </h2>
              </div>

              <div className="text-xs font-mono text-slate-500 text-left md:text-right shrink-0">
                <div>
                  {activeAudit.searchGrounded
                    ? `Google Search Verified (${activeAudit.groundingSources.length} sources)`
                    : 'Model Synthesis (Search unavailable)'}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  {activeAudit.items.length} stories audited · {activeAudit.geminiModel}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5">
                <div className="font-semibold text-slate-900 uppercase tracking-wider text-[11px]">
                  Overnight Global Cues Read
                </div>
                <p className="mt-1.5 text-slate-700 leading-relaxed">
                  {activeAudit.globalCuesSummary || 'No global cues summary recorded.'}
                </p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5">
                <div className="font-semibold text-slate-900 uppercase tracking-wider text-[11px]">
                  India Pre-Market &amp; Macro Flows Read
                </div>
                <p className="mt-1.5 text-slate-700 leading-relaxed">
                  {activeAudit.indiaMacroSummary || 'No India macro summary recorded.'}
                </p>
              </div>
            </div>

            <div className="bg-emerald-50 border border-emerald-200 rounded-md px-4 py-3 text-xs text-emerald-950 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">Anti-Greed Discipline Today:</span>{' '}
                {activeAudit.antiGreedPolicyNote}
              </div>
            </div>
          </div>

          {/* SECTION 1: STRICT NEWS AUDIT LOG (WHAT WE READ -> UNDERSTOOD -> MODEL IMPACT) */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  1. News Reading Audit ({filteredItems.length} of {activeAudit.items.length} Stories)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Every story explicitly audited into: What We Read → What We Understood → How It Helps Our Model
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {(
                  [
                    ['ALL', 'All'],
                    ['HOLD_STRETCH_BOOST', 'Stretch Boost'],
                    ['BOOK_AT_6PCT_CAUTION', 'Book +6% Caution'],
                    ['BUY_TAILWIND', 'Buy Tailwind'],
                    ['MACRO_VETO_WARNING', 'Macro Veto'],
                    ['NEUTRAL_WATCH', 'Watch'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setImpactFilter(key)}
                    className={`px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap ${
                      impactFilter === key
                        ? 'bg-slate-900 text-white border-slate-900 font-medium'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-slate-200">
              {filteredItems.map((item, idx) => {
                const meta = IMPACT_META[item.impactAction] ?? IMPACT_META.NEUTRAL_WATCH;
                return (
                  <article key={item.id || idx} className="p-5 space-y-3.5">
                    <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-2.5">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono text-slate-400">#{idx + 1}</span>
                          <span className="font-semibold text-slate-900 text-sm">
                            {item.headline}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                          <span className="font-medium text-slate-700">{item.sourceTitle}</span>
                          <span>·</span>
                          <span className="font-mono">{item.publishedTag}</span>
                          <span>·</span>
                          <span className="font-mono">Confidence: {item.confidence}</span>
                          {item.sourceUrl && (
                            <>
                              <span>·</span>
                              <a
                                href={item.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-950 underline"
                              >
                                Verify Source
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-col md:items-end gap-1 shrink-0">
                        <span
                          className={`inline-block px-2.5 py-1 text-[11px] font-semibold border rounded-md ${meta.bgClass} ${meta.textClass}`}
                        >
                          {meta.label}
                        </span>
                        {(item.impactedSymbols.length > 0 || item.impactedThemes.length > 0) && (
                          <div className="text-[11px] font-mono text-slate-500">
                            {item.impactedSymbols.length > 0
                              ? item.impactedSymbols.join(', ')
                              : item.impactedThemes.join(', ')}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Explicit 3-Column Audit Breakdown */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
                      <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          What We Read
                        </div>
                        <p className="mt-1.5 text-slate-800 leading-relaxed">{item.whatWeRead}</p>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          What We Understood
                        </div>
                        <p className="mt-1.5 text-slate-800 leading-relaxed">
                          {item.whatWeUnderstood}
                        </p>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-md p-3">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-900">
                          How It Helps Our Model
                        </div>
                        <p className="mt-1.5 text-slate-800 leading-relaxed">
                          {item.howItHelpsModel}
                        </p>
                      </div>
                    </div>
                  </article>
                );
              })}

              {filteredItems.length === 0 && (
                <div className="p-8 text-center text-xs text-slate-500">
                  No news stories match the selected impact filter.
                </div>
              )}
            </div>
          </div>

          {/* SECTION 2: PORTFOLIO HOLD / STRETCH & ANTI-GREED NEWS MATRIX */}
          {activeAudit.positionGuidance.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="p-5 border-b border-slate-200">
                <h3 className="text-base font-semibold text-slate-900">
                  2. ETF Hold / Stretch News Matrix (Anti-Greed Trigger Guidance)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  How today’s pre-market news sets upper intraday sell triggers and protective profit floors on your held ETFs &amp; watchlist
                </p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                      <th className="py-2.5 px-3.5">ETF</th>
                      <th className="py-2.5 px-3.5 text-right">Live P&amp;L</th>
                      <th className="py-2.5 px-3.5">News Sentiment</th>
                      <th className="py-2.5 px-3.5">Model Hold Action</th>
                      <th className="py-2.5 px-3.5 text-right">Upper Trigger / Floor</th>
                      <th className="py-2.5 px-3.5">Catalyst &amp; Anti-Greed Rule</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeAudit.positionGuidance.map((g) => {
                      const actionMeta =
                        STRETCH_ACTION_LABELS[g.stretchAction] ?? STRETCH_ACTION_LABELS.WAIT_TARGET;
                      return (
                        <tr key={g.symbol} className="hover:bg-slate-50/70 align-top">
                          <td className="py-3 px-3.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                            {g.symbol}
                          </td>
                          <td
                            className={`py-3 px-3.5 text-right font-mono tabular-nums whitespace-nowrap ${
                              g.currentPnlPct > 0
                                ? 'text-emerald-700 font-semibold'
                                : g.currentPnlPct < 0
                                ? 'text-red-700'
                                : 'text-slate-500'
                            }`}
                          >
                            {g.currentPnlPct !== 0 ? formatPct(g.currentPnlPct, 2, true) : 'Watch'}
                          </td>
                          <td className="py-3 px-3.5 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 font-medium ${
                                g.newsSentiment === 'BULLISH'
                                  ? 'text-emerald-700'
                                  : g.newsSentiment === 'BEARISH'
                                  ? 'text-red-700'
                                  : 'text-slate-600'
                              }`}
                            >
                              {g.newsSentiment === 'BULLISH' ? (
                                <TrendingUp className="w-3.5 h-3.5" />
                              ) : g.newsSentiment === 'BEARISH' ? (
                                <AlertTriangle className="w-3.5 h-3.5" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              )}
                              {g.newsSentiment}
                            </span>
                          </td>
                          <td className={`py-3 px-3.5 whitespace-nowrap ${actionMeta.className}`}>
                            {actionMeta.label}
                          </td>
                          <td className="py-3 px-3.5 text-right font-mono tabular-nums whitespace-nowrap text-slate-800">
                            <div>
                              {g.recommendedUpperTriggerPct !== null
                                ? `Target +${g.recommendedUpperTriggerPct.toFixed(1)}%`
                                : 'Base +6.0%'}
                            </div>
                            {g.protectiveFloorPct !== null && (
                              <div className="text-[11px] text-slate-500">
                                Floor +{g.protectiveFloorPct.toFixed(1)}%
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3.5 text-slate-700 max-w-md space-y-1">
                            <div className="font-medium text-slate-900">{g.catalystSummary}</div>
                            <div className="text-[11px] text-slate-600">{g.antiGreedNote}</div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SECTION 3: VERIFIED SEARCH QUERIES & GROUNDING SOURCES */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <h3 className="text-sm font-semibold text-slate-900">
                3. Verification Proof — Search Queries &amp; Grounding Sources
              </h3>
              <span className="font-mono text-slate-500">
                {activeAudit.searchQueries.length} queries · {activeAudit.groundingSources.length} verified URLs · {activeAudit.groundedClaimsCount} grounded claims
              </span>
            </div>

            {activeAudit.searchQueries.length > 0 && (
              <div>
                <div className="font-semibold text-slate-700 mb-1.5">Google Search Queries Executed:</div>
                <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                  {activeAudit.searchQueries.map((q, idx) => (
                    <span
                      key={idx}
                      className="px-2 py-0.5 bg-slate-50 border border-slate-200 rounded-sm text-slate-700"
                    >
                      {q}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {activeAudit.groundingSources.length > 0 && (
              <div>
                <div className="font-semibold text-slate-700 mb-1.5">Verified News Articles Read:</div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {activeAudit.groundingSources.map((src, idx) => (
                    <a
                      key={idx}
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md text-slate-800 transition-colors"
                    >
                      <span className="truncate">{src.title}</span>
                      <ExternalLink className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
