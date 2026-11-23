import React, { useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
  Check,
  Pencil,
  X,
} from 'lucide-react';
import { formatINR, formatPct, r2 } from '../lib/math.ts';
import type { TradeDateResolution } from '../lib/nseCalendar.ts';
import { isSignalRunCurrentForModel, isSignalRunV14 } from '../lib/signalAudit.ts';
import { formatThemeClusterLabel, getEtfThemeCluster } from '../lib/universe.ts';
import {
  DEFAULT_CONTEXTSIX_V12_CONTROLS,
  PROFIT_STRETCH_LABELS,
  type ContextSixV12Controls,
  type EtfInstrument,
  type EtfSignalRun,
  type LiquidSymbol,
  type ProfitStretchMode,
  type RankedETF,
  type RankingProgress,
  type TranchePosition,
} from '../types/capitalgrid.ts';
import { SignalAuditPanel } from './SignalAuditPanel.tsx';
import { LiveRankingProgressCard } from './LiveRankingProgressCard.tsx';

interface Props {
  instruments: EtfInstrument[];
  signalRuns: EtfSignalRun[];
  selectedRunId: string;
  onSelectedRunIdChange: (id: string) => void;
  runDate: string;
  onRunDateChange: (date: string) => void;
  tradeDateInfo: TradeDateResolution;
  hasSavedEffectiveRun: boolean;
  isEffectiveRunOutdated?: boolean;
  v12Controls: ContextSixV12Controls;
  onChangeV12Controls: (next: ContextSixV12Controls) => void;
  openPositions?: TranchePosition[];
  liquidSymbol: LiquidSymbol;
  dipTriggerPct: number;
  busyAction: string | null;
  rankingProgress: RankingProgress | null;
  onCancelRanking: () => void;
  onRunRanking: () => void;
  onForceRerunRanking: () => void;
  onSync75Universe: () => void;
  onImportCsv: (csvText: string) => void;
  onUpdateQuote: (
    instrumentId: string,
    updates: { closePx: number; inavPx: number; rsi2: number; sma200: number }
  ) => Promise<void>;
}

const CATEGORIES = ['All', 'Broad', 'Sector', 'Thematic', 'Factor', 'Overseas'];
type StatusFilter = 'ALL' | 'BUY_QUALIFIED' | 'DIP_ONLY' | 'BELOW_FLOOR' | 'VETOED';

export const ContextSixView: React.FC<Props> = ({
  instruments,
  signalRuns,
  selectedRunId,
  onSelectedRunIdChange,
  runDate,
  onRunDateChange,
  tradeDateInfo,
  hasSavedEffectiveRun,
  isEffectiveRunOutdated = false,
  v12Controls,
  onChangeV12Controls,
  openPositions = [],
  liquidSymbol,
  dipTriggerPct,
  busyAction,
  rankingProgress,
  onCancelRanking,
  onRunRanking,
  onForceRerunRanking,
  onSync75Universe,
  onImportCsv,
  onUpdateQuote,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [expandedSymbol, setExpandedSymbol] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editClose, setEditClose] = useState<string>('');
  const [editInav, setEditInav] = useState<string>('');
  const [editRsi2, setEditRsi2] = useState<string>('');
  const [editSma200, setEditSma200] = useState<string>('');
  const [savingQuote, setSavingQuote] = useState(false);

  const activeInstruments = useMemo(
    () => instruments.filter((i) => i.activeFlag),
    [instruments]
  );

  const activeRun = useMemo(() => {
    if (selectedRunId) {
      return signalRuns.find((r) => r.id === selectedRunId) ?? signalRuns[0] ?? null;
    }
    if (tradeDateInfo.isMarketClosed) {
      const effectiveMatches = signalRuns.filter(
        (r) => r.runDate === tradeDateInfo.effectiveTradeDate
      );
      if (effectiveMatches.length > 0) {
        return (
          effectiveMatches.find(
            (r) =>
              isSignalRunCurrentForModel(r, v12Controls) &&
              r.rankedEtfs.length === activeInstruments.length
          ) ??
          effectiveMatches.find(
            (r) => isSignalRunV14(r) && r.rankedEtfs.length === activeInstruments.length
          ) ??
          effectiveMatches.find((r) => r.rankedEtfs.length === activeInstruments.length) ??
          effectiveMatches[0]
        );
      }
    }
    return signalRuns[0] ?? null;
  }, [
    signalRuns,
    selectedRunId,
    tradeDateInfo.isMarketClosed,
    tradeDateInfo.effectiveTradeDate,
    activeInstruments.length,
    v12Controls,
  ]);

  const activeRunOutdated = useMemo(() => {
    if (!activeRun) return false;
    return !isSignalRunCurrentForModel(activeRun, v12Controls);
  }, [activeRun, v12Controls]);

  const rankMap = useMemo(() => {
    const map = new Map<string, RankedETF>();
    // During an active batch run, live-stream scores directly into the table!
    if (rankingProgress) {
      const sortedLive = [...rankingProgress.scoredPreview].sort(
        (a, b) => b.context_score - a.context_score
      );
      sortedLive.forEach((item, idx) => {
        map.set(item.symbol, { ...item, rank_order: idx + 1 });
      });
      return map;
    }
    if (activeRun) {
      for (const item of activeRun.rankedEtfs) {
        map.set(item.symbol, item);
      }
    }
    return map;
  }, [activeRun, rankingProgress]);

  const { heldSymbolsSet, heldThemeCounts } = useMemo(() => {
    const instBySym = new Map(activeInstruments.map((i) => [i.symbol, i]));
    const syms = new Set<string>();
    const themeSyms = new Map<string, Set<string>>();
    for (const pos of openPositions) {
      if (pos.status !== 'OPEN') continue;
      syms.add(pos.symbol);
      const inst = instBySym.get(pos.symbol);
      const theme = getEtfThemeCluster(pos.symbol, inst?.underlyingIndex, inst?.category);
      const set = themeSyms.get(theme) ?? new Set<string>();
      set.add(pos.symbol);
      themeSyms.set(theme, set);
    }
    const counts = new Map<string, number>();
    for (const [theme, set] of themeSyms.entries()) counts.set(theme, set.size);
    return { heldSymbolsSet: syms, heldThemeCounts: counts };
  }, [openPositions, activeInstruments]);

  const top5BuySet = useMemo(() => {
    const instMap = new Map(activeInstruments.map((i) => [i.symbol, i]));
    const list = Array.from(rankMap.values())
      .filter((r) => {
        const inst = instMap.get(r.symbol);
        const ovBlocked = Boolean(v12Controls.excludeOverseas && inst?.isOverseas);
        return (
          !r.macro_veto_flag &&
          !r.inav_veto_flag &&
          !ovBlocked &&
          r.context_score >= v12Controls.minEntryScore
        );
      })
      .sort((a, b) => a.rank_order - b.rank_order)
      .slice(0, 5);
    return new Set(list.map((x) => x.symbol));
  }, [rankMap, activeInstruments, v12Controls]);

  const rows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return activeInstruments
      .filter((inst) => {
        if (categoryFilter !== 'All' && inst.category !== categoryFilter) return false;
        if (
          q &&
          !inst.symbol.toLowerCase().includes(q) &&
          !inst.name.toLowerCase().includes(q) &&
          !inst.underlyingIndex.toLowerCase().includes(q)
        ) {
          return false;
        }
        if (statusFilter !== 'ALL') {
          const r = rankMap.get(inst.symbol);
          if (!r) return false;
          const ovBlocked = Boolean(v12Controls.excludeOverseas && inst.isOverseas);
          const isVeto = r.macro_veto_flag || r.inav_veto_flag || ovBlocked;
          if (statusFilter === 'VETOED' && !isVeto) return false;
          if (
            statusFilter === 'BUY_QUALIFIED' &&
            (isVeto || r.context_score < v12Controls.minEntryScore)
          ) {
            return false;
          }
          if (
            statusFilter === 'DIP_ONLY' &&
            (isVeto ||
              r.context_score < v12Controls.minDipScore ||
              r.context_score >= v12Controls.minEntryScore)
          ) {
            return false;
          }
          if (
            statusFilter === 'BELOW_FLOOR' &&
            (isVeto || r.context_score >= v12Controls.minDipScore)
          ) {
            return false;
          }
        }
        return true;
      })
      .map((inst) => ({
        inst,
        rank: rankMap.get(inst.symbol) ?? null,
        premiumPct: inst.inavPx > 0 ? r2(((inst.closePx - inst.inavPx) / inst.inavPx) * 100) : 0,
      }))
      .sort((a, b) => {
        const ra = a.rank?.rank_order ?? 999;
        const rb = b.rank?.rank_order ?? 999;
        if (ra !== rb) return ra - rb;
        return a.inst.symbol.localeCompare(b.inst.symbol);
      });
  }, [activeInstruments, rankMap, categoryFilter, statusFilter, searchTerm, v12Controls]);

  const startEdit = (inst: EtfInstrument) => {
    setEditingId(inst.id);
    setEditClose(String(inst.closePx));
    setEditInav(String(inst.inavPx));
    setEditRsi2(String(inst.rsi2));
    setEditSma200(String(inst.sma200));
  };

  const commitEdit = async (instId: string) => {
    const closePx = Number(editClose);
    const inavPx = Number(editInav);
    const rsi2 = Number(editRsi2);
    const sma200 = Number(editSma200);
    if (!Number.isFinite(closePx) || closePx <= 0 || !Number.isFinite(inavPx) || inavPx <= 0) {
      return;
    }
    setSavingQuote(true);
    try {
      await onUpdateQuote(instId, {
        closePx,
        inavPx,
        rsi2: Number.isFinite(rsi2) ? Math.max(0, Math.min(100, rsi2)) : 50,
        sma200: Number.isFinite(sma200) && sma200 >= 0 ? sma200 : 0,
      });
      setEditingId(null);
    } finally {
      setSavingQuote(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    onImportCsv(text);
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      {/* Prompt to upgrade existing workspace to full 75-ETF universe */}
      {activeInstruments.length !== 75 && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="text-sm font-semibold text-amber-950">
              Your workspace currently has {activeInstruments.length} active ETFs
            </div>
            <div className="mt-0.5 text-xs text-amber-800">
              Sync the full 75-ETF NSE universe from MW-ETF-05-Apr-2026 into Firestore in one click.
            </div>
          </div>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={onSync75Universe}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'sync-universe' ? 'animate-spin' : ''}`} />
            {busyAction === 'sync-universe' ? 'Syncing 75 ETFs...' : 'Load 75-ETF Universe'}
          </button>
        </div>
      )}

      {/* NSE Weekend / Holiday Auto-Fallback Banner */}
      {tradeDateInfo.isMarketClosed && (
        <div
          className={`rounded-lg px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border ${
            isEffectiveRunOutdated || activeRunOutdated
              ? 'bg-amber-50 border-amber-200'
              : 'bg-slate-100 border-slate-200'
          }`}
        >
          <div className="flex items-start gap-2.5 text-xs text-slate-800">
            <CalendarClock
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                isEffectiveRunOutdated || activeRunOutdated ? 'text-amber-700' : 'text-slate-600'
              }`}
            />
            <div>
              <span className="font-semibold text-slate-900">
                NSE Closed on {tradeDateInfo.requestedDayLabel} ({tradeDateInfo.closureReason})
              </span>
              <span className="text-slate-600">
                {' '}— Resolved to last NSE working day:{' '}
              </span>
              <span className="font-mono font-semibold text-slate-900">
                {tradeDateInfo.effectiveDayLabel} ({tradeDateInfo.effectiveTradeDate})
              </span>
              {activeRunOutdated && (
                <span className="text-amber-900 font-medium">
                  {' '}· Displayed run was scored on older model/controls — click Refresh to re-rank with live v1.4 rules.
                </span>
              )}
            </div>
          </div>
          {(hasSavedEffectiveRun || isEffectiveRunOutdated || activeRunOutdated) && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={onForceRerunRanking}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md disabled:opacity-50 whitespace-nowrap shrink-0 ${
                isEffectiveRunOutdated || activeRunOutdated
                  ? 'text-white bg-slate-900 hover:bg-slate-800'
                  : 'text-slate-800 bg-white border border-slate-300 hover:bg-slate-50'
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'rank' ? 'animate-spin' : ''}`} />
              {isEffectiveRunOutdated || activeRunOutdated
                ? `Refresh ${tradeDateInfo.effectiveTradeDate} (v1.4)`
                : `Re-run ${tradeDateInfo.effectiveTradeDate}`}
            </button>
          )}
        </div>
      )}

      {/* Non-weekend outdated-model alert when active run predates current v1.4 controls */}
      {!tradeDateInfo.isMarketClosed && activeRunOutdated && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="text-xs text-amber-950">
            <span className="font-semibold">Displayed ranking uses older model or controls:</span>{' '}
            Re-run to score all {activeInstruments.length} ETFs with live 200-SMA, RSI-14 peak brake, RSI-2 dip, and Theme Cap rules.
          </div>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={onForceRerunRanking}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'rank' ? 'animate-spin' : ''}`} />
            Refresh Ranking (v1.4)
          </button>
        </div>
      )}

      {/* Control Header + ContextSix v1.4 Live Guardrails */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              ContextSix-ETF v1.4 Full-Universe Selection ({activeInstruments.length} ETFs)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {tradeDateInfo.isMarketClosed
                ? `Market closed (${tradeDateInfo.closureReason}) · Effective NSE session: ${tradeDateInfo.effectiveTradeDate} (${tradeDateInfo.effectiveDayLabel})`
                : `Evaluates all ${activeInstruments.length} NSE ETFs with live 200-SMA, RSI-14 peak brake, RSI-2 dip, macro vetoes, Theme Cap & Smart Cash Parking`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2">
              <label htmlFor="run-date" className="text-xs font-medium text-slate-600 whitespace-nowrap">
                Trade Date
              </label>
              <input
                id="run-date"
                type="date"
                value={runDate}
                onChange={(e) => onRunDateChange(e.target.value)}
                className="px-3 py-1.5 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              Import NSE CSV
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={onSync75Universe}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'sync-universe' ? 'animate-spin' : ''}`} />
              Sync 75 ETFs
            </button>

            {signalRuns.length > 1 && (
              <select
                aria-label="Select historical ranking run"
                value={activeRun?.id ?? ''}
                onChange={(e) => onSelectedRunIdChange(e.target.value)}
                className="px-3 py-1.5 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
              >
                {signalRuns.map((run) => (
                  <option key={run.id} value={run.id}>
                    Run {run.runDate} · {isSignalRunV14(run) ? 'v1.4' : 'Legacy'} ({run.rankedEtfs.length} ETFs)
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              disabled={busyAction !== null || activeInstruments.length === 0}
              onClick={isEffectiveRunOutdated || activeRunOutdated ? onForceRerunRanking : onRunRanking}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 font-mono"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {busyAction === 'rank' && rankingProgress
                ? `Ranking ${rankingProgress.completedCount}/${rankingProgress.totalCount}...`
                : busyAction === 'rank'
                ? `Ranking ${activeInstruments.length} ETFs...`
                : isEffectiveRunOutdated || activeRunOutdated
                ? `Refresh ${tradeDateInfo.effectiveTradeDate} (v1.4)`
                : tradeDateInfo.isMarketClosed
                ? hasSavedEffectiveRun
                  ? `Show ${tradeDateInfo.effectiveTradeDate} Results`
                  : `Rank Last Working Day (${tradeDateInfo.effectiveTradeDate})`
                : `Rank All ${activeInstruments.length} ETFs`}
            </button>
          </div>
        </div>

        {/* ContextSix v1.2 Live Controls Bar (synced to Audit & DD3X-PARKING) */}
        <div className="pt-3.5 border-t border-slate-100 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center gap-1.5">
              <label htmlFor="v12-buy-floor" className="font-medium text-slate-600 whitespace-nowrap">
                Buy Floor
              </label>
              <input
                id="v12-buy-floor"
                type="number"
                min="0"
                max="95"
                step="1"
                value={v12Controls.minEntryScore}
                onChange={(e) =>
                  onChangeV12Controls({
                    ...v12Controls,
                    minEntryScore: Math.max(0, Math.min(95, Number(e.target.value) || 0)),
                  })
                }
                className="w-16 px-2 py-1 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <label htmlFor="v12-dip-floor" className="font-medium text-slate-600 whitespace-nowrap">
                Dip Floor
              </label>
              <input
                id="v12-dip-floor"
                type="number"
                min="0"
                max="95"
                step="1"
                value={v12Controls.minDipScore}
                onChange={(e) =>
                  onChangeV12Controls({
                    ...v12Controls,
                    minDipScore: Math.max(0, Math.min(95, Number(e.target.value) || 0)),
                  })
                }
                className="w-16 px-2 py-1 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <label htmlFor="v12-liq-cr" className="font-medium text-slate-600 whitespace-nowrap">
                Liq (₹Cr)
              </label>
              <input
                id="v12-liq-cr"
                type="number"
                min="0"
                max="50"
                step="0.5"
                value={v12Controls.minTurnoverCr}
                onChange={(e) =>
                  onChangeV12Controls({
                    ...v12Controls,
                    minTurnoverCr: Math.max(0, Math.min(50, Number(e.target.value) || 0)),
                  })
                }
                className="w-16 px-2 py-1 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <label
                htmlFor="v12-max-rsi14"
                className="font-medium text-slate-600 whitespace-nowrap"
                title="Do not chase overheated ETFs above this 14-day RSI peak brake (0 disables)"
              >
                Max RSI-14
              </label>
              <input
                id="v12-max-rsi14"
                type="number"
                min="0"
                max="95"
                step="1"
                value={v12Controls.maxRsi14}
                onChange={(e) =>
                  onChangeV12Controls({
                    ...v12Controls,
                    maxRsi14: Math.max(0, Math.min(95, Math.round(Number(e.target.value) || 0))),
                  })
                }
                className="w-16 px-2 py-1 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <label
                htmlFor="v12-profit-stretch"
                className="font-medium text-slate-600 whitespace-nowrap"
                title="Context-aware Profit-Stretch rule once a lot reaches +6.0%"
              >
                Profit-Stretch
              </label>
              <select
                id="v12-profit-stretch"
                value={v12Controls.profitStretchMode}
                onChange={(e) =>
                  onChangeV12Controls({
                    ...v12Controls,
                    profitStretchMode: e.target.value as ProfitStretchMode,
                  })
                }
                className="px-2 py-1 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
              >
                {(Object.keys(PROFIT_STRETCH_LABELS) as ProfitStretchMode[]).map((modeKey) => (
                  <option key={modeKey} value={modeKey}>
                    {PROFIT_STRETCH_LABELS[modeKey]}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <label
                htmlFor="v12-theme-cap"
                className="font-medium text-slate-600 whitespace-nowrap"
                title="Max distinct held ETFs per underlying theme/sector (dip-adds into the same ETF up to Cap_3x always stay allowed)"
              >
                Theme Cap
              </label>
              <select
                id="v12-theme-cap"
                value={String(v12Controls.maxEtfsPerTheme)}
                onChange={(e) =>
                  onChangeV12Controls({
                    ...v12Controls,
                    maxEtfsPerTheme: Math.max(0, Math.min(5, Math.round(Number(e.target.value) || 0))),
                  })
                }
                className="px-2 py-1 text-xs font-mono border border-slate-200 rounded-md bg-white text-slate-900"
              >
                <option value="1">Max 1 / Theme (Default)</option>
                <option value="2">Max 2 / Theme</option>
                <option value="0">Off (Unlimited)</option>
              </select>
            </div>

            <span className="hidden sm:inline text-slate-300">|</span>

            <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={v12Controls.requireUptrendSma200}
                onChange={(e) =>
                  onChangeV12Controls({
                    ...v12Controls,
                    requireUptrendSma200: e.target.checked,
                  })
                }
                className="rounded border-slate-300 text-slate-900"
              />
              <span>Uptrend &gt; 200-SMA</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={v12Controls.excludeOverseas}
                onChange={(e) =>
                  onChangeV12Controls({ ...v12Controls, excludeOverseas: e.target.checked })
                }
                className="rounded border-slate-300 text-slate-900"
              />
              <span>Exclude Overseas (RBI Cap)</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={v12Controls.useIntradayLimitFill}
                onChange={(e) =>
                  onChangeV12Controls({ ...v12Controls, useIntradayLimitFill: e.target.checked })
                }
                className="rounded border-slate-300 text-slate-900"
              />
              <span>Intraday Limit Fills</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={v12Controls.allowParkedMultiDip}
                onChange={(e) =>
                  onChangeV12Controls({ ...v12Controls, allowParkedMultiDip: e.target.checked })
                }
                className="rounded border-slate-300 text-slate-900"
              />
              <span>Smart Parking &amp; Multi-Dip</span>
            </label>
          </div>

          <button
            type="button"
            onClick={() => onChangeV12Controls(DEFAULT_CONTEXTSIX_V12_CONTROLS)}
            className="self-start xl:self-auto text-xs font-medium text-slate-500 hover:text-slate-900 underline underline-offset-2 whitespace-nowrap shrink-0"
          >
            Reset v1.2 Defaults
          </button>
        </div>
      </div>

      {/* Live Batch Progress Counter (X / 75) */}
      {rankingProgress && (
        <LiveRankingProgressCard progress={rankingProgress} onCancel={onCancelRanking} />
      )}

      {/* Latest Macro Regime Headline */}
      {activeRun && !rankingProgress && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              {activeRun.macroRegimeHeadline}
            </h3>
            <div className="text-xs text-slate-500 font-mono">
              Session {activeRun.runDate} · Model {activeRun.geminiModel} · {activeRun.rankedEtfs.length} Ranked
            </div>
          </div>
        </div>
      )}

      {/* Verifiable AI News Grounding, Full-Universe Coverage & v1.2 Controls Audit */}
      {activeRun && (
        <SignalAuditPanel
          run={activeRun}
          instruments={activeInstruments}
          controls={v12Controls}
          openPositions={openPositions}
          liquidSymbol={liquidSymbol}
          dipTriggerPct={dipTriggerPct}
          onInspectSymbol={(symbol) => {
            setCategoryFilter('All');
            setStatusFilter('ALL');
            setSearchTerm('');
            setExpandedSymbol(symbol);
            const rowEl = document.getElementById(`etf-row-${symbol}`);
            rowEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }}
        />
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                categoryFilter === cat
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by v1.2 qualification status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
          >
            <option value="ALL">All v1.2 Statuses</option>
            <option value="BUY_QUALIFIED">Buy Qualified (&ge;{v12Controls.minEntryScore})</option>
            <option value="DIP_ONLY">
              Dip-Add Zone ({v12Controls.minDipScore}–{Math.max(v12Controls.minDipScore, v12Controls.minEntryScore - 1)})
            </option>
            <option value="BELOW_FLOOR">Below Floor / Park (&lt;{v12Controls.minDipScore})</option>
            <option value="VETOED">Macro / Overseas / iNAV Vetoed</option>
          </select>

          <div className="relative w-full sm:w-60">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter ticker or index..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
          </div>
        </div>
      </div>

      {/* Full-Universe Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4 w-14">Rank</th>
                <th className="py-2.5 px-4">ETF / Category</th>
                <th className="py-2.5 px-4 text-right">Close (₹)</th>
                <th className="py-2.5 px-4 text-right">iNAV (₹)</th>
                <th className="py-2.5 px-4 text-right">Spread</th>
                <th className="py-2.5 px-4 text-right">200-SMA / RSI(2)</th>
                <th className="py-2.5 px-4 text-right">Score</th>
                <th className="py-2.5 px-4">Status / Veto</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {rows.map(({ inst, rank, premiumPct }) => {
                const isEditing = editingId === inst.id;
                const isExpanded = expandedSymbol === inst.symbol;
                const isOverseasGated = Boolean(v12Controls.excludeOverseas && inst.isOverseas);
                const isTop5Buy = Boolean(rank && top5BuySet.has(inst.symbol));
                const isBuyQualified = Boolean(
                  rank &&
                    !rank.macro_veto_flag &&
                    !rank.inav_veto_flag &&
                    !isOverseasGated &&
                    rank.context_score >= v12Controls.minEntryScore
                );
                const isDipZoneOnly = Boolean(
                  rank &&
                    !rank.macro_veto_flag &&
                    !rank.inav_veto_flag &&
                    !isOverseasGated &&
                    rank.context_score >= v12Controls.minDipScore &&
                    rank.context_score < v12Controls.minEntryScore
                );

                const themeCluster = getEtfThemeCluster(
                  inst.symbol,
                  inst.underlyingIndex,
                  inst.category
                );
                const themeLabel = formatThemeClusterLabel(themeCluster);
                const isHeld = heldSymbolsSet.has(inst.symbol);
                const isThemeCapped =
                  v12Controls.maxEtfsPerTheme > 0 &&
                  !isHeld &&
                  (heldThemeCounts.get(themeCluster) ?? 0) >= v12Controls.maxEtfsPerTheme;

                return (
                  <React.Fragment key={inst.id}>
                    <tr
                      id={`etf-row-${inst.symbol}`}
                      className={`hover:bg-slate-50/70 ${isExpanded ? 'bg-slate-50' : ''}`}
                    >
                      <td className="py-3 px-4 font-mono text-xs font-semibold tabular-nums text-slate-900">
                        {rank ? `#${rank.rank_order}` : '—'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-slate-900">
                            {inst.symbol}
                          </span>
                          <span className="text-xs text-slate-500">
                            {themeLabel} · {inst.category}
                            {inst.isOverseas ? ' · Overseas' : ''}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 truncate max-w-[260px]">
                          {inst.name}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-900">
                        {isEditing ? (
                          <input
                            type="number"
                            step="0.01"
                            value={editClose}
                            onChange={(e) => setEditClose(e.target.value)}
                            className="w-20 px-2 py-1 text-right border border-slate-300 rounded text-xs font-mono"
                          />
                        ) : (
                          formatINR(inst.closePx)
                        )}
                      </td>

                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-600">
                        {isEditing ? (
                          <input
                            type="number"
                            step="0.01"
                            value={editInav}
                            onChange={(e) => setEditInav(e.target.value)}
                            className="w-20 px-2 py-1 text-right border border-slate-300 rounded text-xs font-mono"
                          />
                        ) : (
                          formatINR(inst.inavPx)
                        )}
                      </td>

                      <td
                        className={`py-3 px-4 text-right font-mono text-xs tabular-nums ${
                          premiumPct > 2.0 ? 'text-amber-700 font-medium' : 'text-slate-600'
                        }`}
                      >
                        {formatPct(premiumPct, 2, true)}
                      </td>

                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                        {isEditing ? (
                          <input
                            type="number"
                            step="0.1"
                            value={editRsi2}
                            onChange={(e) => setEditRsi2(e.target.value)}
                            className="w-16 px-2 py-1 text-right border border-slate-300 rounded text-xs font-mono"
                          />
                        ) : (
                          <div>
                            <div
                              className={
                                inst.sma200 > 0 && inst.closePx > inst.sma200 && inst.rsi2 <= 20
                                  ? 'text-emerald-700 font-semibold'
                                  : inst.rsi2 > 90
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-slate-700'
                              }
                            >
                              RSI2 {inst.rsi2.toFixed(0)}
                              {inst.sma200 > 0 && inst.closePx > inst.sma200 && inst.rsi2 <= 20
                                ? ' · Dip'
                                : inst.rsi2 > 90
                                ? ' · Hot'
                                : ''}
                            </div>
                            <div
                              className={`text-[11px] ${
                                inst.sma200 <= 0
                                  ? 'text-slate-400'
                                  : inst.closePx > inst.sma200
                                  ? 'text-emerald-700'
                                  : 'text-red-700'
                              }`}
                            >
                              {inst.sma200 <= 0
                                ? 'SMA200 n/a'
                                : inst.closePx > inst.sma200
                                ? `>200D (+${(((inst.closePx - inst.sma200) / inst.sma200) * 100).toFixed(1)}%)`
                                : `<200D (${(((inst.closePx - inst.sma200) / inst.sma200) * 100).toFixed(1)}%)`}
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right font-mono text-xs font-semibold tabular-nums text-slate-900">
                        {rank ? rank.context_score.toFixed(1) : '—'}
                      </td>

                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        {!rank ? (
                          rankingProgress ? (
                            <span className="font-mono text-slate-500">
                              {rankingProgress.activeBatchSymbols.includes(inst.symbol)
                                ? 'Scoring now...'
                                : 'Queued'}
                            </span>
                          ) : (
                            <span className="text-slate-400">Unranked</span>
                          )
                        ) : (
                          <div>
                            {rank.macro_veto_flag && (rank.inav_veto_flag || isOverseasGated) ? (
                              <span className="text-red-700 font-medium">Macro + Overseas Veto</span>
                            ) : rank.macro_veto_flag ? (
                              <span className="text-red-700 font-medium">Macro Veto</span>
                            ) : isOverseasGated ? (
                              <span className="text-amber-700 font-medium">RBI Overseas Gate</span>
                            ) : rank.inav_veto_flag ? (
                              <span className="text-amber-700 font-medium">iNAV Cap Veto</span>
                            ) : isTop5Buy ? (
                              <span className="text-emerald-700 font-medium">Top-5 Buy (&ge;{v12Controls.minEntryScore})</span>
                            ) : isBuyQualified ? (
                              <span className="text-slate-800 font-medium">Buy Qualified</span>
                            ) : isDipZoneOnly ? (
                              <span className="text-amber-700 font-medium">Dip-Add Only (&ge;{v12Controls.minDipScore})</span>
                            ) : (
                              <span className="text-slate-500">Below Floor (Park)</span>
                            )}
                            <div
                              className={`text-[11px] font-mono ${
                                isThemeCapped
                                  ? 'text-amber-700'
                                  : isHeld
                                  ? 'text-emerald-700'
                                  : rank.ai_verified === false
                                  ? 'text-amber-700'
                                  : 'text-slate-400'
                              }`}
                            >
                              {isThemeCapped
                                ? `Theme Capped (${themeLabel})`
                                : isHeld
                                ? 'Held · Dip-Add OK'
                                : rank.ai_verified === false
                                ? 'Backfilled'
                                : 'AI Verified'}
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={savingQuote}
                              onClick={() => void commitEdit(inst.id)}
                              className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded"
                              title="Save quote"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="p-1.5 text-slate-500 hover:bg-slate-100 rounded"
                              title="Cancel edit"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => startEdit(inst)}
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded"
                              title="Edit price / iNAV / RSI2"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {rank && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedSymbol(isExpanded ? null : inst.symbol)
                                }
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded"
                                title="Inspect research notes"
                              >
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>

                    {isEditing && (
                      <tr className="bg-slate-50/80">
                        <td colSpan={9} className="px-4 py-2 text-xs text-slate-600">
                          <div className="flex items-center gap-4">
                            <span>SMA 200 (₹):</span>
                            <input
                              type="number"
                              step="0.01"
                              value={editSma200}
                              onChange={(e) => setEditSma200(e.target.value)}
                              className="w-24 px-2 py-1 border border-slate-300 rounded font-mono text-xs bg-white"
                            />
                            <span className="text-slate-500">
                              Updating Close Price immediately recalculates DD3X dip triggers and +6.0% target exits.
                            </span>
                          </div>
                        </td>
                      </tr>
                    )}

                    {isExpanded && rank && (
                      <tr className="bg-slate-50/70">
                        <td colSpan={9} className="px-6 py-4">
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                            <div>
                              <div className="font-semibold text-slate-800 mb-1">
                                Macro Summary
                              </div>
                              <p className="text-slate-600 leading-relaxed">
                                {rank.macro_summary}
                              </p>
                            </div>
                            <div>
                              <div className="font-semibold text-slate-800 mb-1">
                                Micro &amp; Sector Driver
                              </div>
                              <p className="text-slate-600 leading-relaxed">
                                {rank.micro_sector_driver}
                              </p>
                            </div>
                            <div>
                              <div className="font-semibold text-slate-800 mb-1">
                                ETF Structure &amp; Flow Note
                              </div>
                              <p className="text-slate-600 leading-relaxed">
                                {rank.etf_flow_note}
                              </p>
                              {rank.veto_reason && (
                                <p className="mt-2 font-medium text-red-700">
                                  Veto Reason: {rank.veto_reason}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
