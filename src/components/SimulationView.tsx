import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownUp,
  Check,
  Download,
  FileText,
  Info,
  Loader2,
  Play,
  Search,
} from 'lucide-react';
import { formatINR, formatPct } from '../lib/math.ts';
import {
  computeMonthlyBreakdown,
  exportSimulationReportPdf,
} from '../lib/simulationPdfExporter.ts';
import { formatThemeClusterLabel } from '../lib/universe.ts';
import {
  PROFIT_STRETCH_LABELS,
  type ContextSixV12Controls,
  type ProfitStretchMode,
} from '../types/capitalgrid.ts';
import type {
  EquityCurvePoint,
  SimulatedTrade,
  SimulationExitReason,
  SimulationMode,
  SimulationParams,
  SimulationReport,
} from '../types/simulation.ts';

interface Props {
  defaultEndDate: string;
  initialControls?: ContextSixV12Controls;
}

type StatusFilter = 'ALL' | 'CLOSED_TARGET' | 'OPEN_MTM';
type RuleFilter =
  | 'ALL'
  | 'P1_DIP_3PCT'
  | 'P1_PARKED_MULTI_DIP'
  | 'P2_TOP5_NEW'
  | 'P3_TOP5_REVISIT';
type SortKey = 'tradeNo' | 'calendarDays' | 'netReturnPct' | 'maxDrawdownPct' | 'symbol';

const RULE_LABELS: Record<SimulatedTrade['rule'], string> = {
  P1_DIP_3PCT: 'P1 Dip-Add',
  P1_PARKED_MULTI_DIP: 'P1 Parked Multi-Dip',
  P2_TOP5_NEW: 'P2 Top-5 New',
  P3_TOP5_REVISIT: 'P3 Revisit',
};

const EXIT_REASON_LABELS: Record<SimulationExitReason, string> = {
  TARGET_6PCT: 'Target +6%',
  STRETCH_SMA10: 'Stretch SMA-10',
  STRETCH_FLOOR: 'Stretch Floor',
  STRETCH_CAP: 'Stretch Cap',
  STRETCH_CONTEXT_BREAK: 'Context Break',
  OPEN_MTM: 'Open MTM',
};

export const SimulationView: React.FC<Props> = ({ defaultEndDate, initialControls }) => {
  const defaultJanJulEnd = defaultEndDate >= '2026-07-31' ? '2026-07-31' : defaultEndDate;
  const [startDate, setStartDate] = useState<string>('2026-01-01');
  const [endDate, setEndDate] = useState<string>(defaultJanJulEnd);
  const [entryCount, setEntryCount] = useState<string>('25');
  const [trancheSize, setTrancheSize] = useState<string>('4000');
  const [mode, setMode] = useState<SimulationMode>('RECYCLE_POOL');
  const [targetProfitPct, setTargetProfitPct] = useState<string>('6.0');
  const [dipTriggerPct, setDipTriggerPct] = useState<string>('5.0');
  const [capMultiplier, setCapMultiplier] = useState<string>('3');
  const [minEntryScore, setMinEntryScore] = useState<string>(
    String(initialControls?.minEntryScore ?? 60)
  );
  const [minDipScore, setMinDipScore] = useState<string>(
    String(initialControls?.minDipScore ?? 55)
  );
  const [minTurnoverCr, setMinTurnoverCr] = useState<string>(
    String(initialControls?.minTurnoverCr ?? 1.5)
  );
  const [maxRsi14, setMaxRsi14] = useState<string>(
    String(initialControls?.maxRsi14 ?? 70)
  );
  const [profitStretchMode, setProfitStretchMode] = useState<ProfitStretchMode>(
    initialControls?.profitStretchMode ?? 'ELITE_SMA10_UNCAPPED'
  );
  const [maxEtfsPerTheme, setMaxEtfsPerTheme] = useState<number>(
    initialControls?.maxEtfsPerTheme ?? 1
  );
  const [excludeOverseas, setExcludeOverseas] = useState<boolean>(
    initialControls?.excludeOverseas ?? true
  );
  const [useIntradayLimitFill, setUseIntradayLimitFill] = useState<boolean>(
    initialControls?.useIntradayLimitFill ?? true
  );
  const [allowParkedMultiDip, setAllowParkedMultiDip] = useState<boolean>(
    initialControls?.allowParkedMultiDip ?? true
  );
  const [includeFriction, setIncludeFriction] = useState<boolean>(true);
  const [includeStcgTax, setIncludeStcgTax] = useState<boolean>(false);
  const [includeLiquidYield, setIncludeLiquidYield] = useState<boolean>(true);

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<SimulationReport | null>(null);
  const [pdfExported, setPdfExported] = useState<boolean>(false);

  // Interactive Equity Curve hover state
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  // Trade Table Controls
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [ruleFilter, setRuleFilter] = useState<RuleFilter>('ALL');
  const [searchSymbol, setSearchSymbol] = useState<string>('');
  const [sortKey, setSortKey] = useState<SortKey>('tradeNo');
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const [showMethodology, setShowMethodology] = useState<boolean>(false);

  const buildParams = (overrides?: Partial<SimulationParams>): SimulationParams => ({
    startDate: overrides?.startDate ?? startDate,
    endDate: overrides?.endDate ?? endDate,
    entryCount: Math.max(
      1,
      Math.min(200, Math.round(overrides?.entryCount ?? (Number(entryCount) || 25)))
    ),
    trancheSize: Math.max(
      500,
      Math.min(500000, overrides?.trancheSize ?? (Number(trancheSize) || 4000))
    ),
    mode: overrides?.mode ?? mode,
    targetProfitPct: Math.max(
      1,
      Math.min(50, overrides?.targetProfitPct ?? (Number(targetProfitPct) || 6.0))
    ),
    dipTriggerPct: Math.max(
      0.5,
      Math.min(25, overrides?.dipTriggerPct ?? (Number(dipTriggerPct) || 5.0))
    ),
    capMultiplier: Math.max(
      1,
      Math.min(10, overrides?.capMultiplier ?? (Number(capMultiplier) || 3.0))
    ),
    minEntryScore: Math.max(
      0,
      Math.min(95, overrides?.minEntryScore ?? (Number(minEntryScore) || 60))
    ),
    minDipScore: Math.max(
      0,
      Math.min(95, overrides?.minDipScore ?? (Number(minDipScore) || 55))
    ),
    minTurnoverCr: Math.max(
      0,
      Math.min(50, overrides?.minTurnoverCr ?? (Number(minTurnoverCr) || 1.5))
    ),
    maxRsi14: Math.max(
      0,
      Math.min(95, Math.round(overrides?.maxRsi14 ?? (Number(maxRsi14) || 0)))
    ),
    profitStretchMode: overrides?.profitStretchMode ?? profitStretchMode,
    maxEtfsPerTheme: overrides?.maxEtfsPerTheme ?? maxEtfsPerTheme,
    excludeOverseas: overrides?.excludeOverseas ?? excludeOverseas,
    useIntradayLimitFill: overrides?.useIntradayLimitFill ?? useIntradayLimitFill,
    allowParkedMultiDip: overrides?.allowParkedMultiDip ?? allowParkedMultiDip,
    includeFriction: overrides?.includeFriction ?? includeFriction,
    includeStcgTax: overrides?.includeStcgTax ?? includeStcgTax,
    includeLiquidYield: overrides?.includeLiquidYield ?? includeLiquidYield,
  });

  const runSimulation = async (overrides?: Partial<SimulationParams>) => {
    setLoading(true);
    setError(null);
    setHoverIdx(null);
    try {
      const payload = buildParams(overrides);
      const resp = await fetch('/api/v1/simulation/run', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const rawText = await resp.text();
      let data: SimulationReport & { error?: string };
      try {
        data = JSON.parse(rawText) as SimulationReport & { error?: string };
      } catch {
        throw new Error(`Simulation API returned non-JSON response (HTTP ${resp.status}).`);
      }
      if (!resp.ok) {
        throw new Error(data.error || `Simulation failed (HTTP ${resp.status}).`);
      }
      setReport(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to run simulation.');
    } finally {
      setLoading(false);
    }
  };

  // Auto-run Jan-Jul 2026 default simulation (25 x Rs 4,000 = Rs 1L) on first mount
  useEffect(() => {
    void runSimulation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleModeSwitch = (nextMode: SimulationMode) => {
    setMode(nextMode);
    void runSimulation({ mode: nextMode });
  };

  const applyPreset = (preset: {
    startDate: string;
    endDate: string;
    entryCount?: number;
    trancheSize?: number;
    mode?: SimulationMode;
  }) => {
    setStartDate(preset.startDate);
    setEndDate(preset.endDate);
    if (preset.entryCount !== undefined) setEntryCount(String(preset.entryCount));
    if (preset.trancheSize !== undefined) setTrancheSize(String(preset.trancheSize));
    if (preset.mode !== undefined) setMode(preset.mode);
    void runSimulation(preset);
  };

  const handleDownloadPdf = () => {
    if (!report) return;
    exportSimulationReportPdf(report);
    setPdfExported(true);
    window.setTimeout(() => setPdfExported(false), 3500);
  };

  const monthlyRows = useMemo(
    () => (report ? computeMonthlyBreakdown(report) : []),
    [report]
  );

  const monthlyTotals = useMemo(() => {
    return monthlyRows.reduce(
      (acc, r) => ({
        buysCount: acc.buysCount + r.buysCount,
        capitalDeployed: acc.capitalDeployed + r.capitalDeployed,
        exitsCount: acc.exitsCount + r.exitsCount,
        realizedNetPnl: acc.realizedNetPnl + r.realizedNetPnl,
      }),
      { buysCount: 0, capitalDeployed: 0, exitsCount: 0, realizedNetPnl: 0 }
    );
  }, [monthlyRows]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(key === 'tradeNo' || key === 'symbol');
    }
  };

  const filteredTrades = useMemo(() => {
    if (!report) return [];
    const q = searchSymbol.trim().toLowerCase();
    return report.trades
      .filter((t) => {
        if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
        if (ruleFilter !== 'ALL' && t.rule !== ruleFilter) return false;
        if (
          q &&
          !t.symbol.toLowerCase().includes(q) &&
          !t.category.toLowerCase().includes(q) &&
          !t.name.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        let diff = 0;
        if (sortKey === 'tradeNo') diff = a.tradeNo - b.tradeNo;
        else if (sortKey === 'calendarDays') diff = a.calendarDays - b.calendarDays;
        else if (sortKey === 'netReturnPct') diff = a.netReturnPct - b.netReturnPct;
        else if (sortKey === 'maxDrawdownPct') diff = a.maxDrawdownPct - b.maxDrawdownPct;
        else diff = a.symbol.localeCompare(b.symbol);
        return sortAsc ? diff : -diff;
      });
  }, [report, statusFilter, ruleFilter, searchSymbol, sortKey, sortAsc]);

  const handleExportCsv = () => {
    if (!report) return;
    const headers = [
      'TradeNo',
      'Symbol',
      'ThemeCluster',
      'Category',
      'TrancheNo',
      'Rule',
      'EntryScore',
      'EntryDate',
      'EntryPx',
      'Units',
      'InvestedAmt',
      'TargetPx',
      'Status',
      'ExitReason',
      'WasStretched',
      'PeakGainPct',
      'ExitDate',
      'ExitOrMtmPx',
      'ExitOrMtmVal',
      'CalendarDays',
      'TradingDays',
      'MaxDipPct',
      'GrossPnl',
      'FrictionCost',
      'StcgTax',
      'NetPnl',
      'NetReturnPct',
    ];
    const lines = [
      headers.join(','),
      ...report.trades.map((t) =>
        [
          t.tradeNo,
          t.symbol,
          `"${formatThemeClusterLabel(t.themeCluster)}"`,
          `"${t.category}"`,
          t.trancheNumber,
          t.rule,
          t.entryScore,
          t.entryDate,
          t.entryPx,
          t.units,
          t.investedAmt,
          t.targetPx,
          t.status,
          t.exitReason,
          t.wasStretched ? 'YES' : 'NO',
          t.peakGainPct,
          t.exitDate ?? 'OPEN',
          t.exitPx,
          t.exitVal,
          t.calendarDays,
          t.tradingDays,
          t.maxDrawdownPct,
          t.grossPnl,
          t.frictionCost,
          t.stcgTax,
          t.netPnl,
          t.netReturnPct,
        ].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `capitalgrid-simulation-${report.params.startDate}-to-${report.summary.actualEndDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // SVG Equity Curve Geometry
  const chartGeom = useMemo(() => {
    const pts = report?.equityCurve ?? [];
    if (pts.length < 2) return null;

    const W = 960;
    const H = 260;
    const padL = 66;
    const padR = 16;
    const padT = 18;
    const padB = 28;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;

    let minV = Infinity;
    let maxV = -Infinity;
    for (const p of pts) {
      const vals = [p.portfolioValue, p.niftyBenchmarkValue, p.niftyDcaBenchmarkValue];
      for (const v of vals) {
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
    }
    const padSpan = Math.max((maxV - minV) * 0.08, 1500);
    const yMin = Math.floor((minV - padSpan) / 1000) * 1000;
    const yMax = Math.ceil((maxV + padSpan) / 1000) * 1000;
    const yRange = Math.max(1, yMax - yMin);

    const xOf = (idx: number) => padL + (idx / (pts.length - 1)) * innerW;
    const yOf = (val: number) => padT + innerH - ((val - yMin) / yRange) * innerH;

    const buildPath = (getter: (p: EquityCurvePoint) => number) =>
      pts
        .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(getter(p)).toFixed(1)}`)
        .join(' ');

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => ({
      val: yMin + f * yRange,
      y: padT + innerH - f * innerH,
    }));

    const xTickIndices = [
      0,
      Math.floor((pts.length - 1) * 0.25),
      Math.floor((pts.length - 1) * 0.5),
      Math.floor((pts.length - 1) * 0.75),
      pts.length - 1,
    ];

    return {
      W,
      H,
      padL,
      padR,
      padT,
      padB,
      innerW,
      innerH,
      yTicks,
      xTickIndices,
      xOf,
      yOf,
      strategyPath: buildPath((p) => p.portfolioValue),
      niftyDcaPath: buildPath((p) => p.niftyDcaBenchmarkValue),
      niftyLumpPath: buildPath((p) => p.niftyBenchmarkValue),
      baseY: yOf(report!.summary.initialCapital),
    };
  }, [report]);

  const inspectedPoint =
    report && hoverIdx !== null && report.equityCurve[hoverIdx]
      ? report.equityCurve[hoverIdx]
      : report?.equityCurve[report.equityCurve.length - 1] ?? null;

  const computedInitialCap = (Number(entryCount) || 25) * (Number(trancheSize) || 4000);

  return (
    <div className="space-y-6">
      {/* Simulation Control Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Historical Framework Simulation — ContextSix v1.4 (Zero-Look-Ahead Audit)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Real NSE OHLCV · Strict point-in-time (no future data) · {PROFIT_STRETCH_LABELS[profitStretchMode]} · {maxEtfsPerTheme > 0 ? `Max ${maxEtfsPerTheme} ETF/Theme` : 'Theme Cap Off'} · Max RSI-14 &le;{maxRsi14} · Buy &ge;{minEntryScore}
            </p>
          </div>

          {/* Mode Segmented Control */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start lg:self-auto">
            <button
              type="button"
              disabled={loading}
              onClick={() => handleModeSwitch('RECYCLE_POOL')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'RECYCLE_POOL'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Continuous ₹1L Recycling
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => handleModeSwitch('FIXED_ENTRIES')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'FIXED_ENTRIES'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Exact {entryCount || 25} Entries Only
            </button>
          </div>
        </div>

        {/* Quick Period Presets */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 text-xs">
          <span className="font-medium text-slate-500 mr-1">Quick Windows:</span>
          {[
            {
              label: 'Jan–Jul 2026 (₹4K × 25)',
              start: '2026-01-01',
              end: defaultJanJulEnd,
              entries: 25,
              tranche: 4000,
            },
            {
              label: 'Jan–Jul 2025 (₹4K × 25)',
              start: '2025-01-01',
              end: '2025-07-31',
              entries: 25,
              tranche: 4000,
            },
            {
              label: 'Full History (2025 → Latest)',
              start: '2025-01-01',
              end: defaultEndDate,
              entries: 25,
              tranche: 4000,
            },
          ].map((preset) => {
            const isActive =
              startDate === preset.start &&
              endDate === preset.end &&
              Number(entryCount) === preset.entries &&
              Number(trancheSize) === preset.tranche;
            return (
              <button
                key={preset.label}
                type="button"
                disabled={loading}
                onClick={() =>
                  applyPreset({
                    startDate: preset.start,
                    endDate: preset.end,
                    entryCount: preset.entries,
                    trancheSize: preset.tranche,
                    mode: 'RECYCLE_POOL',
                  })
                }
                className={`px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-slate-900 text-white border-slate-900 font-medium'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Parameters Form Grid */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSimulation();
          }}
          className="pt-4 border-t border-slate-100 space-y-4"
        >
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-11 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Start Date</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">End Date</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Entries</label>
              <input
                type="number"
                min="1"
                max="200"
                value={entryCount}
                onChange={(e) => setEntryCount(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Per Entry (₹)</label>
              <input
                type="number"
                min="500"
                step="500"
                value={trancheSize}
                onChange={(e) => setTrancheSize(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Target (%)</label>
              <input
                type="number"
                min="1"
                max="50"
                step="0.5"
                value={targetProfitPct}
                onChange={(e) => setTargetProfitPct(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Dip (%)</label>
              <input
                type="number"
                min="0.5"
                max="25"
                step="0.5"
                value={dipTriggerPct}
                onChange={(e) => setDipTriggerPct(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Cap (×)</label>
              <input
                type="number"
                min="1"
                max="10"
                step="1"
                value={capMultiplier}
                onChange={(e) => setCapMultiplier(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Buy Floor</label>
              <input
                type="number"
                min="0"
                max="95"
                step="1"
                value={minEntryScore}
                onChange={(e) => setMinEntryScore(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Dip Floor</label>
              <input
                type="number"
                min="0"
                max="95"
                step="1"
                value={minDipScore}
                onChange={(e) => setMinDipScore(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Liq (₹Cr)</label>
              <input
                type="number"
                min="0"
                max="50"
                step="0.5"
                value={minTurnoverCr}
                onChange={(e) => setMinTurnoverCr(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
              />
            </div>
            <div>
              <label
                className="block text-xs font-medium text-slate-600 mb-1"
                title="Overbought peak-chase brake (0 disables)"
              >
                Max RSI-14
              </label>
              <input
                type="number"
                min="0"
                max="95"
                step="1"
                value={maxRsi14}
                onChange={(e) => setMaxRsi14(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-700">
              <span className="font-mono text-slate-500">
                Seed: <strong className="text-slate-900">{formatINR(computedInitialCap, 0)}</strong>
              </span>
              <div className="inline-flex items-center gap-1.5">
                <label htmlFor="sim-stretch-mode" className="font-medium text-slate-600 whitespace-nowrap">
                  Exit Mode
                </label>
                <select
                  id="sim-stretch-mode"
                  value={profitStretchMode}
                  onChange={(e) => setProfitStretchMode(e.target.value as ProfitStretchMode)}
                  className="px-2 py-1 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
                >
                  {(Object.keys(PROFIT_STRETCH_LABELS) as ProfitStretchMode[]).map((modeKey) => (
                    <option key={modeKey} value={modeKey}>
                      {PROFIT_STRETCH_LABELS[modeKey]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="inline-flex items-center gap-1.5">
                <label htmlFor="sim-theme-cap" className="font-medium text-slate-600 whitespace-nowrap">
                  Theme Cap
                </label>
                <select
                  id="sim-theme-cap"
                  value={String(maxEtfsPerTheme)}
                  onChange={(e) =>
                    setMaxEtfsPerTheme(Math.max(0, Math.min(5, Math.round(Number(e.target.value) || 0))))
                  }
                  className="px-2 py-1 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
                >
                  <option value="1">Max 1 / Theme (Default)</option>
                  <option value="2">Max 2 / Theme</option>
                  <option value="0">Off (Unlimited)</option>
                </select>
              </div>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={excludeOverseas}
                  onChange={(e) => setExcludeOverseas(e.target.checked)}
                  className="rounded border-slate-300 text-slate-900"
                />
                <span>Exclude Overseas (RBI Cap)</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useIntradayLimitFill}
                  onChange={(e) => setUseIntradayLimitFill(e.target.checked)}
                  className="rounded border-slate-300 text-slate-900"
                />
                <span>Intraday Limit Fills</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowParkedMultiDip}
                  onChange={(e) => setAllowParkedMultiDip(e.target.checked)}
                  className="rounded border-slate-300 text-slate-900"
                />
                <span>Parked Multi-Dip Reserve</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeFriction}
                  onChange={(e) => setIncludeFriction(e.target.checked)}
                  className="rounded border-slate-300 text-slate-900"
                />
                <span>NSE Friction (0.15%)</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeStcgTax}
                  onChange={(e) => setIncludeStcgTax(e.target.checked)}
                  className="rounded border-slate-300 text-slate-900"
                />
                <span>20% STCG</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeLiquidYield}
                  onChange={(e) => setIncludeLiquidYield(e.target.checked)}
                  className="rounded border-slate-300 text-slate-900"
                />
                <span>LIQUIDBEES Yield (6.5%)</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowMethodology(!showMethodology)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
              >
                <Info className="w-3.5 h-3.5" />
                Methodology
              </button>
              {report && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleDownloadPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 rounded-md disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {pdfExported ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                  ) : (
                    <FileText className="w-3.5 h-3.5" />
                  )}
                  {pdfExported ? 'PDF Report Saved' : 'Download PDF Report'}
                </button>
              )}
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {loading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                {loading ? 'Simulating Real NSE History...' : 'Run Simulation'}
              </button>
            </div>
          </div>
        </form>

        {showMethodology && (
          <div className="pt-3 border-t border-slate-100 text-xs text-slate-600 space-y-1.5 leading-relaxed">
            <p>
              <strong className="text-slate-900">100% Real NSE Daily OHLCV &amp; Zero-Look-Ahead Guarantee:</strong> Every entry, exit, dip check, MFI(14) money-flow check, and 20-day ₹ turnover filter uses actual daily NSE/Yahoo Finance bars strictly sliced up to date <span className="font-mono">t</span> (<span className="font-mono">k &le; t</span>). Future prices are never visible to the scoring, ranking, or Profit-Stretch engine.
            </p>
            <p>
              <strong className="text-slate-900">ContextSix v1.4 4-Rule Point-in-Time Engine:</strong> Scores every ETF strictly on data available up to day <span className="font-mono">t</span> using <span className="font-mono">0.40 × Trend/Flow (Price &gt; SMA_200, SMA_50, MFI_14 &ge; 55) + 0.30 × Timing (RSI_14 &le; {maxRsi14} peak brake, RSI_2 &le; 20 red-day dip inside uptrend) + 0.30 × Relative Context (20d/63d RS, ATR_20)</span>. Blocks overheated chases above <span className="font-mono">RSI_14 &gt; {maxRsi14}</span>, blocks falling knives via <span className="font-mono">MACRO_HEADWIND_VETO</span> (below SMA_50 with weak MFI_14 &lt; 50 or deep 20d slide — instead of a rigid RSI &lt; 30 cut), and enforces the ₹{minTurnoverCr} Cr liquidity filter + RBI Overseas exclusion.
            </p>
            <p>
              <strong className="text-slate-900">Theme / Sector Cluster Cap &amp; Smart Parking:</strong> Caps distinct newly-entered ETFs per underlying theme/sector (default Max 1/Theme across 20 NSE clusters such as Gold, Silver, PSU Bank, IT, Metals, Pharma) while keeping dip-adds into already-held ETFs unrestricted up to Cap_3x. On sessions where no eligible ETF clears the <span className="font-mono">&ge;{minEntryScore}</span> buy floor, daily capital parks in LIQUIDBEES as dry powder for simultaneous multi-dip deployments.
            </p>
            <p>
              <strong className="text-slate-900">Context-Aware Elite Profit-Stretch:</strong> When a lot reaches +{targetProfitPct}%, the engine checks 6 zero-lookahead gates (<span className="font-mono">Close &gt; SMA_10 &gt; SMA_20 &gt; SMA_50 &gt; SMA_200</span>, <span className="font-mono">MFI_14 &ge; 60</span>, <span className="font-mono">RSI_14 &le; 76</span>, <span className="font-mono">ContextSix Score &ge; 68</span>, no macro/iNAV veto). Non-elite lots book immediately at +{targetProfitPct}%. Elite leaders arm Profit-Stretch with a ratcheting floor (<span className="font-mono">+5.5%</span> initial cushion, locking to <span className="font-mono">+6.0%</span> once peak close hits <span className="font-mono">+7.5%</span>) and ride EOD closes above <span className="font-mono">SMA_10</span> (or exit at optional +10%/+12% cap or context break <span className="font-mono">MFI &lt; 45 / RSI_14 &ge; 86</span>).
            </p>
          </div>
        )}
      </div>

      {error && (
        <div className="px-4 py-3 text-xs text-red-900 bg-red-50 border border-red-200 rounded-md">
          {error}
        </div>
      )}

      {loading && !report && (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center space-y-2">
          <Loader2 className="w-5 h-5 animate-spin text-slate-900 mx-auto" />
          <div className="text-sm font-medium text-slate-900">
            Loading real NSE daily historical prices across all 75 ETFs...
          </div>
          <div className="text-xs text-slate-500">
            Running day-by-day ContextSix &amp; DD3X-PARKING simulation from {startDate} to {endDate}
          </div>
        </div>
      )}

      {report && (
        <>
          {/* 4-Column Executive Model Performance Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">
                Ending Portfolio Value ({report.summary.actualEndDate})
              </div>
              <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
                {formatINR(report.summary.endingPortfolioValue)}
              </div>
              <div className="mt-2 text-xs font-mono tabular-nums flex items-center justify-between gap-2">
                <span
                  className={
                    report.summary.totalNetPnl >= 0
                      ? 'text-emerald-700 font-semibold'
                      : 'text-red-700 font-semibold'
                  }
                >
                  {report.summary.totalNetPnl >= 0 ? '+' : ''}
                  {formatINR(report.summary.totalNetPnl)} ({formatPct(report.summary.totalReturnPct, 2, true)})
                </span>
                <span className="text-slate-500">
                  CAGR {formatPct(report.summary.cagrPct, 2, true)}
                </span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">
                vs NIFTYBEES Benchmark (Same ₹1L)
              </div>
              <div
                className={`mt-1.5 text-2xl font-semibold font-mono tabular-nums ${
                  report.summary.alphaVsNiftyDcaPct >= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {formatPct(report.summary.alphaVsNiftyDcaPct, 2, true)} Alpha
              </div>
              <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
                25-Day DCA {formatINR(report.summary.niftyDcaEndValue, 0)} ({formatPct(report.summary.niftyDcaReturnPct, 1, true)}) · Lump {formatPct(report.summary.niftyLumpSumReturnPct, 1, true)}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">
                Completed Exits &amp; Profit-Stretch
              </div>
              <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
                {report.summary.closedTradesCount} / {report.summary.totalEntriesExecuted} Closed
              </div>
              <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
                {report.summary.stretchedTradesCount > 0 ? (
                  <>
                    <span className="text-emerald-700 font-semibold">
                      {report.summary.stretchedTradesCount} stretched (Avg +{report.summary.avgStretchedReturnPct.toFixed(1)}% · Max +{report.summary.maxSingleTradeReturnPct.toFixed(1)}%)
                    </span>{' '}
                    · Avg {report.summary.avgCalendarDaysToExit}d
                  </>
                ) : (
                  <>
                    Avg {report.summary.avgCalendarDaysToExit}d ({report.summary.avgTradingDaysToExit} td) · Median {report.summary.medianCalendarDaysToExit}d
                  </>
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">
                Drawdown, Velocity &amp; Profit Split
              </div>
              <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
                {formatPct(report.summary.maxPortfolioDrawdownPct, 2)} Max DD
              </div>
              <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
                Realized {formatINR(report.summary.realizedNetPnl, 0)} · Open MTM {formatINR(report.summary.unrealizedMtmPnl, 0)} · {report.summary.capitalVelocityTurns}× turns
              </div>
            </div>
          </div>

          {/* Interactive Portfolio Equity Curve vs NIFTYBEES */}
          {chartGeom && (
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Portfolio Equity Curve vs NIFTYBEES ({report.summary.actualFirstTradeDate} → {report.summary.actualEndDate})
                  </h3>
                  <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                    {inspectedPoint ? (
                      <>
                        {inspectedPoint.date} · Strategy{' '}
                        <strong className="text-slate-900">
                          {formatINR(inspectedPoint.portfolioValue)}
                        </strong>{' '}
                        (Open {formatINR(inspectedPoint.investedCapital, 0)} in {inspectedPoint.openLotsCount} lots · Cash {formatINR(inspectedPoint.cashBalance, 0)}) · NIFTYBEES DCA{' '}
                        <strong className="text-blue-700">
                          {formatINR(inspectedPoint.niftyDcaBenchmarkValue)}
                        </strong>
                      </>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 shrink-0">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-0.5 bg-slate-900 inline-block" />
                    CapitalGrid Model
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-0.5 bg-blue-600 inline-block" />
                    NIFTYBEES 25-Entry DCA
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-0.5 bg-slate-400 inline-block" />
                    NIFTYBEES Day-1 Lump Sum
                  </span>
                </div>
              </div>

              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${chartGeom.W} ${chartGeom.H}`}
                  className="w-full h-[260px] min-w-[600px] select-none"
                  onMouseLeave={() => setHoverIdx(null)}
                  onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const relX = ((e.clientX - rect.left) / rect.width) * chartGeom.W;
                    const clamped = Math.max(
                      chartGeom.padL,
                      Math.min(chartGeom.W - chartGeom.padR, relX)
                    );
                    const frac = (clamped - chartGeom.padL) / chartGeom.innerW;
                    const idx = Math.round(frac * (report.equityCurve.length - 1));
                    setHoverIdx(Math.max(0, Math.min(report.equityCurve.length - 1, idx)));
                  }}
                >
                  {/* Horizontal Gridlines & Y-Axis Labels */}
                  {chartGeom.yTicks.map((t, i) => (
                    <g key={i}>
                      <line
                        x1={chartGeom.padL}
                        x2={chartGeom.W - chartGeom.padR}
                        y1={t.y}
                        y2={t.y}
                        stroke="#E2E8F0"
                        strokeWidth={1}
                      />
                      <text
                        x={chartGeom.padL - 8}
                        y={t.y + 3}
                        textAnchor="end"
                        className="fill-slate-500 text-[10px] font-mono"
                      >
                        ₹{(t.val / 1000).toFixed(0)}k
                      </text>
                    </g>
                  ))}

                  {/* Initial Seed Capital Baseline */}
                  <line
                    x1={chartGeom.padL}
                    x2={chartGeom.W - chartGeom.padR}
                    y1={chartGeom.baseY}
                    y2={chartGeom.baseY}
                    stroke="#CBD5E1"
                    strokeDasharray="3 3"
                    strokeWidth={1}
                  />

                  {/* NIFTYBEES Lump Sum */}
                  <path
                    d={chartGeom.niftyLumpPath}
                    fill="none"
                    stroke="#94A3B8"
                    strokeWidth={1.25}
                    strokeDasharray="2 3"
                  />

                  {/* NIFTYBEES 25-Entry DCA */}
                  <path
                    d={chartGeom.niftyDcaPath}
                    fill="none"
                    stroke="#2563EB"
                    strokeWidth={1.6}
                    strokeDasharray="5 3"
                  />

                  {/* CapitalGrid Strategy Portfolio Curve */}
                  <path
                    d={chartGeom.strategyPath}
                    fill="none"
                    stroke="#0F172A"
                    strokeWidth={2.2}
                  />

                  {/* Hover Crosshair */}
                  {hoverIdx !== null && report.equityCurve[hoverIdx] && (
                    <g>
                      <line
                        x1={chartGeom.xOf(hoverIdx)}
                        x2={chartGeom.xOf(hoverIdx)}
                        y1={chartGeom.padT}
                        y2={chartGeom.H - chartGeom.padB}
                        stroke="#64748B"
                        strokeDasharray="3 3"
                        strokeWidth={1}
                      />
                      <circle
                        cx={chartGeom.xOf(hoverIdx)}
                        cy={chartGeom.yOf(report.equityCurve[hoverIdx].portfolioValue)}
                        r={4}
                        fill="#0F172A"
                      />
                      <circle
                        cx={chartGeom.xOf(hoverIdx)}
                        cy={chartGeom.yOf(report.equityCurve[hoverIdx].niftyDcaBenchmarkValue)}
                        r={3.5}
                        fill="#2563EB"
                      />
                    </g>
                  )}

                  {/* X-Axis Dates */}
                  {chartGeom.xTickIndices.map((idx, i) => (
                    <text
                      key={i}
                      x={chartGeom.xOf(idx)}
                      y={chartGeom.H - 8}
                      textAnchor={
                        i === 0 ? 'start' : i === chartGeom.xTickIndices.length - 1 ? 'end' : 'middle'
                      }
                      className="fill-slate-500 text-[10px] font-mono"
                    >
                      {report.equityCurve[idx]?.date}
                    </text>
                  ))}
                </svg>
              </div>

              {/* Compact Cash, Parking & Profit Breakdown Row */}
              <div className="pt-3 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-xs font-mono tabular-nums">
                <div>
                  <div className="text-slate-500 font-sans">Realized Gross P&amp;L</div>
                  <div className="mt-0.5 font-semibold text-slate-900">
                    {formatINR(report.summary.realizedGrossPnl)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 font-sans">Friction &amp; Tax</div>
                  <div className="mt-0.5 font-semibold text-slate-700">
                    -{formatINR(report.summary.totalFrictionPaid + report.summary.totalStcgTaxPaid)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 font-sans">LIQUIDBEES Yield</div>
                  <div className="mt-0.5 font-semibold text-emerald-700">
                    +{formatINR(report.summary.liquidYieldEarned)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 font-sans">Open MTM ({report.summary.openTradesCount})</div>
                  <div
                    className={`mt-0.5 font-semibold ${
                      report.summary.unrealizedMtmPnl >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {report.summary.unrealizedMtmPnl >= 0 ? '+' : ''}
                    {formatINR(report.summary.unrealizedMtmPnl)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 font-sans">Ending Cash / Liquid</div>
                  <div className="mt-0.5 font-semibold text-slate-900">
                    {formatINR(report.summary.endingCashBalance)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 font-sans">Smart Parking</div>
                  <div className="mt-0.5 font-semibold text-slate-900">
                    {report.summary.daysParkedCount}d parked · {report.summary.parkedMultiDipEntries} multi-dip
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 font-sans">v1.4 Guardrails</div>
                  <div className="mt-0.5 font-semibold text-slate-700">
                    {report.summary.macroVetoBlockedCount} macro · {report.summary.rsi14OverboughtBlockedCount} rsi14 · {report.summary.themeCapBlockedCount} theme
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Diagnostics Split: Holding Time + Rule Attribution | Per-ETF Contribution */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Left 6 cols: Holding Period Distribution & DD3X Rule Attribution */}
            <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between space-y-6">
              <div>
                <div className="flex items-baseline justify-between gap-2 pb-3 border-b border-slate-100">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Days Taken to Hit +{report.params.targetProfitPct}% Target
                  </h3>
                  <span className="text-xs text-slate-500 font-mono tabular-nums">
                    Fastest {report.summary.fastestExitDays ?? '—'}d · Slowest {report.summary.slowestExitDays ?? '—'}d
                  </span>
                </div>

                <div className="mt-4 space-y-2.5">
                  {report.holdingBuckets.map((b) => (
                    <div key={b.label} className="grid grid-cols-12 items-center gap-2 text-xs">
                      <div className="col-span-3 font-mono text-slate-600 whitespace-nowrap">
                        {b.label}
                      </div>
                      <div className="col-span-6 h-3 bg-slate-100 rounded-xs overflow-hidden">
                        <div
                          className="h-full bg-slate-900"
                          style={{ width: `${Math.max(b.count > 0 ? 4 : 0, b.sharePct)}%` }}
                        />
                      </div>
                      <div className="col-span-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {b.count} ({b.sharePct.toFixed(0)}%)
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="pb-2.5 border-b border-slate-100">
                  <h3 className="text-sm font-semibold text-slate-900">
                    DD3X Allocation Rule Attribution
                  </h3>
                </div>
                <div className="overflow-x-auto mt-2">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 text-slate-500">
                        <th className="py-2 pr-2 font-medium">Rule</th>
                        <th className="py-2 px-2 text-right font-medium">Trades</th>
                        <th className="py-2 px-2 text-right font-medium">Closed</th>
                        <th className="py-2 px-2 text-right font-medium">Avg Days</th>
                        <th className="py-2 pl-2 text-right font-medium">Net P&amp;L</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {report.ruleBreakdown.map((r) => (
                        <tr key={r.rule}>
                          <td className="py-2 pr-2 font-sans font-medium text-slate-800 whitespace-nowrap">
                            {RULE_LABELS[r.rule]}
                          </td>
                          <td className="py-2 px-2 text-right text-slate-700">{r.totalTrades}</td>
                          <td className="py-2 px-2 text-right text-slate-700">{r.closedTrades}</td>
                          <td className="py-2 px-2 text-right text-slate-700">
                            {r.closedTrades > 0 ? `${r.avgCalendarDays}d` : '—'}
                          </td>
                          <td
                            className={`py-2 pl-2 text-right font-semibold ${
                              r.totalNetPnl >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {r.totalNetPnl >= 0 ? '+' : ''}
                            {formatINR(r.totalNetPnl, 0)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Right 6 cols: Per-ETF Contribution Summary */}
            <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
              <div className="flex items-baseline justify-between gap-2 pb-3 border-b border-slate-100">
                <h3 className="text-sm font-semibold text-slate-900">
                  ETF-by-ETF Performance ({report.etfBreakdown.length} ETFs Traded)
                </h3>
                <span className="text-xs text-slate-500">Sorted by Net P&amp;L</span>
              </div>

              <div className="overflow-y-auto max-h-[340px] mt-2">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-white">
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-2 font-medium">ETF</th>
                      <th className="py-2 px-2 text-right font-medium">Entries</th>
                      <th className="py-2 px-2 text-right font-medium">Closed</th>
                      <th className="py-2 px-2 text-right font-medium">Avg Days</th>
                      <th className="py-2 pl-2 text-right font-medium">Net P&amp;L</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {report.etfBreakdown.map((e) => (
                      <tr key={e.symbol} className="hover:bg-slate-50">
                        <td className="py-2 pr-2">
                          <button
                            type="button"
                            onClick={() => setSearchSymbol(e.symbol)}
                            className="text-left hover:underline"
                          >
                            <span className="font-semibold text-slate-900">{e.symbol}</span>
                            <span className="ml-1.5 font-sans text-slate-500">{e.category}</span>
                          </button>
                        </td>
                        <td className="py-2 px-2 text-right text-slate-700">{e.totalTrades}</td>
                        <td className="py-2 px-2 text-right text-slate-700">
                          {e.closedTrades}
                          {e.openTrades > 0 ? (
                            <span className="text-amber-700"> (+{e.openTrades})</span>
                          ) : null}
                        </td>
                        <td className="py-2 px-2 text-right text-slate-600">
                          {e.closedTrades > 0 ? `${e.avgCalendarDays}d` : 'Open'}
                        </td>
                        <td
                          className={`py-2 pl-2 text-right font-semibold ${
                            e.totalNetPnl >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {e.totalNetPnl >= 0 ? '+' : ''}
                          {formatINR(e.totalNetPnl, 0)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Month-by-Month Performance & Profit Breakdown */}
          {monthlyRows.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Month-by-Month Performance &amp; Profit Breakdown ({monthlyRows.length} Months)
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Starting capital {formatINR(report.summary.initialCapital, 0)} ({report.params.entryCount} slots × {formatINR(report.params.trancheSize, 0)}) · Strict zero-look-ahead NSE daily close audit
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap self-start sm:self-auto"
                >
                  {pdfExported ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <FileText className="w-3.5 h-3.5" />
                  )}
                  {pdfExported ? 'Shareable PDF Downloaded' : 'Download Shareable PDF'}
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-medium">
                      <th className="py-2.5 px-3">Month</th>
                      <th className="py-2.5 px-3 text-right">Buys</th>
                      <th className="py-2.5 px-3 text-right">Capital Deployed</th>
                      <th className="py-2.5 px-3 text-right">Closed Exits</th>
                      <th className="py-2.5 px-3 text-right">Realized Net P&amp;L</th>
                      <th className="py-2.5 px-3 text-right">Month-End NAV</th>
                      <th className="py-2.5 px-3 text-right">Portfolio %</th>
                      <th className="py-2.5 px-3 text-right">Nifty 50 %</th>
                      <th className="py-2.5 px-3 text-right">Alpha</th>
                      <th className="py-2.5 px-3 text-right">Open Lots</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {monthlyRows.map((m) => (
                      <tr key={m.monthKey} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-sans font-medium text-slate-900 whitespace-nowrap">
                          {m.monthLabel}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-700">{m.buysCount}</td>
                        <td className="py-2.5 px-3 text-right text-slate-700">
                          {formatINR(m.capitalDeployed, 0)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-700">{m.exitsCount}</td>
                        <td
                          className={`py-2.5 px-3 text-right font-semibold ${
                            m.realizedNetPnl >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {m.realizedNetPnl >= 0 ? '+' : ''}
                          {formatINR(m.realizedNetPnl, 0)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-slate-900">
                          {formatINR(m.monthEndNav, 0)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-semibold ${
                            m.monthlyReturnPct >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {formatPct(m.monthlyReturnPct, 2, true)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right ${
                            m.niftyMonthlyPct >= 0 ? 'text-slate-700' : 'text-red-700'
                          }`}
                        >
                          {formatPct(m.niftyMonthlyPct, 2, true)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-semibold ${
                            m.alphaMonthlyPct >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {formatPct(m.alphaMonthlyPct, 2, true)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-700">
                          {m.openLotsAtMonthEnd}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-200 bg-slate-50 font-mono tabular-nums font-semibold text-slate-900">
                      <td className="py-2.5 px-3 font-sans">Period Total</td>
                      <td className="py-2.5 px-3 text-right">{monthlyTotals.buysCount}</td>
                      <td className="py-2.5 px-3 text-right">
                        {formatINR(monthlyTotals.capitalDeployed, 0)}
                      </td>
                      <td className="py-2.5 px-3 text-right">{monthlyTotals.exitsCount}</td>
                      <td
                        className={`py-2.5 px-3 text-right ${
                          monthlyTotals.realizedNetPnl >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {monthlyTotals.realizedNetPnl >= 0 ? '+' : ''}
                        {formatINR(monthlyTotals.realizedNetPnl, 0)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {formatINR(report.summary.endingPortfolioValue, 0)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right ${
                          report.summary.totalReturnPct >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {formatPct(report.summary.totalReturnPct, 2, true)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right ${
                          report.summary.niftyLumpSumReturnPct >= 0
                            ? 'text-slate-700'
                            : 'text-red-700'
                        }`}
                      >
                        {formatPct(report.summary.niftyLumpSumReturnPct, 2, true)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right ${
                          report.summary.totalReturnPct - report.summary.niftyLumpSumReturnPct >= 0
                            ? 'text-emerald-700'
                            : 'text-red-700'
                        }`}
                      >
                        {formatPct(
                          report.summary.totalReturnPct - report.summary.niftyLumpSumReturnPct,
                          2,
                          true
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">{report.summary.openTradesCount}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {/* Complete Trade-by-Trade Entry & Exit Audit Ledger */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Trade-by-Trade Entry &amp; Exit Ledger ({filteredTrades.length} of {report.trades.length} Trades)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Every individual lot entry, real NSE close price, exit date, calendar &amp; trading days held, worst dip during hold, and net P&amp;L
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Status Filter */}
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      ['ALL', 'All'],
                      ['CLOSED_TARGET', `Closed (${report.summary.closedTradesCount})`],
                      ['OPEN_MTM', `Open (${report.summary.openTradesCount})`],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setStatusFilter(val)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        statusFilter === val
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Rule Filter */}
                <select
                  aria-label="Filter by allocation rule"
                  value={ruleFilter}
                  onChange={(e) => setRuleFilter(e.target.value as RuleFilter)}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white text-slate-700"
                >
                  <option value="ALL">All Rules</option>
                  <option value="P1_DIP_3PCT">P1 Dip-Add (-{report.params.dipTriggerPct}%)</option>
                  <option value="P1_PARKED_MULTI_DIP">P1 Parked Multi-Dip</option>
                  <option value="P2_TOP5_NEW">P2 Top-5 New</option>
                  <option value="P3_TOP5_REVISIT">P3 Top-5 Revisit</option>
                </select>

                {/* Symbol Search */}
                <div className="relative w-44">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchSymbol}
                    onChange={(e) => setSearchSymbol(e.target.value)}
                    placeholder="Filter ETF..."
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white text-slate-900 placeholder:text-slate-400"
                  />
                </div>

                {/* Export PDF */}
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Export PDF
                </button>

                {/* Export CSV */}
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => toggleSort('tradeNo')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        # <ArrowDownUp className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => toggleSort('symbol')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        ETF &amp; Rule <ArrowDownUp className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3">Entry Date / Px</th>
                    <th className="py-2.5 px-3 text-right">Units / Cost</th>
                    <th className="py-2.5 px-3">Exit Date / Px</th>
                    <th className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('calendarDays')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 ml-auto"
                      >
                        Days Held <ArrowDownUp className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('maxDrawdownPct')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 ml-auto"
                      >
                        Worst Dip <ArrowDownUp className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('netReturnPct')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 ml-auto"
                      >
                        Net P&amp;L <ArrowDownUp className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredTrades.map((t) => (
                    <tr key={t.tradeNo} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        #{t.tradeNo}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-semibold text-slate-900">
                            {t.symbol}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="text-slate-600">
                            {formatThemeClusterLabel(t.themeCluster)}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {RULE_LABELS[t.rule]} · Lot #{t.trancheNumber} · Score {t.entryScore.toFixed(1)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                        <div className="text-slate-900">{t.entryDate}</div>
                        <div className="text-[11px] text-slate-500">
                          {formatINR(t.entryPx)} → Tgt {formatINR(t.targetPx)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-slate-900">{formatINR(t.investedAmt)}</div>
                        <div className="text-[11px] text-slate-500">{t.units} units</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                        <div className={t.exitDate ? 'text-slate-900' : 'text-amber-700'}>
                          {t.exitDate ?? `MTM (${report.summary.actualEndDate})`}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatINR(t.exitPx)} (Val {formatINR(t.exitVal, 0)})
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-slate-900">{t.calendarDays}d</div>
                        <div className="text-[11px] text-slate-500">{t.tradingDays} trading d</div>
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                          t.maxDrawdownPct <= -8
                            ? 'text-red-700 font-medium'
                            : t.maxDrawdownPct <= -3
                            ? 'text-amber-700'
                            : 'text-slate-600'
                        }`}
                      >
                        {formatPct(t.maxDrawdownPct, 2)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div
                          className={`font-semibold ${
                            t.netPnl >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {t.netPnl >= 0 ? '+' : ''}
                          {formatINR(t.netPnl)}
                        </div>
                        <div
                          className={`text-[11px] ${
                            t.netReturnPct >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {formatPct(t.netReturnPct, 2, true)}
                          {t.frictionCost > 0 ? ` · Fee ₹${t.frictionCost.toFixed(0)}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {t.status === 'CLOSED_TARGET' ? (
                          <div>
                            <div
                              className={`font-medium ${
                                t.wasStretched ? 'text-indigo-700' : 'text-emerald-700'
                              }`}
                            >
                              {EXIT_REASON_LABELS[t.exitReason] ?? `Closed +${report.params.targetProfitPct}%`}
                            </div>
                            {t.wasStretched && (
                              <div className="text-[11px] font-mono text-slate-500">
                                Peak {formatPct(t.peakGainPct, 1, true)}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div>
                            <div
                              className={`font-medium ${
                                t.wasStretched ? 'text-indigo-700' : 'text-amber-700'
                              }`}
                            >
                              {t.wasStretched ? 'Open (Stretched)' : 'Open MTM'}
                            </div>
                            {t.wasStretched && (
                              <div className="text-[11px] font-mono text-slate-500">
                                Peak {formatPct(t.peakGainPct, 1, true)}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                  {filteredTrades.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-500">
                        No trades match the current filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Data Provenance Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 pt-1">
            <div>
              Data source: {report.dataSource.provider} · {report.dataSource.loadedEtfsCount}/
              {report.dataSource.requestedEtfsCount} NSE ETFs loaded ({report.dataSource.historyFrom} → {report.dataSource.historyTo})
              {report.dataSource.unavailableSymbols.length > 0
                ? ` · Unavailable: ${report.dataSource.unavailableSymbols.join(', ')}`
                : ''}
            </div>
            <div className="font-mono tabular-nums">
              {report.summary.tradingDaysSimulated} NSE sessions · {report.summary.calendarDaysSpan} calendar days · Computed in {report.dataSource.computeMs}ms
            </div>
          </div>
        </>
      )}
    </div>
  );
};
