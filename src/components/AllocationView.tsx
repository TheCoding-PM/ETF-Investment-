import React, { useMemo, useState } from 'react';
import { Play, Plus, RefreshCw } from 'lucide-react';
import { evaluateLiveLotStretchGuidance, formatINR, formatPct, r2 } from '../lib/math.ts';
import { formatThemeClusterLabel, getEtfThemeCluster } from '../lib/universe.ts';
import {
  DEFAULT_CONTEXTSIX_V12_CONTROLS,
  PROFIT_STRETCH_LABELS,
  type AllocationDecision,
  type ContextSixV12Controls,
  type EtfInstrument,
  type EtfSignalRun,
  type FundMetrics,
  type FundWorkspace,
  type TranchePosition,
} from '../types/capitalgrid.ts';

interface Props {
  fund: FundWorkspace;
  metrics: FundMetrics;
  instruments: EtfInstrument[];
  latestRun: EtfSignalRun | null;
  decision: AllocationDecision | null;
  positions: TranchePosition[];
  busyAction: string | null;
  v12Controls?: ContextSixV12Controls;
  onVerifyViaApi: () => Promise<void>;
  onExecuteDecision: () => void;
  onManualBuy: (symbol: string, entryPx: number, units: number, rule: 'P1_DIP_3PCT' | 'P2_TOP5_NEW' | 'P3_TOP5_REVISIT' | 'MANUAL_BUY') => Promise<void>;
  onCloseLot: (position: TranchePosition, exitPx: number) => Promise<void>;
  onSweepExits: () => void;
}

export const AllocationView: React.FC<Props> = ({
  fund,
  metrics,
  instruments,
  latestRun,
  decision,
  positions,
  busyAction,
  v12Controls,
  onVerifyViaApi,
  onExecuteDecision,
  onManualBuy,
  onCloseLot,
  onSweepExits,
}) => {
  const activeV12 = v12Controls ?? DEFAULT_CONTEXTSIX_V12_CONTROLS;
  const [lotFilter, setLotFilter] = useState<'OPEN' | 'CLOSED_6PCT' | 'ALL'>('OPEN');
  const [showManualBuy, setShowManualBuy] = useState(false);
  const [manualSymbol, setManualSymbol] = useState<string>(instruments[0]?.symbol ?? 'NIFTYBEES');
  const [manualPx, setManualPx] = useState<string>('');
  const [manualUnits, setManualUnits] = useState<string>('');
  const [closingLotId, setClosingLotId] = useState<string | null>(null);
  const [customExitPx, setCustomExitPx] = useState<string>('');

  const instBySym = useMemo(
    () => new Map(instruments.map((i) => [i.symbol, i])),
    [instruments]
  );

  const rankBySym = useMemo(() => {
    const map = new Map<string, EtfSignalRun['rankedEtfs'][number]>();
    if (latestRun) {
      for (const r of latestRun.rankedEtfs) map.set(r.symbol, r);
    }
    return map;
  }, [latestRun]);

  const priceMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const i of instruments) map[i.symbol] = i.closePx;
    return map;
  }, [instruments]);

  const openPositions = useMemo(
    () => positions.filter((p) => p.status === 'OPEN'),
    [positions]
  );

  // Per-ETF Cap_3x exposure aggregation
  const exposureBySymbol = useMemo(() => {
    const sortedAsc = [...openPositions].sort(
      (a, b) => (a.createdAtMs ?? 0) - (b.createdAtMs ?? 0) || a.entryDate.localeCompare(b.entryDate)
    );
    const map = new Map<
      string,
      { symbol: string; tranches: number; openCost: number; lastBuyPx: number; livePx: number; dipPct: number }
    >();
    for (const lot of sortedAsc) {
      const livePx = priceMap[lot.symbol] ?? lot.entryPx;
      const existing = map.get(lot.symbol);
      if (!existing) {
        map.set(lot.symbol, {
          symbol: lot.symbol,
          tranches: 1,
          openCost: lot.investedAmt,
          lastBuyPx: lot.entryPx,
          livePx,
          dipPct: r2(((livePx - lot.entryPx) / lot.entryPx) * 100),
        });
      } else {
        existing.tranches += 1;
        existing.openCost = r2(existing.openCost + lot.investedAmt);
        existing.lastBuyPx = lot.entryPx;
        existing.dipPct = r2(((livePx - lot.entryPx) / lot.entryPx) * 100);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.dipPct - b.dipPct);
  }, [openPositions, priceMap]);

  const filteredLots = useMemo(() => {
    if (lotFilter === 'ALL') return positions;
    return positions.filter((p) => p.status === lotFilter);
  }, [positions, lotFilter]);

  const handleOpenManualBuy = () => {
    const sym = instruments[0]?.symbol ?? 'NIFTYBEES';
    const px = priceMap[sym] ?? 100;
    setManualSymbol(sym);
    setManualPx(String(px));
    setManualUnits(String(Math.max(1, Math.floor(fund.dBase / px))));
    setShowManualBuy((v) => !v);
  };

  const handleManualSymbolChange = (sym: string) => {
    setManualSymbol(sym);
    const px = priceMap[sym] ?? 100;
    setManualPx(String(px));
    setManualUnits(String(Math.max(1, Math.floor(fund.dBase / px))));
  };

  const submitManualBuy = async (e: React.FormEvent) => {
    e.preventDefault();
    const px = Number(manualPx);
    const units = Math.floor(Number(manualUnits));
    if (!manualSymbol || !Number.isFinite(px) || px <= 0 || !Number.isFinite(units) || units < 1) {
      return;
    }
    await onManualBuy(manualSymbol, px, units, 'MANUAL_BUY');
    setShowManualBuy(false);
  };

  return (
    <div className="space-y-6">
      {/* Decision Engine Header & Active Recommendation */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              DD3X-PARKING Allocation Engine
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              D_base {formatINR(fund.dBase)} · Cap_3x {formatINR(metrics.cap3x)} ({fund.capMultiplier.toFixed(1)}x) · Dip -{fund.dipTriggerPct.toFixed(1)}% · Buy &ge;{activeV12.minEntryScore} · Dip &ge;{activeV12.minDipScore} · {activeV12.maxEtfsPerTheme > 0 ? `Theme Cap ≤${activeV12.maxEtfsPerTheme}/Theme` : 'Theme Cap Off'} · Exit: {PROFIT_STRETCH_LABELS[activeV12.profitStretchMode]}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null || !latestRun}
              onClick={() => void onVerifyViaApi()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'decide' ? 'animate-spin' : ''}`} />
              Verify via API
            </button>
            <button
              type="button"
              onClick={handleOpenManualBuy}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Record Custom Buy
            </button>
            {decision && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={onExecuteDecision}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                {busyAction === 'execute'
                  ? 'Recording...'
                  : decision.action === 'BUY_ETF'
                  ? `Execute ${decision.symbol} (${formatINR(decision.invested_amt)})`
                  : `Park in ${decision.symbol}`}
              </button>
            )}
          </div>
        </div>

        {/* 4-Step Priority Decision Tree Visual */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            {
              code: 'P1_DIP_3PCT',
              title: '01. Dip-Add from Last Buy',
              desc: `Held ETF drops <= -${fund.dipTriggerPct.toFixed(1)}%, non-vetoed, score >= ${activeV12.minDipScore} & within Cap_3x`,
            },
            {
              code: 'P2_TOP5_NEW',
              title: '02. Non-Repeating Top-5',
              desc: `First unheld non-vetoed ETF clearing >= ${activeV12.minEntryScore}${
                activeV12.maxEtfsPerTheme > 0
                  ? ` with Theme Cap <= ${activeV12.maxEtfsPerTheme}/theme`
                  : ''
              } (dip-adds into held ETFs remain open)`,
            },
            {
              code: 'P3_TOP5_REVISIT',
              title: '03. Top-5 Revisit',
              desc: activeV12.allowParkedMultiDip
                ? `Skipped in Smart Park mode to avoid peak chasing; saves cash for multi-dips`
                : `All Top-5 held, score >= ${activeV12.minEntryScore} & open + D_base <= Cap_3x`,
            },
            {
              code: fund.liquidSymbol === 'LIQUIDCASE' ? 'PARK_LIQUIDCASE' : 'PARK_LIQUIDBEES',
              title: `04. Smart Park in ${fund.liquidSymbol}`,
              desc: activeV12.allowParkedMultiDip
                ? `Parks cash when no ETF clears >= ${activeV12.minEntryScore} or Top-5 held; deploys on multi-dips`
                : `Parks cash when no ETF clears >= ${activeV12.minEntryScore} or Cap_3x hit`,
            },
          ].map((step) => {
            const active = decision?.rule === step.code;
            return (
              <div
                key={step.code}
                className={`p-4 rounded-md border ${
                  active
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-slate-50/50 text-slate-700'
                }`}
              >
                <div className={`text-xs font-semibold ${active ? 'text-white' : 'text-slate-900'}`}>
                  {step.title}
                </div>
                <div className={`mt-1 text-xs leading-relaxed ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                  {step.desc}
                </div>
                <div className={`mt-2.5 text-[11px] font-mono ${active ? 'text-emerald-300' : 'text-slate-400'}`}>
                  {active ? 'ACTIVE TRIGGER' : 'STANDBY'}
                </div>
              </div>
            );
          })}
        </div>

        {decision && (
          <div className="pt-3 border-t border-slate-100 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-slate-700">
                <span className="font-semibold text-slate-900">Recommended Order:</span>{' '}
                {decision.reason}
              </div>
              {decision.action === 'BUY_ETF' && decision.entry_px && decision.units && decision.target_6pct_px && (
                <div className="font-mono tabular-nums text-slate-700">
                  {decision.units}u × {formatINR(decision.entry_px)} = {formatINR(decision.invested_amt)} · Target {formatINR(decision.target_6pct_px)}
                </div>
              )}
            </div>

            {decision.theme_cap_blocked && decision.theme_cap_blocked.length > 0 && (
              <div className="border border-amber-200 rounded-md px-3.5 py-2.5 bg-amber-50/70 text-xs text-amber-950">
                <span className="font-semibold">
                  Theme Cluster Cap (Max {activeV12.maxEtfsPerTheme}/Theme) active:
                </span>{' '}
                Skipped{' '}
                {decision.theme_cap_blocked
                  .map(
                    (b) =>
                      `${b.symbol} (${formatThemeClusterLabel(b.theme)} already held via ${b.held_symbols.join(', ')})`
                  )
                  .join('; ')}
                . Dip-adds into held ETFs up to Cap_3x remain unrestricted.
              </div>
            )}

            {decision.extra_dip_orders && decision.extra_dip_orders.length > 0 && (
              <div className="border border-slate-200 rounded-md p-3.5 bg-slate-50/60 space-y-2">
                <div className="text-xs font-semibold text-slate-900">
                  Parked-Reserve Multi-Dip Opportunities ({decision.extra_dip_orders.length})
                </div>
                <div className="divide-y divide-slate-200">
                  {decision.extra_dip_orders.map((extra) => (
                    <div
                      key={extra.symbol}
                      className="py-2 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="font-mono text-xs text-slate-800">
                        <span className="font-semibold text-slate-900">{extra.symbol}</span> ·{' '}
                        <span className="text-red-700">{formatPct(extra.chg_pct, 2, true)}</span> · Score{' '}
                        {extra.context_score.toFixed(1)} ·{' '}
                        {extra.units}u × {formatINR(extra.entry_px)} = {formatINR(extra.invested_amt)} · Tgt{' '}
                        {formatINR(extra.target_6pct_px)}
                      </div>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          void onManualBuy(extra.symbol, extra.entry_px, extra.units, 'P1_DIP_3PCT')
                        }
                        className="px-3 py-1 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50 whitespace-nowrap"
                      >
                        Execute Parked Dip Buy
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Inline Manual Buy Recording Form */}
        {showManualBuy && (
          <form
            onSubmit={(e) => void submitManualBuy(e)}
            className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
          >
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">ETF Symbol</label>
              <select
                value={manualSymbol}
                onChange={(e) => handleManualSymbolChange(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md bg-white"
              >
                {instruments.map((i) => (
                  <option key={i.symbol} value={i.symbol}>
                    {i.symbol} ({formatINR(i.closePx)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Fill Price (₹)</label>
              <input
                type="number"
                step="0.01"
                value={manualPx}
                onChange={(e) => setManualPx(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Whole Units</label>
              <input
                type="number"
                min="1"
                step="1"
                value={manualUnits}
                onChange={(e) => setManualUnits(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
                required
              />
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-600 pb-2">
              Cost: {formatINR(r2((Number(manualPx) || 0) * (Math.floor(Number(manualUnits)) || 0)))}
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busyAction !== null}
                className="flex-1 px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50"
              >
                Record Buy
              </button>
              <button
                type="button"
                onClick={() => setShowManualBuy(false)}
                className="px-3 py-2 text-xs font-medium text-slate-600 bg-slate-100 rounded-md hover:bg-slate-200"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Per-ETF Cap_3x Exposure & Dip Monitor */}
      {exposureBySymbol.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Held Exposure vs. Hard Cap_3x ({formatINR(metrics.cap3x)})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Dip threshold measured strictly from most recent purchase price (last_buy_px)
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Symbol / Theme</th>
                  <th className="py-2.5 px-4 text-right">Open Tranches</th>
                  <th className="py-2.5 px-4 text-right">Open Cost</th>
                  <th className="py-2.5 px-4">Cap_3x Utilization</th>
                  <th className="py-2.5 px-4 text-right">Last Buy Px</th>
                  <th className="py-2.5 px-4 text-right">Live Px</th>
                  <th className="py-2.5 px-4 text-right">Delta vs Last Buy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {exposureBySymbol.map((row) => {
                  const pctUsed = Math.min(100, (row.openCost / metrics.cap3x) * 100);
                  const capped = r2(row.openCost + fund.dBase) > metrics.cap3x;
                  const dipHit = row.dipPct <= -fund.dipTriggerPct && !capped;
                  const inst = instBySym.get(row.symbol);
                  const themeLabel = formatThemeClusterLabel(
                    getEtfThemeCluster(row.symbol, inst?.underlyingIndex, inst?.category)
                  );

                  return (
                    <tr key={row.symbol} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-mono font-semibold text-slate-900">{row.symbol}</div>
                        <div className="text-[11px] text-slate-500">{themeLabel}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {row.tranches}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                        {formatINR(row.openCost)}
                      </td>
                      <td className="py-3 px-4 w-48">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full ${capped ? 'bg-amber-600' : 'bg-slate-900'}`}
                              style={{ width: `${pctUsed}%` }}
                            />
                          </div>
                          <span className="font-mono text-[11px] tabular-nums text-slate-500 w-10 text-right">
                            {Math.round(pctUsed)}%
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        {formatINR(row.lastBuyPx)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                        {formatINR(row.livePx)}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${
                          dipHit
                            ? 'text-red-700'
                            : row.dipPct >= 0
                            ? 'text-emerald-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {formatPct(row.dipPct, 2, true)}
                        {dipHit ? ' · DIP TRIGGER' : capped ? ' · CAPPED' : ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Specific-Lot Tranche Book */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Specific-Lot Tranche Book (+{fund.targetProfitPct.toFixed(1)}% Base Target · {PROFIT_STRETCH_LABELS[activeV12.profitStretchMode]})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Each lot settles independently with no FIFO blending; elite lots (&ge;68 score, &gt;200D, no veto) show live Profit-Stretch hold vs. book guidance
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['OPEN', 'CLOSED_6PCT', 'ALL'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setLotFilter(tab)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    lotFilter === tab
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab === 'OPEN'
                    ? `Open (${metrics.openTranchesCount})`
                    : tab === 'CLOSED_6PCT'
                    ? `Closed (${metrics.closedTranchesCount})`
                    : `All (${positions.length})`}
                </button>
              ))}
            </div>

            {metrics.exitReadyPositions.length > 0 && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={onSweepExits}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md disabled:opacity-50 whitespace-nowrap"
              >
                Sweep {metrics.exitReadyPositions.length} Target Exit{metrics.exitReadyPositions.length > 1 ? 's' : ''}
              </button>
            )}
          </div>
        </div>

        {filteredLots.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            No {lotFilter === 'OPEN' ? 'open' : lotFilter === 'CLOSED_6PCT' ? 'closed' : ''} tranches recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Date / Rule</th>
                  <th className="py-2.5 px-4">Lot</th>
                  <th className="py-2.5 px-4 text-right">Units</th>
                  <th className="py-2.5 px-4 text-right">Entry Px</th>
                  <th className="py-2.5 px-4 text-right">Invested</th>
                  <th className="py-2.5 px-4 text-right">+6% Target</th>
                  <th className="py-2.5 px-4 text-right">Live / Exit Px</th>
                  <th className="py-2.5 px-4 text-right">P&amp;L</th>
                  <th className="py-2.5 px-4 text-right">Settlement</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredLots.map((lot) => {
                  const livePx = priceMap[lot.symbol] ?? lot.entryPx;
                  const isClosed = lot.status === 'CLOSED_6PCT';
                  const currentPnl = isClosed
                    ? lot.netPnlPostTax ?? 0
                    : r2((livePx - lot.entryPx) * lot.units);
                  const currentPct = isClosed
                    ? lot.investedAmt > 0
                      ? r2(((lot.grossPnl ?? 0) / lot.investedAmt) * 100)
                      : 0
                    : r2(((livePx - lot.entryPx) / lot.entryPx) * 100);
                  const hitTarget = !isClosed && livePx >= lot.target6pctPx;
                  const isClosing = closingLotId === lot.id;
                  const inst = instBySym.get(lot.symbol);
                  const rankedItem = rankBySym.get(lot.symbol);
                  const stretchGuidance = !isClosed
                    ? evaluateLiveLotStretchGuidance({
                        entryPx: lot.entryPx,
                        livePx,
                        targetPx: lot.target6pctPx,
                        targetProfitPct: fund.targetProfitPct,
                        mode: activeV12.profitStretchMode,
                        instrument: inst,
                        ranked: rankedItem,
                      })
                    : null;
                  const recommendBookNow =
                    stretchGuidance?.verdict === 'EXIT_6PCT_NOW' ||
                    stretchGuidance?.verdict === 'EXIT_STRETCH_CAP';
                  const recommendHoldStretch = stretchGuidance?.verdict === 'HOLD_STRETCH';

                  return (
                    <tr key={lot.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono text-slate-800">{lot.entryDate}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {lot.allocationRule}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900">
                          {lot.symbol} #{lot.trancheNumber}
                        </div>
                        <div
                          className={`text-[11px] ${
                            recommendHoldStretch
                              ? 'text-indigo-700 font-medium'
                              : recommendBookNow
                              ? 'text-emerald-700 font-medium'
                              : 'text-slate-500'
                          }`}
                          title={stretchGuidance?.detail}
                        >
                          {isClosed
                            ? `Closed ${lot.exitDate ?? ''}`
                            : recommendHoldStretch
                            ? `${stretchGuidance?.label} · Floor ${formatINR(stretchGuidance?.floorPx ?? lot.target6pctPx)}`
                            : recommendBookNow
                            ? stretchGuidance?.label
                            : 'Open'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {lot.units}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {formatINR(lot.entryPx)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {formatINR(lot.investedAmt)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 font-medium">
                        {formatINR(lot.target6pctPx)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                        {isClosed ? formatINR(lot.exitPx ?? 0) : formatINR(livePx)}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${
                          currentPnl >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        <div>{formatINR(currentPnl)}</div>
                        <div className="text-[11px] text-slate-500">
                          {isClosed ? 'Net post-tax' : formatPct(currentPct, 2, true)}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {isClosed ? (
                          <span className="text-[11px] font-mono text-slate-500">
                            Tax {formatINR(lot.estStcgTax ?? 0)}
                          </span>
                        ) : isClosing ? (
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              type="number"
                              step="0.01"
                              value={customExitPx}
                              onChange={(e) => setCustomExitPx(e.target.value)}
                              className="w-20 px-2 py-1 text-right font-mono text-xs border border-slate-300 rounded"
                            />
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={async () => {
                                const px = Number(customExitPx);
                                if (Number.isFinite(px) && px > 0) {
                                  await onCloseLot(lot, px);
                                  setClosingLotId(null);
                                }
                              }}
                              className="px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 rounded hover:bg-emerald-800"
                            >
                              Settle
                            </button>
                            <button
                              type="button"
                              onClick={() => setClosingLotId(null)}
                              className="px-2 py-1 text-xs text-slate-600 bg-slate-100 rounded"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            title={stretchGuidance?.detail}
                            onClick={() => {
                              setClosingLotId(lot.id);
                              setCustomExitPx(String(Math.max(livePx, lot.target6pctPx)));
                            }}
                            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                              recommendBookNow
                                ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                                : recommendHoldStretch
                                ? 'bg-indigo-50 text-indigo-800 border border-indigo-200 hover:bg-indigo-100'
                                : hitTarget
                                ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            {recommendHoldStretch
                              ? 'Book Manually'
                              : stretchGuidance?.verdict === 'EXIT_STRETCH_CAP'
                              ? 'Settle Cap Exit'
                              : hitTarget
                              ? 'Settle +6% Exit'
                              : 'Close Lot'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
