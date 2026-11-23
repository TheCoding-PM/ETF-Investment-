import React from 'react';
import { ArrowRight, CalendarClock, CheckCircle2, Play, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { formatINR, formatPct, formatUnits } from '../lib/math.ts';
import type { TradeDateResolution } from '../lib/nseCalendar.ts';
import {
  DEFAULT_CONTEXTSIX_V12_CONTROLS,
  PROFIT_STRETCH_LABELS,
  type AllocationDecision,
  type ContextSixV12Controls,
  type EtfSignalRun,
  type FundMetrics,
  type FundWorkspace,
  type RankingProgress,
  type TreasuryLedgerEntry,
} from '../types/capitalgrid.ts';
import { LiveRankingProgressCard } from './LiveRankingProgressCard.tsx';

interface Props {
  fund: FundWorkspace;
  metrics: FundMetrics;
  activeEtfCount: number;
  tradeDateInfo: TradeDateResolution;
  hasSavedEffectiveRun: boolean;
  isEffectiveRunOutdated?: boolean;
  latestRun: EtfSignalRun | null;
  decision: AllocationDecision | null;
  v12Controls?: ContextSixV12Controls;
  recentLedger: TreasuryLedgerEntry[];
  busyAction: string | null;
  rankingProgress: RankingProgress | null;
  onCancelRanking: () => void;
  onRunRanking: () => void;
  onForceRerunRanking: () => void;
  onSync75Universe: () => void;
  onSweepExits: () => void;
  onExecuteDecision: () => void;
  onDeductAiCost: () => void;
  onNavigate: (
    tab: 'daily' | 'overview' | 'selection' | 'allocation' | 'simulation' | 'ledger' | 'partners' | 'docs'
  ) => void;
}

export const CommandDeskView: React.FC<Props> = ({
  fund,
  metrics,
  activeEtfCount,
  tradeDateInfo,
  hasSavedEffectiveRun,
  isEffectiveRunOutdated = false,
  latestRun,
  decision,
  v12Controls,
  recentLedger,
  busyAction,
  rankingProgress,
  onCancelRanking,
  onRunRanking,
  onForceRerunRanking,
  onSync75Universe,
  onSweepExits,
  onExecuteDecision,
  onDeductAiCost,
  onNavigate,
}) => {
  const activeV12 = v12Controls ?? DEFAULT_CONTEXTSIX_V12_CONTROLS;
  const exitReadyCount = metrics.exitReadyPositions.length;

  return (
    <div className="space-y-6">
      {activeEtfCount !== 75 && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="text-xs text-amber-900">
            <span className="font-semibold">75-ETF NSE Universe Available:</span> Your workspace currently tracks {activeEtfCount} ETFs. Sync the full 75-ETF list from your uploaded CSV.
          </div>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={onSync75Universe}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {busyAction === 'sync-universe' ? 'Syncing 75 ETFs...' : 'Load 75-ETF Universe'}
          </button>
        </div>
      )}

      {tradeDateInfo.isMarketClosed && (
        <div
          className={`rounded-lg px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border ${
            isEffectiveRunOutdated
              ? 'bg-amber-50 border-amber-200'
              : 'bg-slate-100 border-slate-200'
          }`}
        >
          <div className="flex items-start gap-2.5 text-xs text-slate-800">
            <CalendarClock
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                isEffectiveRunOutdated ? 'text-amber-700' : 'text-slate-600'
              }`}
            />
            <div>
              <span className="font-semibold text-slate-900">
                NSE Market Closed ({tradeDateInfo.closureReason} · {tradeDateInfo.requestedDayLabel})
              </span>
              <span className="text-slate-600">
                {' '}— Using last working day{' '}
              </span>
              <span className="font-mono font-semibold text-slate-900">
                {tradeDateInfo.effectiveDayLabel} ({tradeDateInfo.effectiveTradeDate})
              </span>
              {isEffectiveRunOutdated ? (
                <span className="text-amber-900 font-medium">
                  {' '}· Saved run was generated on older model/controls — refresh to score with live v1.4 rules.
                </span>
              ) : hasSavedEffectiveRun ? (
                <span className="text-slate-600"> · Current v1.4 results loaded below.</span>
              ) : null}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {hasSavedEffectiveRun ? (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={onForceRerunRanking}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'rank' ? 'animate-spin' : ''}`} />
                Re-run {tradeDateInfo.effectiveTradeDate}
              </button>
            ) : (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={onForceRerunRanking}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'rank' ? 'animate-spin' : ''}`} />
                {busyAction === 'rank' && rankingProgress
                  ? `Ranking ${rankingProgress.completedCount}/${rankingProgress.totalCount}...`
                  : busyAction === 'rank'
                  ? 'Refreshing...'
                  : isEffectiveRunOutdated
                  ? `Refresh ${tradeDateInfo.effectiveTradeDate} (v1.4)`
                  : `Run for ${tradeDateInfo.effectiveTradeDate}`}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Live Batch Ranking Progress Counter (X / 75) */}
      {rankingProgress && (
        <LiveRankingProgressCard progress={rankingProgress} onCancel={onCancelRanking} />
      )}

      {/* Primary 4-Column Institutional Metric Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Fund NAV</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatINR(metrics.fundNav)}
          </div>
          <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
            {formatINR(metrics.navPerUnit, 4)} / unit · {formatUnits(metrics.totalActiveUnits)} units
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">
            Open ETF Exposure ({metrics.openTranchesCount} lots)
          </div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatINR(metrics.openMarketVal)}
          </div>
          <div className="mt-2 text-xs font-mono tabular-nums flex items-center gap-1.5">
            <span className="text-slate-500">Unrealized:</span>
            <span
              className={
                metrics.unrealizedPnl >= 0 ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'
              }
            >
              {formatINR(metrics.unrealizedPnl)} ({formatPct(metrics.unrealizedPnlPct, 2, true)})
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">
            Liquid Balance ({fund.liquidSymbol})
          </div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatINR(metrics.liquidAndCash)}
          </div>
          <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
            Tax Reserve {formatINR(fund.accruedTaxReserve)} · Unrec. AI {formatINR(fund.unrecoveredAiCost)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">
            Realized Net Profit (Post-Tax)
          </div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-emerald-700">
            {formatINR(fund.realizedNetProfit)}
          </div>
          <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
            D_base {formatINR(fund.dBase)} · Cap_3x {formatINR(metrics.cap3x)}
          </div>
        </div>
      </div>

      {/* Exit-Ready Alert Banner (when any open lot hits >= +6.0% target) */}
      {exitReadyCount > 0 && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="text-sm font-semibold text-emerald-950">
              {exitReadyCount} open {exitReadyCount === 1 ? 'tranche has' : 'tranches have'} reached the +{fund.targetProfitPct.toFixed(1)}% base target
            </div>
            <div className="mt-0.5 text-xs text-emerald-800">
              {metrics.exitReadyPositions
                .map((p) => `${p.symbol} #${p.trancheNumber} (target ${formatINR(p.target6pctPx)})`)
                .join(' · ')}
              {activeV12.profitStretchMode !== 'FIXED_TARGET'
                ? ` · Active Exit Mode: ${PROFIT_STRETCH_LABELS[activeV12.profitStretchMode]} — review DD3X-PARKING Stretch vs. Book guidance before sweeping.`
                : ''}
            </div>
          </div>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={onSweepExits}
            className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {busyAction === 'sweep' ? 'Settling Exits...' : `Sweep ${exitReadyCount} Target Exit${exitReadyCount > 1 ? 's' : ''}`}
          </button>
        </div>
      )}

      {/* Main Split: Today's DD3X-PARKING Action + 60/30/10 Waterfall & Daily Triggers */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Focal Anchor: DD3X-PARKING Daily Capital Decision */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Daily Allocation Signal (DD3X-PARKING)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Priority order: Dip-Add (&le; -{fund.dipTriggerPct.toFixed(1)}%) · Top-5 New · Top-5 Revisit · Park in {fund.liquidSymbol}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('allocation')}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                Inspect Tree <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {!latestRun ? (
              <div className="py-10 text-center">
                <p className="text-sm font-medium text-slate-900">
                  No ContextSix-ETF ranking recorded yet
                </p>
                <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
                  Run the daily Gemini full-universe ranking across all {activeEtfCount} NSE ETFs to generate today&apos;s deterministic DD3X-PARKING order.
                </p>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={onRunRanking}
                  className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors"
                >
                  <Sparkles className="w-4 h-4" />
                  {busyAction === 'rank' ? `Ranking ${activeEtfCount} NSE ETFs...` : `Run ContextSix-ETF Ranking (${activeEtfCount} ETFs)`}
                </button>
              </div>
            ) : decision ? (
              <div className="pt-5 space-y-5">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-500">
                      Rule: <span className="font-mono font-medium text-slate-800">{decision.rule}</span> · Run Date{' '}
                      <span className="font-mono">{latestRun.runDate}</span>
                    </div>
                    <div className="mt-1 text-2xl font-semibold text-slate-900 font-mono">
                      {decision.action === 'BUY_ETF' ? `BUY ${decision.symbol}` : `PARK IN ${decision.symbol}`}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-xs text-slate-500">Order Deployment</div>
                    <div className="text-lg font-semibold text-slate-900">
                      {formatINR(decision.invested_amt)}
                    </div>
                  </div>
                </div>

                <p className="text-sm text-slate-700 leading-relaxed">
                  {decision.reason}
                </p>

                {decision.action === 'BUY_ETF' && decision.entry_px && decision.units && decision.target_6pct_px && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-100">
                    <div>
                      <div className="text-xs text-slate-500">Entry Price</div>
                      <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-slate-900">
                        {formatINR(decision.entry_px)}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Whole Units</div>
                      <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-slate-900">
                        {decision.units}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">+{fund.targetProfitPct.toFixed(1)}% Target</div>
                      <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-emerald-700">
                        {formatINR(decision.target_6pct_px)}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Stop-Loss</div>
                      <div className="mt-0.5 text-sm font-medium text-slate-700">
                        None (Specific Lot)
                      </div>
                    </div>
                  </div>
                )}

                <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-500">
                    Top-5 Eligible: <span className="font-mono text-slate-700">{(decision.top5_symbols ?? []).join(' · ') || 'None'}</span>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={onExecuteDecision}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {busyAction === 'execute'
                      ? 'Recording...'
                      : decision.action === 'BUY_ETF'
                      ? `Record Buy (${decision.symbol})`
                      : `Log Park (${decision.symbol})`}
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          {latestRun && (
            <div className="mt-5 pt-4 border-t border-slate-100 space-y-2">
              <div className="text-xs text-slate-600">
                <span className="font-medium text-slate-800">Macro Regime:</span>{' '}
                {latestRun.macroRegimeHeadline}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="inline-flex items-center gap-1.5 font-mono text-slate-600">
                  <ShieldCheck
                    className={`w-3.5 h-3.5 shrink-0 ${
                      latestRun.auditReport?.searchGrounded && latestRun.groundingSources.length > 0
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                    }`}
                  />
                  <span>
                    Audit: {latestRun.auditReport?.aiScoredCount ?? latestRun.rankedEtfs.length}/
                    {latestRun.auditReport?.submittedCount ?? latestRun.rankedEtfs.length} AI-Scored ·{' '}
                    {latestRun.groundingSources.length} News Sources
                    {latestRun.auditReport?.searchQueries.length
                      ? ` · ${latestRun.auditReport.searchQueries.length} Search Queries`
                      : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('selection')}
                  className="text-xs font-medium text-slate-700 hover:text-slate-950 inline-flex items-center gap-1 whitespace-nowrap"
                >
                  Inspect Full Audit <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: 60/30/10 Treasury Pools & 4-Trigger Operational Workflow */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <h2 className="text-base font-semibold text-slate-900">
                60 / 30 / 10 Treasury Pools
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('ledger')}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                Full Ledger <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <div>
                  <div className="text-sm font-medium text-slate-900">
                    Reinvestment Pool ({Math.round(fund.splitReinvestPct * 100)}%)
                  </div>
                  <div className="text-xs text-slate-500">Compounds D_base &amp; Cap_3x</div>
                </div>
                <div className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                  {formatINR(fund.reinvestPool)}
                </div>
              </div>

              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <div>
                  <div className="text-sm font-medium text-slate-900">
                    Partner Dividend Pool ({Math.round(fund.splitDividendPct * 100)}%)
                  </div>
                  <div className="text-xs text-slate-500">Strictly from realized net profit</div>
                </div>
                <div className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                  {formatINR(fund.dividendPool)}
                </div>
              </div>

              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <div>
                  <div className="text-sm font-medium text-slate-900">
                    AI &amp; Emergency Reserve ({Math.round(fund.splitAiReservePct * 100)}%)
                  </div>
                  <div className="text-xs text-slate-500">
                    Monthly AI cost {formatINR(fund.monthlyAiCost)} · Unrecovered {formatINR(fund.unrecoveredAiCost)}
                  </div>
                </div>
                <div className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                  {formatINR(fund.aiReservePool)}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={onRunRanking}
              className="flex-1 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
            >
              {busyAction === 'rank' && rankingProgress
                ? `${rankingProgress.completedCount}/${rankingProgress.totalCount} Done`
                : busyAction === 'rank'
                ? 'Ranking...'
                : '1. Rank Universe'}
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={onDeductAiCost}
              className="flex-1 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
            >
              {busyAction === 'ai-cost' ? 'Recording...' : `Deduct AI (${formatINR(fund.monthlyAiCost, 0)})`}
            </button>
          </div>
        </div>
      </div>

      {/* Recent Persistent Ledger Activity */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Recent Treasury Ledger Entries</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Append-only accounting trail persisted in Firestore
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('ledger')}
            className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
          >
            View All Entries
          </button>
        </div>

        {recentLedger.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-500">
            No ledger entries recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Event</th>
                  <th className="py-2.5 px-4">Symbol</th>
                  <th className="py-2.5 px-4 text-right">Liquid Delta</th>
                  <th className="py-2.5 px-4">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {recentLedger.slice(0, 6).map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {entry.entryDate}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs font-medium text-slate-800 whitespace-nowrap">
                      {entry.eventType}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {entry.symbol}
                    </td>
                    <td
                      className={`py-2.5 px-4 font-mono text-xs tabular-nums text-right whitespace-nowrap font-medium ${
                        entry.liquidEtfDelta > 0
                          ? 'text-emerald-700'
                          : entry.liquidEtfDelta < 0
                          ? 'text-red-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {entry.liquidEtfDelta > 0 ? '+' : ''}
                      {formatINR(entry.liquidEtfDelta)}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 max-w-md truncate">
                      {entry.notes}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Closed Trades Proof Footer Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 pt-1">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
          <span>
            {metrics.closedTranchesCount} closed specific-lot tranches · No stop-loss · Realized profit strictly isolated from unrealized holdings
          </span>
        </div>
        <div className="font-mono tabular-nums">
          STT {(fund.deliverySttRate * 100).toFixed(2)}% · Fees {(fund.otherFrictionRate * 100).toFixed(2)}% · STCG {(fund.stcgTaxRate * 100).toFixed(0)}%
        </div>
      </div>
    </div>
  );
};
