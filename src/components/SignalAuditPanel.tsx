import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Globe,
  Layers,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { r2 } from '../lib/math.ts';
import { getEtfThemeCluster } from '../lib/universe.ts';
import {
  DEFAULT_CONTEXTSIX_V12_CONTROLS,
  PROFIT_STRETCH_LABELS,
  type CategoryAuditStat,
  type ContextSixV12Controls,
  type EtfInstrument,
  type EtfSignalRun,
  type LiquidSymbol,
  type RankedETF,
  type SignalAuditReport,
  type TranchePosition,
} from '../types/capitalgrid.ts';

interface Props {
  run: EtfSignalRun;
  instruments: EtfInstrument[];
  controls?: ContextSixV12Controls;
  openPositions?: TranchePosition[];
  liquidSymbol?: LiquidSymbol;
  dipTriggerPct?: number;
  onInspectSymbol?: (symbol: string) => void;
}

function extractDomain(uri: string): string {
  try {
    return new URL(uri).hostname.replace(/^www\./, '');
  } catch {
    return 'web';
  }
}

/**
 * Synthesizes baseline audit stats for older Firestore runs created before auditReport existed,
 * while clearly marking them as legacy runs without full search query logs.
 */
function resolveAuditReport(
  run: EtfSignalRun,
  instruments: EtfInstrument[]
): { report: SignalAuditReport; isLegacy: boolean } {
  if (run.auditReport) {
    return { report: run.auditReport, isLegacy: false };
  }

  const instBySym = new Map(instruments.map((i) => [i.symbol, i]));
  const ranked = run.rankedEtfs;
  const scoresAsc = ranked.map((r) => r.context_score).sort((a, b) => a - b);
  const mid = Math.floor(scoresAsc.length / 2);
  const scoreMedian =
    scoresAsc.length === 0
      ? 0
      : scoresAsc.length % 2 === 1
      ? scoresAsc[mid]
      : r2((scoresAsc[mid - 1] + scoresAsc[mid]) / 2);

  const eligible = ranked.filter((r) => !r.macro_veto_flag && !r.inav_veto_flag);
  const top5 = eligible.slice(0, 5);
  const top5AvgScore =
    top5.length > 0 ? r2(top5.reduce((s, x) => s + x.context_score, 0) / top5.length) : 0;

  const catGroups = new Map<string, RankedETF[]>();
  for (const item of ranked) {
    const cat = instBySym.get(item.symbol)?.category || 'Broad';
    const arr = catGroups.get(cat) ?? [];
    arr.push(item);
    catGroups.set(cat, arr);
  }
  const categoryBreakdown: CategoryAuditStat[] = Array.from(catGroups.entries())
    .map(([category, items]) => ({
      category,
      totalCount: items.length,
      aiScoredCount: items.filter((x) => x.ai_verified !== false).length,
      vetoedCount: items.filter((x) => x.macro_veto_flag || x.inav_veto_flag).length,
      avgScore:
        items.length > 0 ? r2(items.reduce((s, x) => s + x.context_score, 0) / items.length) : 0,
      topSymbol: items[0]?.symbol ?? '',
      topScore: items[0]?.context_score ?? 0,
    }))
    .sort((a, b) => b.avgScore - a.avgScore);

  const searchGrounded =
    !run.geminiModel.toLowerCase().includes('no-search') && run.groundingSources.length > 0;
  const backfilled = ranked.filter((r) => r.ai_verified === false);

  return {
    isLegacy: true,
    report: {
      requestedDate: run.runDate,
      effectiveTradeDate: run.runDate,
      isMarketClosed: false,
      closureReason: '',
      searchGrounded,
      passesExecuted: 1,
      submittedCount: ranked.length,
      aiScoredCount: ranked.length - backfilled.length,
      backfilledCount: backfilled.length,
      backfilledSymbols: backfilled.map((b) => b.symbol),
      macroVetoCount: ranked.filter((r) => r.macro_veto_flag).length,
      inavVetoCount: ranked.filter((r) => r.inav_veto_flag).length,
      eligibleCount: eligible.length,
      uniqueScoreCount: new Set(ranked.map((r) => r.context_score)).size,
      scoreMin: scoresAsc[0] ?? 0,
      scoreMax: scoresAsc[scoresAsc.length - 1] ?? 0,
      scoreMedian,
      top5AvgScore,
      groundedClaimsCount: 0,
      searchQueries: [],
      newsCatalysts: [],
      top5SelectionThesis: `Top 5 eligible picks (${top5.map((x) => x.symbol).join(', ')}) averaged ${top5AvgScore.toFixed(1)} vs universe median ${scoreMedian.toFixed(1)}. Re-run ranking to record full search queries and news catalysts.`,
      categoryBreakdown,
      universeHash: 'legacy-run',
      latencyMs: 0,
      evaluatedAtIso: run.createdAtMs ? new Date(run.createdAtMs).toISOString() : '',
    },
  };
}

export const SignalAuditPanel: React.FC<Props> = ({
  run,
  instruments,
  controls = DEFAULT_CONTEXTSIX_V12_CONTROLS,
  openPositions = [],
  liquidSymbol = 'LIQUIDBEES',
  dipTriggerPct = 5.0,
  onInspectSymbol,
}) => {
  const [hoveredSymbol, setHoveredSymbol] = useState<string | null>(null);

  const { report, isLegacy } = useMemo(
    () => resolveAuditReport(run, instruments),
    [run, instruments]
  );

  const instBySym = useMemo(
    () => new Map(instruments.map((i) => [i.symbol, i])),
    [instruments]
  );

  // ContextSix v1.2 Real-Time Compliance Audit against active controls
  const v12Audit = useMemo(() => {
    const isOverseasBlocked = (item: RankedETF) =>
      Boolean(controls.excludeOverseas && instBySym.get(item.symbol)?.isOverseas);

    const macroVetoed: RankedETF[] = [];
    const overseasOrInavVetoed: RankedETF[] = [];
    const buyQualified: RankedETF[] = [];
    const dipZoneOnly: RankedETF[] = [];
    const belowFloor: RankedETF[] = [];

    for (const item of run.rankedEtfs) {
      const ovBlocked = isOverseasBlocked(item);
      if (item.macro_veto_flag) {
        macroVetoed.push(item);
        continue;
      }
      if (item.inav_veto_flag || ovBlocked) {
        overseasOrInavVetoed.push(item);
        continue;
      }
      if (item.context_score >= controls.minEntryScore) {
        buyQualified.push(item);
      } else if (item.context_score >= controls.minDipScore) {
        dipZoneOnly.push(item);
      } else {
        belowFloor.push(item);
      }
    }

    const goldTickers = run.rankedEtfs.filter((r) => {
      const s = r.symbol.toUpperCase();
      return s.includes('GOLD') || s.includes('SILVER');
    });
    const goldMacroVetoed = goldTickers.filter((r) => r.macro_veto_flag);

    const top5BuyQualified = buyQualified.slice(0, 5);
    const top5BuyAvg =
      top5BuyQualified.length > 0
        ? r2(top5BuyQualified.reduce((s, x) => s + x.context_score, 0) / top5BuyQualified.length)
        : 0;

    // Verified 4-Rule Technical Audit (200-SMA Uptrend, RSI-14 Peak Brake, RSI-2 Red-Day Dip)
    let withSma200Count = 0;
    let aboveSma200Count = 0;
    let uptrendRedDipCount = 0;
    let stretchedRsiCount = 0;

    for (const item of run.rankedEtfs) {
      const inst = instBySym.get(item.symbol);
      if (inst && inst.sma200 > 0) {
        withSma200Count++;
        const isUp = inst.closePx > inst.sma200;
        if (isUp) {
          aboveSma200Count++;
          if (inst.rsi2 <= 20 && !item.macro_veto_flag) {
            uptrendRedDipCount++;
          }
        }
      }
      const rsi14Match = item.etf_flow_note?.match(/RSI\s*14[:\s]*([0-9]+(?:\.[0-9]+)?)/i);
      const parsedRsi14 = rsi14Match ? Number(rsi14Match[1]) : null;
      const hitRsi14Cap =
        controls.maxRsi14 > 0 && parsedRsi14 !== null && parsedRsi14 > controls.maxRsi14;
      if (hitRsi14Cap || (inst && inst.rsi2 > 90)) {
        stretchedRsiCount++;
      }
    }

    const top5AboveSma200Count = top5BuyQualified.filter((item) => {
      const inst = instBySym.get(item.symbol);
      return inst ? inst.sma200 <= 0 || inst.closePx > inst.sma200 : true;
    }).length;

    const top5DistinctThemes = new Set(
      top5BuyQualified.map((item) => {
        const inst = instBySym.get(item.symbol);
        return getEtfThemeCluster(item.symbol, inst?.underlyingIndex, inst?.category);
      })
    ).size;

    const buyPoolDistinctThemes = new Set(
      buyQualified.map((item) => {
        const inst = instBySym.get(item.symbol);
        return getEtfThemeCluster(item.symbol, inst?.underlyingIndex, inst?.category);
      })
    ).size;

    const heldDistinctThemes = new Set(
      openPositions
        .filter((p) => p.status === 'OPEN')
        .map((p) => {
          const inst = instBySym.get(p.symbol);
          return getEtfThemeCluster(p.symbol, inst?.underlyingIndex, inst?.category);
        })
    ).size;

    const eliteStretchCandidatesCount = buyQualified.filter((item) => {
      const inst = instBySym.get(item.symbol);
      const above200 = inst ? inst.sma200 <= 0 || inst.closePx > inst.sma200 : true;
      return item.context_score >= 68 && above200;
    }).length;

    return {
      isOverseasBlocked,
      macroVetoed,
      overseasOrInavVetoed,
      buyQualified,
      dipZoneOnly,
      belowFloor,
      goldTickers,
      goldMacroVetoed,
      top5BuyQualified,
      top5BuyAvg,
      withSma200Count,
      aboveSma200Count,
      top5AboveSma200Count,
      uptrendRedDipCount,
      stretchedRsiCount,
      top5DistinctThemes,
      buyPoolDistinctThemes,
      heldDistinctThemes,
      eliteStretchCandidatesCount,
      smartParkingTriggered: top5BuyQualified.length === 0,
    };
  }, [run.rankedEtfs, controls, instBySym, openPositions]);

  const coveragePct =
    report.submittedCount > 0
      ? Math.round((report.aiScoredCount / report.submittedCount) * 100)
      : 0;
  const isFullAiCoverage =
    report.submittedCount > 0 &&
    report.aiScoredCount === report.submittedCount &&
    report.backfilledCount === 0;
  const isLiveNewsVerified = report.searchGrounded && run.groundingSources.length > 0;

  const top5Eligible = v12Audit.top5BuyQualified;
  const top5Set = useMemo(() => new Set(top5Eligible.map((t) => t.symbol)), [top5Eligible]);

  const hoveredItem = useMemo(
    () =>
      hoveredSymbol
        ? run.rankedEtfs.find((r) => r.symbol === hoveredSymbol) ?? null
        : top5Eligible[0] ?? run.rankedEtfs[0] ?? null,
    [hoveredSymbol, run.rankedEtfs, top5Eligible]
  );

  const effectiveTop5Avg = top5Eligible.length > 0 ? v12Audit.top5BuyAvg : report.top5AvgScore;
  const scoreGapVsMedian = r2(effectiveTop5Avg - report.scoreMedian);

  const handleDownloadAudit = () => {
    const payload = {
      audit_version: 'ContextSix-v1.2-Audit',
      run_id: run.id,
      run_date: run.runDate,
      gemini_model: run.geminiModel,
      macro_regime_headline: run.macroRegimeHeadline,
      v12_controls_applied: controls,
      v12_compliance_summary: {
        buy_qualified_count: v12Audit.buyQualified.length,
        dip_zone_only_count: v12Audit.dipZoneOnly.length,
        below_floor_park_count: v12Audit.belowFloor.length,
        macro_veto_count: v12Audit.macroVetoed.length,
        overseas_or_inav_gated_count: v12Audit.overseasOrInavVetoed.length,
        uptrend_above_sma200_count: v12Audit.aboveSma200Count,
        top5_above_sma200_count: v12Audit.top5AboveSma200Count,
        uptrend_red_dip_rsi2_count: v12Audit.uptrendRedDipCount,
        stretched_rsi_flagged_count: v12Audit.stretchedRsiCount,
        max_rsi14_peak_brake: controls.maxRsi14,
        profit_stretch_mode: controls.profitStretchMode,
        max_etfs_per_theme: controls.maxEtfsPerTheme,
        top5_distinct_themes: v12Audit.top5DistinctThemes,
        held_distinct_themes: v12Audit.heldDistinctThemes,
        elite_stretch_candidates_count: v12Audit.eliteStretchCandidatesCount,
        smart_parking_triggered: v12Audit.smartParkingTriggered,
        macro_veto_symbols: v12Audit.macroVetoed.map((x) => x.symbol),
        overseas_or_inav_symbols: v12Audit.overseasOrInavVetoed.map((x) => x.symbol),
      },
      audit_report: report,
      grounding_sources: run.groundingSources,
      top5_buy_qualified: top5Eligible,
      full_universe_rankings: run.rankedEtfs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `contextsix-v12-audit-${run.runDate}-${report.universeHash}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const verdictTone =
    isFullAiCoverage && isLiveNewsVerified
      ? 'emerald'
      : isFullAiCoverage
      ? 'amber'
      : 'red';

  return (
    <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      {/* Top Verification Status Bar */}
      <div
        className={`px-5 py-4 border-b flex flex-col md:flex-row md:items-center md:justify-between gap-3 ${
          verdictTone === 'emerald'
            ? 'bg-emerald-50/70 border-emerald-200'
            : verdictTone === 'amber'
            ? 'bg-amber-50/70 border-amber-200'
            : 'bg-red-50/70 border-red-200'
        }`}
      >
        <div className="flex items-start gap-3">
          {verdictTone === 'emerald' ? (
            <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          ) : verdictTone === 'amber' ? (
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
          )}
          <div>
            <div className="text-sm font-semibold text-slate-900">
              {verdictTone === 'emerald'
                ? `AI Research Audit Passed · ${report.aiScoredCount}/${report.submittedCount} ETFs Verified with Live Google Search News`
                : verdictTone === 'amber'
                ? `Full-Universe AI Audit (${report.aiScoredCount}/${report.submittedCount} ETFs Scored) · Live Web News Unavailable`
                : `Partial AI Coverage Audit (${report.aiScoredCount}/${report.submittedCount} AI-Scored · ${report.backfilledCount} Backfilled)`}
            </div>
            <p className="mt-0.5 text-xs text-slate-700">
              {verdictTone === 'emerald'
                ? `Gemini executed ${report.searchQueries.length} live web searches across ${run.groundingSources.length} news sources and individually scored every ticker in ${report.passesExecuted} pass${report.passesExecuted > 1 ? 'es' : ''}.`
                : verdictTone === 'amber'
                ? `Every submitted ETF was individually scored by Gemini (${report.uniqueScoreCount} distinct scores), but Google Search grounding did not return live articles (quota fallback or legacy run).`
                : `Omitted tickers were explicitly flagged as backfilled instead of hidden: ${report.backfilledSymbols.join(', ')}.`}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleDownloadAudit}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Export Audit JSON
        </button>
      </div>

      <div className="p-5 space-y-6">
        {/* 4-Column Verification Funnel Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="border border-slate-200 rounded-md p-4 bg-slate-50/40">
            <div className="text-xs font-medium text-slate-500">1. Universe Coverage</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                {report.aiScoredCount}/{report.submittedCount}
              </span>
              <span
                className={`text-xs font-mono font-medium ${
                  isFullAiCoverage ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {coveragePct}% AI-Scored
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
              <div
                className={`h-full ${isFullAiCoverage ? 'bg-emerald-600' : 'bg-amber-600'}`}
                style={{ width: `${Math.min(100, coveragePct)}%` }}
              />
            </div>
            <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
              {report.passesExecuted} AI pass{report.passesExecuted > 1 ? 'es' : ''} · {report.backfilledCount} backfilled
            </div>
          </div>

          <div className="border border-slate-200 rounded-md p-4 bg-slate-50/40">
            <div className="text-xs font-medium text-slate-500">2. News &amp; Web Grounding</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                {run.groundingSources.length}
              </span>
              <span
                className={`text-xs font-medium ${
                  isLiveNewsVerified ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {isLiveNewsVerified ? 'Live Articles Read' : 'No Live Articles'}
              </span>
            </div>
            <div className="mt-2 text-xs text-slate-600 font-mono tabular-nums">
              {report.searchQueries.length} Search Queries · {report.groundedClaimsCount} Grounded Claims
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {report.newsCatalysts.length > 0
                ? `${report.newsCatalysts.length} macro/sector catalysts logged`
                : 'No live search metadata attached'}
            </div>
          </div>

          <div className="border border-slate-200 rounded-md p-4 bg-slate-50/40">
            <div className="text-xs font-medium text-slate-500">3. v1.2 Veto &amp; Floor Gate</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                {v12Audit.buyQualified.length}
              </span>
              <span className="text-xs text-slate-600">
                Buy-Qualified (&ge;{controls.minEntryScore})
              </span>
            </div>
            <div className="mt-2 text-xs font-mono tabular-nums text-slate-600">
              <span className="text-red-700">{v12Audit.macroVetoed.length} Macro</span>
              {' · '}
              <span className="text-amber-700">{v12Audit.overseasOrInavVetoed.length} Overseas/iNAV</span>
              {' · '}
              <span>{v12Audit.dipZoneOnly.length} Dip-Only</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {v12Audit.belowFloor.length} below {controls.minDipScore} floor (park zone)
            </div>
          </div>

          <div className="border border-slate-200 rounded-md p-4 bg-slate-50/40">
            <div className="text-xs font-medium text-slate-500">4. Top-5 Conviction Spread</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                className={`text-xl font-semibold font-mono tabular-nums ${
                  v12Audit.smartParkingTriggered ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {v12Audit.smartParkingTriggered ? 'PARK' : effectiveTop5Avg.toFixed(1)}
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-600">
                vs {report.scoreMedian.toFixed(1)} median ({scoreGapVsMedian >= 0 ? '+' : ''}
                {scoreGapVsMedian.toFixed(1)})
              </span>
            </div>
            <div className="mt-2 text-xs text-slate-600 font-mono tabular-nums">
              Range {report.scoreMin.toFixed(1)}–{report.scoreMax.toFixed(1)} · {report.uniqueScoreCount} unique scores
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {v12Audit.smartParkingTriggered
                ? `No ETF >= ${controls.minEntryScore} — park in ${liquidSymbol}`
                : 'Proves non-flat scoring across universe'}
            </div>
          </div>
        </div>

        {/* ContextSix v1.2+ Active Controls & Compliance Audit Strip */}
        <div className="border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-slate-900">
              ContextSix v1.2+ Controls, Theme Cap &amp; Profit-Stretch Compliance Audit
            </h4>
            <span className="text-[11px] font-mono text-slate-500">
              Live rules synchronized with ContextSix-ETF selection, DD3X-PARKING &amp; Simulation
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 text-xs">
            <div className="p-3.5 space-y-1 border-b border-slate-100 sm:border-r">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-700">Score Floors (Buy / Dip)</span>
                <span className="font-mono font-semibold text-slate-900">
                  &ge;{controls.minEntryScore} / &ge;{controls.minDipScore}
                </span>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-600">
                {v12Audit.buyQualified.length} fresh buy · {v12Audit.dipZoneOnly.length} dip-add · {v12Audit.belowFloor.length} parked
              </div>
            </div>

            <div className="p-3.5 space-y-1 border-b border-slate-100 lg:border-r">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-700">Uptrend &amp; Red-Dip Entry</span>
                <span className="font-mono font-semibold text-emerald-700">
                  {controls.requireUptrendSma200 ? '>200D ON' : '200D FLEX'}
                </span>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-600">
                {v12Audit.top5AboveSma200Count}/{v12Audit.top5BuyQualified.length} Top-5 &gt;200D · {v12Audit.uptrendRedDipCount} prime RSI2&le;20 dips
              </div>
            </div>

            <div className="p-3.5 space-y-1 border-b border-slate-100 sm:border-r lg:border-r-0">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-700">RSI-14 Brake &amp; Macro Veto</span>
                <span className="font-mono font-semibold text-slate-900">
                  {controls.maxRsi14 > 0 ? `RSI14 ≤${controls.maxRsi14}` : 'RSI14 OFF'}
                </span>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-600">
                {v12Audit.macroVetoed.length} macro
                {v12Audit.goldTickers.length > 0
                  ? ` (${v12Audit.goldMacroVetoed.length}/${v12Audit.goldTickers.length} gold)`
                  : ''}{' '}
                · {v12Audit.stretchedRsiCount} hot · {v12Audit.overseasOrInavVetoed.length} ov/iNAV
              </div>
            </div>

            <div className="p-3.5 space-y-1 border-b sm:border-b-0 lg:border-r border-slate-100">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-700">Liquidity, Parking &amp; Limit</span>
                <span
                  className={`font-mono font-semibold ${
                    v12Audit.smartParkingTriggered ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {v12Audit.smartParkingTriggered
                    ? `PARK → ${liquidSymbol}`
                    : controls.allowParkedMultiDip
                    ? 'SMART PARK'
                    : 'REVISIT ON'}
                </span>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-600">
                &ge;₹{controls.minTurnoverCr.toFixed(1)}Cr · Dip -{dipTriggerPct.toFixed(1)}% ·{' '}
                {controls.useIntradayLimitFill ? '₹0.05 Limit' : 'Close-Only'}
              </div>
            </div>

            <div className="p-3.5 space-y-1 border-b sm:border-b-0 sm:border-r border-slate-100">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-700">Theme / Sector Cluster Cap</span>
                <span className="font-mono font-semibold text-slate-900">
                  {controls.maxEtfsPerTheme > 0 ? `MAX ${controls.maxEtfsPerTheme}/THEME` : 'OFF'}
                </span>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-600">
                {v12Audit.top5DistinctThemes} Top-5 themes · {v12Audit.buyPoolDistinctThemes} qualified · {v12Audit.heldDistinctThemes} held · Dip-adds OK
              </div>
            </div>

            <div className="p-3.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-700">Elite Profit-Stretch Exit</span>
                <span
                  className={`font-mono font-semibold ${
                    controls.profitStretchMode === 'FIXED_TARGET'
                      ? 'text-slate-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {PROFIT_STRETCH_LABELS[controls.profitStretchMode]}
                </span>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-600">
                {controls.profitStretchMode === 'FIXED_TARGET'
                  ? 'Books immediately at +6.0% target'
                  : `${v12Audit.eliteStretchCandidatesCount} elite ≥68 pts · Floor +5.5%→+6% · Trail SMA10`}
              </div>
            </div>
          </div>
        </div>

        {/* Visual Representation: Full-Universe Score Curve (#1 to #N) */}
        <div className="border border-slate-200 rounded-md p-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-3">
            <div>
              <h4 className="text-xs font-semibold text-slate-900">
                Full-Universe Score Distribution (#1 to #{run.rankedEtfs.length})
              </h4>
              <p className="text-xs text-slate-500">
                Every bar is one ETF ranked by ContextSix v1.2 score vs the {controls.minEntryScore} Buy Floor. Hover or click any bar to inspect.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
                Top-5 Buy (&ge;{controls.minEntryScore})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-600 inline-block" />
                Buy #6+
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 inline-block" />
                Dip Zone ({controls.minDipScore}–{Math.max(controls.minDipScore, controls.minEntryScore - 1)})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 inline-block" />
                Park (&lt;{controls.minDipScore})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-red-500 inline-block" />
                Vetoed / Overseas
              </span>
            </div>
          </div>

          {/* Interactive Inspection Readout */}
          {hoveredItem && (
            <div className="mb-3 px-3 py-2 bg-slate-50 border border-slate-200 rounded text-xs flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-semibold text-slate-900">
                  #{hoveredItem.rank_order} {hoveredItem.symbol}
                </span>
                <span className="text-slate-400">·</span>
                <span className="font-mono font-semibold text-slate-900">
                  Score {hoveredItem.context_score.toFixed(1)}
                </span>
                <span className="text-slate-400">·</span>
                <span className="text-slate-600">
                  {instBySym.get(hoveredItem.symbol)?.category ?? 'ETF'}
                </span>
                <span className="text-slate-400">·</span>
                <span
                  className={
                    hoveredItem.macro_veto_flag ||
                    hoveredItem.inav_veto_flag ||
                    v12Audit.isOverseasBlocked(hoveredItem)
                      ? 'text-red-700 font-medium'
                      : top5Set.has(hoveredItem.symbol)
                      ? 'text-emerald-700 font-medium'
                      : hoveredItem.context_score >= controls.minEntryScore
                      ? 'text-slate-900 font-medium'
                      : hoveredItem.context_score >= controls.minDipScore
                      ? 'text-amber-700 font-medium'
                      : 'text-slate-500'
                  }
                >
                  {hoveredItem.macro_veto_flag
                    ? 'Macro Veto'
                    : v12Audit.isOverseasBlocked(hoveredItem)
                    ? 'RBI Overseas Gate'
                    : hoveredItem.inav_veto_flag
                    ? 'iNAV Veto'
                    : top5Set.has(hoveredItem.symbol)
                    ? 'Top-5 Buy Qualified'
                    : hoveredItem.context_score >= controls.minEntryScore
                    ? 'Buy Qualified'
                    : hoveredItem.context_score >= controls.minDipScore
                    ? 'Dip-Add Zone Only'
                    : 'Below Floor (Park)'}
                </span>
              </div>
              <span className="text-slate-600 truncate max-w-xl">
                {hoveredItem.micro_sector_driver || hoveredItem.macro_summary}
              </span>
            </div>
          )}

          {/* Responsive Bar Spark-Chart */}
          <div className="relative h-32 pt-2 pb-1 flex items-end gap-[2px] border-b border-slate-200">
            {/* Active v1.2 Buy Floor Reference Line */}
            {controls.minEntryScore > 0 && (
              <div
                className="absolute left-0 right-0 border-t border-dashed border-emerald-600 pointer-events-none z-10"
                style={{ bottom: `${Math.max(4, Math.min(96, controls.minEntryScore))}%` }}
              >
                <span className="absolute left-0 -top-4 text-[10px] font-mono text-emerald-700 bg-white/90 px-1">
                  Buy Floor {controls.minEntryScore}
                </span>
              </div>
            )}

            {/* Median Reference Line */}
            <div
              className="absolute left-0 right-0 border-t border-dashed border-slate-400 pointer-events-none z-10"
              style={{ bottom: `${Math.max(4, Math.min(96, report.scoreMedian))}%` }}
            >
              <span className="absolute right-0 -top-4 text-[10px] font-mono text-slate-500 bg-white/90 px-1">
                Median {report.scoreMedian.toFixed(1)}
              </span>
            </div>

            {run.rankedEtfs.map((item) => {
              const isVeto =
                item.macro_veto_flag ||
                item.inav_veto_flag ||
                v12Audit.isOverseasBlocked(item);
              const isTop5 = top5Set.has(item.symbol);
              const isBuy = !isVeto && item.context_score >= controls.minEntryScore;
              const isDip =
                !isVeto &&
                item.context_score >= controls.minDipScore &&
                item.context_score < controls.minEntryScore;
              const isSelected = hoveredItem?.symbol === item.symbol;
              const heightPct = Math.max(4, Math.min(100, item.context_score));
              const barColor = isVeto
                ? isSelected
                  ? 'bg-red-600'
                  : 'bg-red-400'
                : isTop5
                ? isSelected
                  ? 'bg-emerald-700'
                  : 'bg-emerald-600'
                : isBuy
                ? isSelected
                  ? 'bg-slate-900'
                  : 'bg-slate-600'
                : isDip
                ? isSelected
                  ? 'bg-amber-600'
                  : 'bg-amber-400'
                : isSelected
                ? 'bg-slate-500'
                : 'bg-slate-300 hover:bg-slate-400';

              return (
                <button
                  key={item.symbol}
                  type="button"
                  onMouseEnter={() => setHoveredSymbol(item.symbol)}
                  onFocus={() => setHoveredSymbol(item.symbol)}
                  onClick={() => onInspectSymbol?.(item.symbol)}
                  title={`#${item.rank_order} ${item.symbol}: ${item.context_score.toFixed(1)}`}
                  className="flex-1 h-full flex items-end group focus:outline-none min-w-[3px]"
                >
                  <span
                    className={`w-full rounded-t-[1px] transition-colors ${barColor}`}
                    style={{ height: `${heightPct}%` }}
                  />
                </button>
              );
            })}
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono text-slate-500">
            <span>Rank #1 ({run.rankedEtfs[0]?.symbol ?? '—'})</span>
            <span>Median Rank #{Math.ceil(run.rankedEtfs.length / 2)}</span>
            <span>Rank #{run.rankedEtfs.length} ({run.rankedEtfs[run.rankedEtfs.length - 1]?.symbol ?? '—'})</span>
          </div>
        </div>

        {/* Two-Column Evidence Grid: Category Coverage + Top-5 Justification & News Catalysts */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Category Coverage Matrix */}
          <div className="lg:col-span-6 border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center gap-2">
              <Layers className="w-3.5 h-3.5 text-slate-600" />
              <h4 className="text-xs font-semibold text-slate-900">
                Category-by-Category Coverage Audit
              </h4>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 px-3 font-medium">Category</th>
                    <th className="py-2 px-3 font-medium text-right">Checked</th>
                    <th className="py-2 px-3 font-medium text-right">Vetoed</th>
                    <th className="py-2 px-3 font-medium text-right">Avg Score</th>
                    <th className="py-2 px-3 font-medium">Category Leader</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.categoryBreakdown.map((cat) => {
                    const catFull = cat.aiScoredCount === cat.totalCount;
                    return (
                      <tr key={cat.category} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-medium text-slate-900">{cat.category}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          <span className={catFull ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                            {cat.aiScoredCount}/{cat.totalCount}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                          {cat.vetoedCount}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                          {cat.avgScore.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-800 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onInspectSymbol?.(cat.topSymbol)}
                            className="hover:underline font-semibold text-slate-900"
                          >
                            {cat.topSymbol}
                          </button>{' '}
                          <span className="text-slate-500">({cat.topScore.toFixed(1)})</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right: Top-5 Selection Justification & News Catalysts Checked */}
          <div className="lg:col-span-6 border border-slate-200 rounded-md p-4 space-y-4">
            <div>
              <h4 className="text-xs font-semibold text-slate-900">
                Why the Top 5 Beat the Remaining {Math.max(0, report.submittedCount - 5)} ETFs
              </h4>
              <p className="mt-1.5 text-xs text-slate-700 leading-relaxed">
                {report.top5SelectionThesis}
              </p>
              {top5Eligible.length === 0 ? (
                <div className="mt-3 p-3 rounded border border-amber-200 bg-amber-50/60 text-xs text-amber-900">
                  <div className="font-semibold">
                    Smart Cash Parking Triggered → {liquidSymbol}
                  </div>
                  <div className="mt-0.5 text-amber-800">
                    Zero non-vetoed ETFs cleared the active v1.2 Buy Floor (&ge;{controls.minEntryScore}). Daily tranche parks in {liquidSymbol} as dry powder for future multi-dip deployment.
                  </div>
                </div>
              ) : (
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-5 gap-2">
                  {top5Eligible.map((item) => (
                    <button
                      key={item.symbol}
                      type="button"
                      onClick={() => onInspectSymbol?.(item.symbol)}
                      className="text-left p-2 rounded border border-emerald-200 bg-emerald-50/50 hover:bg-emerald-50 transition-colors"
                    >
                      <div className="text-[11px] font-mono text-emerald-700">#{item.rank_order}</div>
                      <div className="text-xs font-mono font-semibold text-slate-900 truncate">
                        {item.symbol}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-600">
                        {item.context_score.toFixed(1)} pts
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {report.newsCatalysts.length > 0 && (
              <div className="pt-3 border-t border-slate-100">
                <h4 className="text-xs font-semibold text-slate-900 mb-2">
                  Macro &amp; Sector News Catalysts Checked ({report.effectiveTradeDate})
                </h4>
                <ul className="space-y-1.5 text-xs text-slate-700">
                  {report.newsCatalysts.map((cat, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{cat}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>

        {/* Verifiable Google Search Queries & News Sources Read */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Search Queries Executed */}
          <div className="lg:col-span-5 border border-slate-200 rounded-md p-4">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5 text-slate-600" />
                <h4 className="text-xs font-semibold text-slate-900">
                  Google Search Queries Issued ({report.searchQueries.length})
                </h4>
              </div>
            </div>

            {report.searchQueries.length === 0 ? (
              <p className="text-xs text-slate-500 leading-relaxed">
                {report.searchGrounded
                  ? 'Google Search grounding was enabled, but the API did not return explicit query strings for this run.'
                  : 'No live Google Search queries were executed because Search grounding hit quota fallback. Attach a billing-enabled API key in Settings > Secrets for live search verification.'}
              </p>
            ) : (
              <ol className="space-y-1.5 text-xs font-mono text-slate-700 list-decimal list-inside">
                {report.searchQueries.map((q, idx) => (
                  <li key={`${q}-${idx}`} className="leading-snug">
                    {q}
                  </li>
                ))}
              </ol>
            )}
          </div>

          {/* News Articles Read */}
          <div className="lg:col-span-7 border border-slate-200 rounded-md p-4">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-slate-600" />
                <h4 className="text-xs font-semibold text-slate-900">
                  Verified News &amp; Market Sources Read ({run.groundingSources.length})
                </h4>
              </div>
            </div>

            {run.groundingSources.length === 0 ? (
              <p className="text-xs text-slate-500 leading-relaxed">
                No clickable web citations were returned for this run. When live Google Search grounding is active, every news article and exchange reference read by Gemini appears here with direct source links.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {run.groundingSources.map((src, idx) => (
                  <a
                    key={`${src.uri}-${idx}`}
                    href={src.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-start justify-between gap-2 p-2.5 rounded border border-slate-200 hover:border-slate-400 hover:bg-slate-50 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-900 truncate">
                        {src.title}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                        {extractDomain(src.uri)}
                      </div>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Cryptographic Snapshot & Execution Metadata Footer */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
          <div>
            Snapshot SHA-256: <span className="text-slate-700">{report.universeHash}</span> · Session{' '}
            <span className="text-slate-700">{report.effectiveTradeDate}</span> · Model{' '}
            <span className="text-slate-700">{run.geminiModel}</span>
          </div>
          <div>
            {report.latencyMs > 0 ? `Latency ${(report.latencyMs / 1000).toFixed(1)}s · ` : ''}
            {report.evaluatedAtIso ? `Logged ${report.evaluatedAtIso.replace('T', ' ').slice(0, 19)} UTC` : ''}
            {isLegacy ? ' · Legacy run (re-run for full audit metadata)' : ''}
          </div>
        </div>
      </div>
    </section>
  );
};
