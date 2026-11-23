import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BellRing,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  MessageSquareText,
  Newspaper,
  PauseCircle,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  calculateExitWaterfall,
  computeIntradaySellTriggerPlan,
  evaluateLiveLotStretchGuidance,
  formatINR,
  formatPct,
  r2,
  type IntradaySellTriggerPlan,
  type LiveLotStretchGuidance,
} from '../lib/math.ts';
import type { IstMarketClockStatus, TradeDateResolution } from '../lib/nseCalendar.ts';
import { isSignalRunCurrentForModel, isSignalRunV14 } from '../lib/signalAudit.ts';
import { formatThemeClusterLabel, getEtfThemeCluster } from '../lib/universe.ts';
import {
  PROFIT_STRETCH_LABELS,
  type AllocationDecision,
  type ContextSixV12Controls,
  type EtfInstrument,
  type EtfSignalRun,
  type FundMetrics,
  type FundWorkspace,
  type HoldingCommentary,
  type HoldingVerdict,
  type NewsAuditRun,
  type PositionNewsGuidance,
  type RankedETF,
  type RankingProgress,
  type TranchePosition,
} from '../types/capitalgrid.ts';
import { LiveRankingProgressCard } from './LiveRankingProgressCard.tsx';

interface Props {
  fund: FundWorkspace;
  metrics: FundMetrics;
  instruments: EtfInstrument[];
  latestRun: EtfSignalRun | null;
  effectiveRankedEtfs: RankedETF[];
  decision: AllocationDecision | null;
  openPositions: TranchePosition[];
  tradeDateInfo: TradeDateResolution;
  clockStatus: IstMarketClockStatus;
  latestNewsAudit: NewsAuditRun | null;
  holdingCommentaries: HoldingCommentary[];
  pickupTimeIst: string;
  briefingTimeIst: string;
  isEffectiveRunOutdated: boolean;
  v12Controls: ContextSixV12Controls;
  busyAction: string | null;
  rankingProgress: RankingProgress | null;
  onCancelRanking: () => void;
  onRefreshRanking: () => void;
  onRunPreMarketNews: () => void;
  onRunMorningBriefing: () => void;
  onExecuteDecision: () => void;
  onRecordCustomBuy: (
    symbol: string,
    entryPx: number,
    units: number,
    rule: 'P1_DIP_3PCT' | 'P2_TOP5_NEW' | 'P3_TOP5_REVISIT' | 'MANUAL_BUY',
    entryDate?: string
  ) => Promise<void>;
  onCloseLot: (position: TranchePosition, exitPx: number) => void;
  onSweepExits: () => void;
  onNavigate: (
    tab:
      | 'daily'
      | 'news'
      | 'overview'
      | 'selection'
      | 'allocation'
      | 'simulation'
      | 'ledger'
      | 'partners'
      | 'docs'
  ) => void;
}

interface EvaluatedOpenLot {
  position: TranchePosition;
  livePx: number;
  liveVal: number;
  pnlPct: number;
  unrealizedPnl: number;
  estNetProfitPostTax: number;
  guidance: LiveLotStretchGuidance;
  newsGuidance: PositionNewsGuidance | null;
  triggerPlan: IntradaySellTriggerPlan;
  themeLabel: string;
  isDipZone: boolean;
  ranked: RankedETF | null;
}

function translateBuyRuleHeadline(rule: AllocationDecision['rule']): string {
  switch (rule) {
    case 'P1_DIP_3PCT':
      return 'Dip-add on an ETF you already hold (down enough to average lower)';
    case 'P2_TOP5_NEW':
      return 'Best new uptrend ETF opportunity today';
    case 'P3_TOP5_REVISIT':
      return 'Adding a tranche to a top-ranked ETF already in your portfolio';
    case 'PARK_LIQUIDBEES':
    case 'PARK_LIQUIDCASE':
    default:
      return 'Keep cash safely parked in liquid ETF';
  }
}

function formatHoldingVerdictLabel(verdict: HoldingVerdict): {
  label: string;
  colorClass: string;
} {
  switch (verdict) {
    case 'SELL_NOW':
      return { label: 'Book Profit Now', colorClass: 'text-emerald-700' };
    case 'STRETCH_WITH_FLOOR':
      return { label: 'Stretch Above +6% (Floor Protected)', colorClass: 'text-indigo-700' };
    case 'READY_INTRADAY_TRIGGER':
      return { label: 'Set Intraday Sell Trigger', colorClass: 'text-indigo-700' };
    case 'HOLD_DIP_OPPORTUNITY':
      return { label: 'Hold / Dip-Add Watch', colorClass: 'text-amber-800' };
    case 'HOLD_WAIT':
    default:
      return { label: 'Hold Toward Target', colorClass: 'text-slate-700' };
  }
}

function calcDaysBetweenIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

export const DailyUpdateView: React.FC<Props> = ({
  fund,
  metrics,
  instruments,
  latestRun,
  effectiveRankedEtfs,
  decision,
  openPositions,
  tradeDateInfo,
  clockStatus,
  latestNewsAudit,
  holdingCommentaries,
  pickupTimeIst,
  briefingTimeIst,
  isEffectiveRunOutdated,
  v12Controls,
  busyAction,
  rankingProgress,
  onCancelRanking,
  onRefreshRanking,
  onRunPreMarketNews,
  onRunMorningBriefing,
  onExecuteDecision,
  onRecordCustomBuy,
  onCloseLot,
  onSweepExits,
  onNavigate,
}) => {
  const triggerStorageKey = `capitalgrid_gtt_placed_${fund.id}_${clockStatus.istDate}`;
  const [placedTriggers, setPlacedTriggers] = useState<Record<string, boolean>>(() => {
    try {
      const raw = window.localStorage.getItem(triggerStorageKey);
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });
  const [expandedHistorySymbol, setExpandedHistorySymbol] = useState<string | null>(null);

  // Collapsible "Log Actual Broker Fill" form state (lets user record exact broker avg price & qty)
  const [showBrokerFillForm, setShowBrokerFillForm] = useState(false);
  const [fillSymbol, setFillSymbol] = useState('');
  const [fillUnits, setFillUnits] = useState('');
  const [fillAvgPx, setFillAvgPx] = useState('');
  const [fillDate, setFillDate] = useState(clockStatus.istDate);
  const [fillRule, setFillRule] = useState<'P1_DIP_3PCT' | 'P2_TOP5_NEW' | 'P3_TOP5_REVISIT' | 'MANUAL_BUY'>('P2_TOP5_NEW');
  const [fillError, setFillError] = useState<string | null>(null);

  const sortedInstruments = useMemo(
    () => [...instruments].sort((a, b) => a.symbol.localeCompare(b.symbol)),
    [instruments]
  );

  const openBrokerFillForm = () => {
    setFillError(null);
    const defaultSym =
      decision?.action === 'BUY_ETF' && decision.symbol
        ? decision.symbol
        : sortedInstruments[0]?.symbol ?? '';
    const inst = instruments.find((i) => i.symbol === defaultSym);
    const defaultPx =
      decision?.action === 'BUY_ETF' && decision.entry_px
        ? decision.entry_px
        : inst?.closePx ?? 0;
    const defaultQty =
      decision?.action === 'BUY_ETF' && decision.units
        ? decision.units
        : defaultPx > 0
        ? Math.max(1, Math.floor(fund.dBase / defaultPx))
        : 1;
    const alreadyHeld = openPositions.some((p) => p.symbol === defaultSym);
    setFillSymbol(defaultSym);
    setFillAvgPx(defaultPx > 0 ? defaultPx.toFixed(2) : '');
    setFillUnits(String(defaultQty));
    setFillDate(clockStatus.istDate);
    setFillRule(
      decision?.action === 'BUY_ETF' &&
        (decision.rule === 'P1_DIP_3PCT' ||
          decision.rule === 'P2_TOP5_NEW' ||
          decision.rule === 'P3_TOP5_REVISIT')
        ? decision.rule
        : alreadyHeld
        ? 'P1_DIP_3PCT'
        : 'P2_TOP5_NEW'
    );
    setShowBrokerFillForm(true);
  };

  const handleSelectFillSymbol = (sym: string) => {
    setFillSymbol(sym);
    setFillError(null);
    const inst = instruments.find((i) => i.symbol === sym);
    if (inst && inst.closePx > 0) {
      setFillAvgPx(inst.closePx.toFixed(2));
      setFillUnits(String(Math.max(1, Math.floor(fund.dBase / inst.closePx))));
    }
    const alreadyHeld = openPositions.some((p) => p.symbol === sym);
    setFillRule(alreadyHeld ? 'P1_DIP_3PCT' : 'P2_TOP5_NEW');
  };

  const parsedFillUnits = Math.floor(Number(fillUnits));
  const parsedFillPx = Number(fillAvgPx);
  const fillPreviewInvested =
    Number.isFinite(parsedFillUnits) && parsedFillUnits >= 1 && Number.isFinite(parsedFillPx) && parsedFillPx > 0
      ? r2(parsedFillUnits * parsedFillPx)
      : 0;
  const fillPreviewTarget =
    Number.isFinite(parsedFillPx) && parsedFillPx > 0
      ? r2(parsedFillPx * (1 + fund.targetProfitPct / 100))
      : 0;
  const fillPreviewTickTarget =
    fillPreviewTarget > 0 ? Math.ceil(fillPreviewTarget * 20) / 20 : 0;

  const handleSubmitBrokerFill = async (e: React.FormEvent) => {
    e.preventDefault();
    setFillError(null);
    if (!fillSymbol.trim()) {
      setFillError('Select an ETF symbol.');
      return;
    }
    if (!Number.isFinite(parsedFillUnits) || parsedFillUnits < 1) {
      setFillError('Enter a valid filled quantity (at least 1 unit).');
      return;
    }
    if (!Number.isFinite(parsedFillPx) || parsedFillPx <= 0) {
      setFillError('Enter a valid average execution price (> ₹0).');
      return;
    }
    if (fillPreviewInvested > fund.liquidBalance) {
      setFillError(
        `Invested amount (${formatINR(fillPreviewInvested)}) exceeds available ${fund.liquidSymbol} balance (${formatINR(fund.liquidBalance)}).`
      );
      return;
    }
    await onRecordCustomBuy(fillSymbol.trim().toUpperCase(), r2(parsedFillPx), parsedFillUnits, fillRule, fillDate);
    setShowBrokerFillForm(false);
  };

  const toggleTriggerPlaced = (positionId: string) => {
    setPlacedTriggers((prev) => {
      const next = { ...prev, [positionId]: !prev[positionId] };
      try {
        window.localStorage.setItem(triggerStorageKey, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  const instMap = useMemo(
    () => new Map(instruments.map((i) => [i.symbol, i])),
    [instruments]
  );
  const rankMap = useMemo(
    () => new Map(effectiveRankedEtfs.map((r) => [r.symbol, r])),
    [effectiveRankedEtfs]
  );
  const newsGuidanceMap = useMemo(() => {
    const map = new Map<string, PositionNewsGuidance>();
    if (latestNewsAudit) {
      for (const g of latestNewsAudit.positionGuidance) {
        map.set(g.symbol.toUpperCase(), g);
      }
    }
    return map;
  }, [latestNewsAudit]);

  const isTodayNewsFresh = Boolean(
    latestNewsAudit && latestNewsAudit.auditDate === clockStatus.istDate
  );

  // Group all saved commentaries by uppercase ETF symbol (newest-first)
  const commentariesBySymbol = useMemo(() => {
    const map = new Map<string, HoldingCommentary[]>();
    for (const c of holdingCommentaries) {
      const sym = c.symbol.toUpperCase();
      const arr = map.get(sym) ?? [];
      arr.push(c);
      map.set(sym, arr);
    }
    for (const [sym, arr] of map.entries()) {
      arr.sort((a, b) => b.commentDate.localeCompare(a.commentDate));
      map.set(sym, arr);
    }
    return map;
  }, [holdingCommentaries]);

  // Evaluate every open lot for SELL NOW vs DUAL-GTT STRETCH vs SET INTRADAY TRIGGER vs STANDING GTT
  const evaluatedLots = useMemo<EvaluatedOpenLot[]>(() => {
    return openPositions.map((pos) => {
      const inst = instMap.get(pos.symbol);
      const ranked = rankMap.get(pos.symbol) ?? null;
      const newsGuidance = newsGuidanceMap.get(pos.symbol.toUpperCase()) ?? null;
      const livePx = inst?.closePx ?? pos.entryPx;
      const liveVal = r2(livePx * pos.units);
      const unrealizedPnl = r2(liveVal - pos.investedAmt);
      const pnlPct = pos.entryPx > 0 ? r2(((livePx - pos.entryPx) / pos.entryPx) * 100) : 0;

      const guidance = evaluateLiveLotStretchGuidance({
        entryPx: pos.entryPx,
        livePx,
        targetPx: pos.target6pctPx,
        targetProfitPct: fund.targetProfitPct,
        mode: v12Controls.profitStretchMode,
        instrument: inst,
        ranked,
      });

      const triggerPlan = computeIntradaySellTriggerPlan({
        entryPx: pos.entryPx,
        livePx,
        targetPx: pos.target6pctPx,
        targetProfitPct: fund.targetProfitPct,
        mode: v12Controls.profitStretchMode,
        guidance,
        newsGuidance,
      });

      const waterfall = calculateExitWaterfall({
        symbol: pos.symbol,
        buy_cost: pos.investedAmt,
        exit_val: liveVal,
        stt_rate: fund.deliverySttRate,
        other_fee_rate: fund.otherFrictionRate,
        stcg_rate: fund.stcgTaxRate,
        unrecovered_ai_cost: fund.unrecoveredAiCost,
        split_reinvest_pct: fund.splitReinvestPct,
        split_dividend_pct: fund.splitDividendPct,
        split_ai_reserve_pct: fund.splitAiReservePct,
      });

      const theme = getEtfThemeCluster(pos.symbol, inst?.underlyingIndex, inst?.category);
      const isDipZone = pnlPct <= -fund.dipTriggerPct;

      return {
        position: pos,
        livePx,
        liveVal,
        pnlPct,
        unrealizedPnl,
        estNetProfitPostTax: waterfall.net_post_tax,
        guidance,
        newsGuidance,
        triggerPlan,
        themeLabel: formatThemeClusterLabel(theme),
        isDipZone,
        ranked,
      };
    });
  }, [openPositions, instMap, rankMap, newsGuidanceMap, fund, v12Controls.profitStretchMode]);

  const sellNowLots = useMemo(
    () =>
      evaluatedLots
        .filter((l) => l.triggerPlan.priority === 'IMMEDIATE_SELL')
        .sort((a, b) => b.pnlPct - a.pnlPct),
    [evaluatedLots]
  );

  const intradayTriggerLots = useMemo(
    () =>
      evaluatedLots
        .filter(
          (l) =>
            l.triggerPlan.priority === 'DUAL_GTT_STRETCH' ||
            l.triggerPlan.priority === 'SET_INTRADAY_TRIGGER'
        )
        .sort((a, b) => a.triggerPlan.distanceToTriggerPct - b.triggerPlan.distanceToTriggerPct),
    [evaluatedLots]
  );

  const waitingLots = useMemo(
    () =>
      evaluatedLots
        .filter((l) => l.triggerPlan.priority === 'GTT_STANDING')
        .sort((a, b) => b.pnlPct - a.pnlPct),
    [evaluatedLots]
  );

  // Aggregate open positions by ETF symbol for Section 3 (Purchased ETF Daily AI Notes)
  const groupedPurchasedEtfs = useMemo(() => {
    const bySymbol = new Map<
      string,
      {
        symbol: string;
        name: string;
        themeLabel: string;
        lots: EvaluatedOpenLot[];
        readyLotsCount: number;
        totalUnits: number;
        totalInvested: number;
        avgEntryPx: number;
        livePx: number;
        pnlPct: number;
        daysHeldMax: number;
        closestTargetPx: number;
        todayCommentary: HoldingCommentary | null;
        latestCommentary: HoldingCommentary | null;
        allSavedNotes: HoldingCommentary[];
        prior14dCount: number;
        prior14dDateSpan: string | null;
      }
    >();

    for (const lot of evaluatedLots) {
      const sym = lot.position.symbol.toUpperCase();
      const existing = bySymbol.get(sym);
      const daysHeld = calcDaysBetweenIso(lot.position.entryDate, clockStatus.istDate);
      const isLotReady = lot.livePx >= lot.position.target6pctPx;
      if (!existing) {
        const savedNotes = commentariesBySymbol.get(sym) ?? [];
        const todayNote = savedNotes.find((n) => n.commentDate === clockStatus.istDate) ?? null;
        const prior14dNotes = savedNotes
          .filter((n) => {
            if (n.commentDate >= clockStatus.istDate) return false;
            const gap = calcDaysBetweenIso(n.commentDate, clockStatus.istDate);
            return gap >= 1 && gap <= 14;
          })
          .sort((a, b) => a.commentDate.localeCompare(b.commentDate));
        const prior14dDateSpan =
          prior14dNotes.length === 0
            ? null
            : prior14dNotes.length === 1
            ? prior14dNotes[0].commentDate
            : `${prior14dNotes[0].commentDate} → ${prior14dNotes[prior14dNotes.length - 1].commentDate}`;
        bySymbol.set(sym, {
          symbol: sym,
          name: instMap.get(sym)?.name ?? sym,
          themeLabel: lot.themeLabel,
          lots: [lot],
          readyLotsCount: isLotReady ? 1 : 0,
          totalUnits: lot.position.units,
          totalInvested: lot.position.investedAmt,
          avgEntryPx: lot.position.entryPx,
          livePx: lot.livePx,
          pnlPct: lot.pnlPct,
          daysHeldMax: daysHeld,
          closestTargetPx: lot.triggerPlan.primaryTriggerPx,
          todayCommentary: todayNote,
          latestCommentary: savedNotes[0] ?? null,
          allSavedNotes: savedNotes,
          prior14dCount: prior14dNotes.length,
          prior14dDateSpan,
        });
      } else {
        existing.lots.push(lot);
        if (isLotReady) existing.readyLotsCount += 1;
        existing.totalUnits += lot.position.units;
        existing.totalInvested = r2(existing.totalInvested + lot.position.investedAmt);
        existing.avgEntryPx =
          existing.totalUnits > 0 ? r2(existing.totalInvested / existing.totalUnits) : existing.avgEntryPx;
        existing.pnlPct =
          existing.avgEntryPx > 0
            ? r2(((existing.livePx - existing.avgEntryPx) / existing.avgEntryPx) * 100)
            : 0;
        existing.daysHeldMax = Math.max(existing.daysHeldMax, daysHeld);
        existing.closestTargetPx = Math.min(existing.closestTargetPx, lot.triggerPlan.primaryTriggerPx);
      }
    }

    return Array.from(bySymbol.values()).sort((a, b) => b.pnlPct - a.pnlPct);
  }, [evaluatedLots, commentariesBySymbol, clockStatus.istDate, instMap]);

  const todayBriefedCount = useMemo(
    () => groupedPurchasedEtfs.filter((g) => Boolean(g.todayCommentary)).length,
    [groupedPurchasedEtfs]
  );
  const isTodayBriefingComplete =
    groupedPurchasedEtfs.length === 0
      ? isTodayNewsFresh
      : todayBriefedCount === groupedPurchasedEtfs.length;

  const isRankingSyncedWithTodayNews = useMemo(() => {
    if (!latestRun || !latestNewsAudit || !isTodayNewsFresh) return false;
    const catalysts = latestRun.auditReport?.newsCatalysts ?? [];
    const hasExplicitNewsTag = catalysts.some((c) =>
      c.includes(`08:30 News Audit ${latestNewsAudit.auditDate}`)
    );
    if (!hasExplicitNewsTag) return false;
    const runTs = latestRun.createdAtMs ?? 0;
    const newsTs = latestNewsAudit.createdAtMs ?? 0;
    if (runTs > 0 && newsTs > 0 && newsTs > runTs) return false;
    return true;
  }, [latestRun, latestNewsAudit, isTodayNewsFresh]);

  const newsImpactStats = useMemo(() => {
    let vetoed = 0;
    let boosted = 0;
    for (const r of effectiveRankedEtfs) {
      if (r.veto_reason?.startsWith('08:30 News Veto') || r.etf_flow_note?.includes('08:30 News Veto')) {
        vetoed += 1;
      }
      if (
        r.etf_flow_note?.includes('08:30 News Tailwind') ||
        r.etf_flow_note?.includes('08:30 News Stretch Boost')
      ) {
        boosted += 1;
      }
    }
    return { vetoed, boosted };
  }, [effectiveRankedEtfs]);

  // Build plain-English buy / no-buy explanation (enriched with today's Pre-Market News Audit)
  const buyContext = useMemo(() => {
    if (!decision || !latestRun) return null;

    if (decision.action === 'BUY_ETF') {
      const sym = decision.symbol;
      const ranked = rankMap.get(sym);
      const inst = instMap.get(sym);
      const newsForBuy = newsGuidanceMap.get(sym.toUpperCase());
      const themeLabel = formatThemeClusterLabel(
        getEtfThemeCluster(sym, inst?.underlyingIndex, inst?.category)
      );

      const bullets: string[] = [];
      bullets.push(translateBuyRuleHeadline(decision.rule));
      if (newsForBuy?.catalystSummary) {
        bullets.push(`Pre-market news check (${newsForBuy.newsSentiment}): ${newsForBuy.catalystSummary}`);
      }
      if (ranked?.micro_sector_driver) {
        bullets.push(`Sector / theme catalyst (${themeLabel}): ${ranked.micro_sector_driver}`);
      }
      if (ranked?.macro_summary) {
        bullets.push(`Market backdrop: ${ranked.macro_summary}`);
      }
      if (ranked?.etf_flow_note) {
        bullets.push(`Trend & flow check: ${ranked.etf_flow_note}`);
      }

      const safetyChecks: string[] = [
        `Quality score ${ranked ? `${ranked.context_score.toFixed(1)} / 100` : 'passed'} (above required floor)`,
        'No macro headwind or overseas premium veto',
        v12Controls.maxEtfsPerTheme > 0
          ? `Sector diversity clear (${themeLabel} within max ${v12Controls.maxEtfsPerTheme} ETF/theme)`
          : `Theme: ${themeLabel}`,
      ];
      if (latestNewsAudit) {
        safetyChecks.push(
          `Pre-market news stance (${latestNewsAudit.auditDate}): ${latestNewsAudit.overallRiskStance}`
        );
      }

      return {
        isBuy: true as const,
        symbol: sym,
        name: inst?.name ?? sym,
        themeLabel,
        score: ranked?.context_score ?? null,
        bullets,
        safetyChecks,
        skippedExamples: [] as Array<{ symbol: string; reason: string }>,
      };
    }

    // DO NOT BUY (PARK_LIQUID)
    const heldSymbols = new Set(openPositions.map((p) => p.symbol));
    const heldThemes = new Set(
      openPositions.map((p) => {
        const inst = instMap.get(p.symbol);
        return getEtfThemeCluster(p.symbol, inst?.underlyingIndex, inst?.category);
      })
    );

    const skippedExamples: Array<{ symbol: string; reason: string }> = [];
    for (const r of effectiveRankedEtfs.slice(0, 12)) {
      if (skippedExamples.length >= 3) break;
      const inst = instMap.get(r.symbol);
      const theme = getEtfThemeCluster(r.symbol, inst?.underlyingIndex, inst?.category);
      if (r.macro_veto_flag) {
        skippedExamples.push({
          symbol: r.symbol,
          reason: r.veto_reason || 'Blocked by macro / downtrend headwind veto',
        });
      } else if (r.inav_veto_flag) {
        skippedExamples.push({
          symbol: r.symbol,
          reason: r.veto_reason || 'Blocked by overseas / iNAV premium guardrail',
        });
      } else if (r.context_score < v12Controls.minEntryScore) {
        skippedExamples.push({
          symbol: r.symbol,
          reason: `Score ${r.context_score.toFixed(1)} is below the ${v12Controls.minEntryScore} buy threshold${r.etf_flow_note ? ` (${r.etf_flow_note})` : ''}`,
        });
      } else if (
        v12Controls.maxEtfsPerTheme > 0 &&
        !heldSymbols.has(r.symbol) &&
        heldThemes.has(theme)
      ) {
        skippedExamples.push({
          symbol: r.symbol,
          reason: `Skipped to avoid duplicating your existing ${formatThemeClusterLabel(theme)} holding`,
        });
      } else if (heldSymbols.has(r.symbol)) {
        skippedExamples.push({
          symbol: r.symbol,
          reason: `Already held — hasn't dipped ${fund.dipTriggerPct.toFixed(1)}% for a lower-price add`,
        });
      }
    }

    const bullets: string[] = [
      decision.reason,
      `Your ${formatINR(fund.dBase)} daily tranche stays parked in ${fund.liquidSymbol} earning liquid yield until a cleaner setup appears.`,
    ];
    if (latestRun.macroRegimeHeadline) {
      bullets.push(`Today's market regime: ${latestRun.macroRegimeHeadline}`);
    }

    return {
      isBuy: false as const,
      symbol: fund.liquidSymbol,
      name: fund.liquidSymbol,
      themeLabel: 'Liquid Cash Parking',
      score: null,
      bullets,
      safetyChecks: [],
      skippedExamples,
    };
  }, [
    decision,
    latestRun,
    latestNewsAudit,
    newsGuidanceMap,
    rankMap,
    instMap,
    openPositions,
    effectiveRankedEtfs,
    v12Controls,
    fund,
  ]);

  const runIsCurrent = latestRun ? isSignalRunCurrentForModel(latestRun, v12Controls) : false;
  const runIsV14 = latestRun ? isSignalRunV14(latestRun) : false;
  const hasSufficientLiquid =
    decision?.action === 'BUY_ETF'
      ? fund.liquidBalance >= (decision.invested_amt ?? fund.dBase)
      : true;

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Compact Session Header & One-Click Refresh */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <CalendarClock className="w-3.5 h-3.5 text-slate-500" />
            <span className="font-mono">
              {tradeDateInfo.isMarketClosed
                ? `${tradeDateInfo.requestedDayLabel} (${tradeDateInfo.closureReason}) · Signal for ${tradeDateInfo.effectiveDayLabel} (${tradeDateInfo.effectiveTradeDate})`
                : `${tradeDateInfo.effectiveDayLabel} (${tradeDateInfo.effectiveTradeDate})`}
            </span>
          </div>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
            Daily Action Brief
          </h1>
          <p className="mt-0.5 text-xs text-slate-600">
            Clear daily answer on whether to buy, park cash, or sell any ETF today.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={onRefreshRanking}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'rank' ? 'animate-spin' : ''}`} />
            {busyAction === 'rank' && rankingProgress
              ? `Updating ${rankingProgress.completedCount}/${rankingProgress.totalCount}...`
              : busyAction === 'rank'
              ? 'Updating Signal...'
              : isEffectiveRunOutdated || !latestRun
              ? 'Refresh Today’s Signal'
              : 'Re-check Signal'}
          </button>
        </div>
      </div>

      {/* Live Progress Bar when refreshing */}
      {rankingProgress && (
        <LiveRankingProgressCard progress={rankingProgress} onCancel={onCancelRanking} />
      )}

      {/* Outdated Signal Alert (if somehow still viewing an older saved run) */}
      {latestRun && (!runIsV14 || !runIsCurrent) && !rankingProgress && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="text-xs text-amber-950">
            <span className="font-semibold">Update recommended:</span>{' '}
            {!runIsV14
              ? `The saved signal for ${latestRun.runDate} was created before the latest model upgrade.`
              : `Your active guardrails changed since ${latestRun.runDate} was scored.`}
          </div>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={onRefreshRanking}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Now
          </button>
        </div>
      )}

      {/* Two-Stage Pre-Market Routine Card: 08:30 News -> 09:00 Daily Briefing -> 09:15 NSE Open */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
            <div className="flex items-center gap-1.5 text-slate-900 font-semibold">
              <Clock className="w-3.5 h-3.5 text-slate-600 shrink-0" />
              <span>Morning Routine</span>
              <span className="font-mono font-normal text-slate-500">
                · {clockStatus.istTimeHHMM} IST
              </span>
            </div>

            <div className="flex items-center gap-1.5 font-mono tabular-nums">
              <span className="text-slate-500">1. {pickupTimeIst} News:</span>
              <span
                className={`font-semibold ${
                  isTodayNewsFresh ? 'text-emerald-700' : 'text-amber-800'
                }`}
              >
                {isTodayNewsFresh
                  ? `Done (${latestNewsAudit?.overallRiskStance ?? 'OK'})`
                  : 'Pending'}
              </span>
            </div>

            <div className="flex items-center gap-1.5 font-mono tabular-nums">
              <span className="text-slate-500">2. {briefingTimeIst} Plan &amp; ETF Notes:</span>
              <span
                className={`font-semibold ${
                  isTodayBriefingComplete ? 'text-emerald-700' : 'text-amber-800'
                }`}
              >
                {groupedPurchasedEtfs.length === 0
                  ? isTodayNewsFresh
                    ? 'Ready (0 held ETFs)'
                    : 'Waiting on News'
                  : `${todayBriefedCount}/${groupedPurchasedEtfs.length} ETFs`}
              </span>
            </div>

            <div className="text-slate-500 hidden sm:inline">
              · {clockStatus.windowLabel}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={onRunMorningBriefing}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  busyAction === 'briefing' || busyAction === 'news' ? 'animate-spin' : ''
                }`}
              />
              {busyAction === 'news'
                ? 'Reading 08:30 News...'
                : busyAction === 'briefing'
                ? 'Writing 09:00 ETF Notes...'
                : isTodayBriefingComplete
                ? 'Refresh 09:00 Briefing'
                : 'Run 09:00 Morning Briefing'}
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={onRunPreMarketNews}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Newspaper className="w-3.5 h-3.5" />
              {isTodayNewsFresh ? 'Re-Read News' : 'Read News Only'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('news')}
              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-950 whitespace-nowrap"
            >
              News Audit
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="px-5 py-3 text-xs text-slate-600 leading-relaxed flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          {latestNewsAudit ? (
            <p className="min-w-0">
              <span className="font-semibold text-slate-900">
                {latestNewsAudit.auditDate} Pre-Market ({latestNewsAudit.items.length} stories):
              </span>{' '}
              {latestNewsAudit.marketRegimeHeadline}{' '}
              <span className="text-slate-500">— {latestNewsAudit.antiGreedPolicyNote}</span>
            </p>
          ) : (
            <p>
              {clockStatus.nextPickupSummary} Click{' '}
              <span className="font-semibold text-slate-900">Run 09:00 Morning Briefing</span>{' '}
              anytime to read live pre-market news and generate today’s per-ETF holding analysis.
            </p>
          )}
        </div>
      </section>

      {/* Compact Capital Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3.5">
          <div className="text-xs text-slate-500">Available Liquid Cash ({fund.liquidSymbol})</div>
          <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {formatINR(fund.liquidBalance)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3.5">
          <div className="text-xs text-slate-500">Next Tranche Size</div>
          <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {formatINR(fund.dBase)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3.5">
          <div className="text-xs text-slate-500">Open ETF Positions</div>
          <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {openPositions.length}{' '}
            <span className="text-xs font-sans font-normal text-slate-500">
              {sellNowLots.length > 0
                ? `(${sellNowLots.length} sell now)`
                : intradayTriggerLots.length > 0
                ? `(${intradayTriggerLots.length} set trigger today)`
                : '(no immediate sell)'}
            </span>
          </div>
        </div>
      </div>

      {/* SECTION 1: BUY OR DO NOT BUY DECISION */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            1. Buy Decision (ContextSix-ETF → DD3X-PARKING)
          </div>
          {latestRun && (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono text-slate-500">
              <span>
                Signal: {latestRun.runDate} · {runIsV14 ? 'v1.4 Model' : 'Legacy'}
              </span>
              {isTodayNewsFresh && isRankingSyncedWithTodayNews && (
                <span className="text-emerald-700 font-semibold">
                  · Synced w/ {pickupTimeIst} News
                  {newsImpactStats.vetoed > 0 || newsImpactStats.boosted > 0
                    ? ` (${newsImpactStats.vetoed} vetoed · ${newsImpactStats.boosted} boosted)`
                    : ''}
                </span>
              )}
            </div>
          )}
        </div>

        {latestRun && isTodayNewsFresh && !isRankingSyncedWithTodayNews && !rankingProgress && (
          <div className="px-6 py-3 bg-amber-50 border-b border-amber-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
            <div className="text-amber-950">
              <span className="font-semibold">Not Yet Synced with {pickupTimeIst} IST News:</span> Your active ContextSix-ETF ranking does not yet include today’s pre-market news audit ({latestNewsAudit?.auditDate}). Click re-rank now so today’s headlines can veto or boost all 75 ETFs.
            </div>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={onRefreshRanking}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Re-Rank with {pickupTimeIst} News
            </button>
          </div>
        )}

        {!latestRun || !decision || !buyContext ? (
          <div className="p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <div className="text-base font-semibold text-slate-900">
                No signal generated for {tradeDateInfo.effectiveTradeDate} yet
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Click Refresh Today’s Signal to scan the market and get your buy or wait recommendation.
              </p>
            </div>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={onRefreshRanking}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Run Today’s Signal
            </button>
          </div>
        ) : buyContext.isBuy ? (
          <div className="p-6 space-y-5">
            {/* Clear BUY Verdict Header */}
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-5 border-b border-slate-100">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                  <TrendingUp className="w-5 h-5 text-emerald-700" />
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                    BUY TODAY
                  </div>
                  <h2 className="mt-0.5 text-2xl font-bold tracking-tight text-slate-900 font-mono">
                    BUY {buyContext.symbol}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {buyContext.name} · {buyContext.themeLabel}
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:items-end gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null || !hasSufficientLiquid}
                  onClick={onExecuteDecision}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {busyAction === 'execute'
                    ? 'Recording Buy...'
                    : `Record Buy (${decision.units}u ${decision.symbol})`}
                </button>
                {!hasSufficientLiquid && (
                  <span className="text-xs text-red-700">
                    Insufficient {fund.liquidSymbol} balance ({formatINR(fund.liquidBalance)} available)
                  </span>
                )}
              </div>
            </div>

            {/* Exact Order Ticket Numbers */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-4">
              <div>
                <div className="text-[11px] text-slate-500">Quantity</div>
                <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-slate-900">
                  {decision.units} units
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Reference Price</div>
                <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-slate-900">
                  {formatINR(decision.entry_px ?? 0)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Order Amount</div>
                <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-slate-900">
                  {formatINR(decision.invested_amt)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">
                  +{fund.targetProfitPct.toFixed(1)}% Exit Target
                </div>
                <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-emerald-700">
                  {formatINR(decision.target_6pct_px ?? 0)}
                </div>
              </div>
            </div>

            {/* Plain-English Reasoning */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wider">
                  Why Buy {buyContext.symbol} Today
                </h3>
                <ul className="mt-2.5 space-y-2 text-xs text-slate-700 leading-relaxed">
                  {buyContext.bullets.map((line, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="text-emerald-600 font-bold mt-0.5">•</span>
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wider">
                  Safety Checks Passed
                </h3>
                <ul className="mt-2.5 space-y-2 text-xs text-slate-700 leading-relaxed">
                  {buyContext.safetyChecks.map((check, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{check}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        ) : (
          <div className="p-6 space-y-5">
            {/* Clear DO NOT BUY Verdict Header */}
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-5 border-b border-slate-100">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                  <PauseCircle className="w-5 h-5 text-slate-700" />
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    DO NOT BUY TODAY
                  </div>
                  <h2 className="mt-0.5 text-2xl font-bold tracking-tight text-slate-900">
                    Hold Cash in {fund.liquidSymbol}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    No equity ETF met all entry rules today — stay patient and keep {formatINR(fund.dBase)} parked.
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={onExecuteDecision}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Wallet className="w-3.5 h-3.5" />
                {busyAction === 'execute' ? 'Logging...' : `Log Park in ${fund.liquidSymbol}`}
              </button>
            </div>

            {/* Plain-English Reasoning for NOT Buying */}
            <div className="space-y-4">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wider">
                  Why Not to Buy Today
                </h3>
                <ul className="mt-2.5 space-y-2 text-xs text-slate-700 leading-relaxed">
                  {buyContext.bullets.map((line, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="text-slate-400 font-bold mt-0.5">•</span>
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {buyContext.skippedExamples.length > 0 && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4">
                  <div className="text-xs font-semibold text-slate-800">
                    Top Candidates Checked & Why They Were Skipped
                  </div>
                  <div className="mt-2.5 divide-y divide-slate-200">
                    {buyContext.skippedExamples.map((ex) => (
                      <div
                        key={ex.symbol}
                        className="py-2 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs"
                      >
                        <span className="font-mono font-semibold text-slate-900">{ex.symbol}</span>
                        <span className="text-slate-600">{ex.reason}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
        {/* Footer Drawer: Log Actual Executed Broker Fill (Custom Qty / Avg. Fill Price / Any ETF) */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200">
          {!showBrokerFillForm ? (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
              <span className="text-slate-600">
                Bought on your broker at a slightly different avg. fill price or logged an earlier suggestion?
              </span>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={openBrokerFillForm}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-md disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                Log Executed Broker Fill
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmitBrokerFill(e)} className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    Log Executed Broker Buy Fill
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Records your exact broker execution into Firestore and deducts the exact fill amount from {fund.liquidSymbol}.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowBrokerFillForm(false);
                    setFillError(null);
                  }}
                  className="text-xs text-slate-500 hover:text-slate-900"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="lg:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    ETF Symbol (NSE)
                  </label>
                  <select
                    value={fillSymbol}
                    onChange={(e) => handleSelectFillSymbol(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md"
                    required
                  >
                    {sortedInstruments.map((inst) => (
                      <option key={inst.id} value={inst.symbol}>
                        {inst.symbol} — {inst.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Filled Qty (Units)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={fillUnits}
                    onChange={(e) => setFillUnits(e.target.value)}
                    placeholder="e.g. 68"
                    className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Avg. Fill Price (₹)
                  </label>
                  <input
                    type="number"
                    min="0.05"
                    step="0.01"
                    value={fillAvgPx}
                    onChange={(e) => setFillAvgPx(e.target.value)}
                    placeholder="e.g. 58.15"
                    className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Trade Date (IST)
                  </label>
                  <input
                    type="date"
                    value={fillDate}
                    onChange={(e) => setFillDate(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md"
                    required
                  />
                </div>
              </div>

              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500">Rule:</span>
                    <select
                      value={fillRule}
                      onChange={(e) =>
                        setFillRule(
                          e.target.value as
                            | 'P1_DIP_3PCT'
                            | 'P2_TOP5_NEW'
                            | 'P3_TOP5_REVISIT'
                            | 'MANUAL_BUY'
                        )
                      }
                      className="px-2 py-1 text-[11px] font-mono bg-white border border-slate-300 rounded"
                    >
                      <option value="P2_TOP5_NEW">P2_TOP5_NEW (Model Top-5 Entry)</option>
                      <option value="P1_DIP_3PCT">P1_DIP_3PCT (3% Dip Add)</option>
                      <option value="P3_TOP5_REVISIT">P3_TOP5_REVISIT (Top-5 Revisit)</option>
                      <option value="MANUAL_BUY">MANUAL_BUY (Manual Override)</option>
                    </select>
                  </div>
                  <span className="font-mono tabular-nums text-slate-700">
                    Invested: <strong className="text-slate-900">{formatINR(fillPreviewInvested)}</strong>
                  </span>
                  <span className="font-mono tabular-nums text-emerald-700">
                    +{fund.targetProfitPct.toFixed(1)}% Target:{' '}
                    <strong>{formatINR(fillPreviewTarget)}</strong>
                    {fillPreviewTickTarget > 0 ? ` (NSE tick ${formatINR(fillPreviewTickTarget)})` : ''}
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={busyAction !== null || fillPreviewInvested <= 0}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {busyAction === 'execute' ? 'Saving Buy...' : 'Save Executed Buy to Ledger'}
                </button>
              </div>

              {fillError && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">
                  {fillError}
                </div>
              )}
            </form>
          )}
        </div>
      </section>

      {/* SECTION 2: SELL OR HOLD CHECK FOR YOUR OPEN POSITIONS */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              2. Sell Check ({openPositions.length} Open {openPositions.length === 1 ? 'Lot' : 'Lots'})
            </div>
            <div className="mt-0.5 text-xs text-slate-600">
              Exit policy: +{fund.targetProfitPct.toFixed(1)}% base target ·{' '}
              {PROFIT_STRETCH_LABELS[v12Controls.profitStretchMode]}
            </div>
          </div>

          {sellNowLots.length > 1 && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={onSweepExits}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {busyAction === 'sweep'
                ? 'Recording Exits...'
                : `Sell All ${sellNowLots.length} Ready Lots`}
            </button>
          )}
        </div>

        <div className="p-6 space-y-5">
          {openPositions.length === 0 ? (
            <div className="py-4 text-center">
              <div className="text-sm font-medium text-slate-900">No open ETFs to sell today</div>
              <p className="mt-1 text-xs text-slate-500">
                Your capital is currently held in {fund.liquidSymbol}. Any ETF you buy will automatically appear here with live sell alerts.
              </p>
            </div>
          ) : (
            <>
              {/* 2A. SELL TODAY ACTION LIST */}
              {sellNowLots.length > 0 ? (
                <div className="space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                    Action Required: Sell Today ({sellNowLots.length})
                  </div>
                  {sellNowLots.map((item) => (
                    <div
                      key={item.position.id}
                      className="bg-emerald-50 border border-emerald-200 rounded-lg p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span className="text-base font-bold font-mono text-emerald-950">
                            SELL {item.position.symbol}
                          </span>
                          <span className="text-xs font-mono font-semibold text-emerald-800">
                            {formatPct(item.pnlPct)} ({formatINR(item.unrealizedPnl)} gross · ~
                            {formatINR(item.estNetProfitPostTax)} net)
                          </span>
                          {item.triggerPlan.newsOverrideApplied && (
                            <span className="text-[11px] font-semibold text-amber-900 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-sm">
                              Pre-Market News Lock-Profit Override
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-emerald-900">
                          <span className="font-semibold">Why sell now:</span>{' '}
                          {item.triggerPlan.antiGreedReason}
                        </div>
                        <div className="text-xs font-mono text-emerald-800/90 tabular-nums">
                          Lot #{item.position.trancheNumber} · {item.position.units} units · Bought{' '}
                          {formatINR(item.position.entryPx)} → Now {formatINR(item.livePx)} · Limit Sell{' '}
                          {formatINR(item.triggerPlan.primaryTriggerPx)}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => onCloseLot(item.position, item.livePx)}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {busyAction === `close_${item.position.id}` ? 'Selling...' : 'Record Sale'}
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 text-xs text-slate-700 flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>
                    <span className="font-semibold text-slate-900">No immediate market sell required right now.</span>{' '}
                    {intradayTriggerLots.length > 0
                      ? `Set the ${intradayTriggerLots.length} broker sell trigger(s) below before 9:15 AM so intraday spikes execute automatically.`
                      : `All ${waitingLots.length} open lot(s) are still working toward their +${fund.targetProfitPct.toFixed(1)}% profit target.`}
                  </span>
                </div>
              )}

              {/* 2B. ACTIONABLE INTRADAY SELL TRIGGERS (GTT / LIMIT SELL BEFORE 9:15 AM) */}
              {intradayTriggerLots.length > 0 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-indigo-800">
                      <BellRing className="w-3.5 h-3.5" />
                      Set Broker Sell Triggers Today (Auto-Execute on Intraday High · {intradayTriggerLots.length})
                    </div>
                    <span className="text-[11px] text-slate-500">
                      Anything above +{fund.targetProfitPct.toFixed(1)}% is a win — place before 09:15 IST
                    </span>
                  </div>

                  {intradayTriggerLots.map((item) => {
                    const isPlaced = Boolean(placedTriggers[item.position.id]);
                    const isDual = item.triggerPlan.priority === 'DUAL_GTT_STRETCH';
                    return (
                      <div
                        key={item.position.id}
                        className={`border rounded-lg p-4 space-y-3 ${
                          isDual
                            ? 'bg-amber-50/70 border-amber-200'
                            : 'bg-indigo-50/60 border-indigo-200'
                        }`}
                      >
                        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold font-mono text-slate-950">
                                {item.position.symbol}
                              </span>
                              <span className="text-xs font-mono font-semibold text-emerald-800">
                                Now {formatPct(item.pnlPct, 2, true)} ({formatINR(item.livePx)})
                              </span>
                              <span className="text-[11px] font-mono text-slate-600">
                                · {item.triggerPlan.orderTypeLabel}
                              </span>
                            </div>
                            <div className="text-xs font-semibold text-slate-900">
                              {item.triggerPlan.headline}
                            </div>
                            <p className="text-xs text-slate-700 leading-relaxed">
                              {item.triggerPlan.antiGreedReason}
                            </p>
                          </div>

                          <div className="flex flex-wrap md:flex-col items-stretch sm:items-end gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => toggleTriggerPlaced(item.position.id)}
                              className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap ${
                                isPlaced
                                  ? 'bg-emerald-700 text-white border-emerald-700'
                                  : 'bg-white text-slate-900 border-slate-300 hover:bg-slate-50'
                              }`}
                            >
                              <Check className="w-3.5 h-3.5" />
                              {isPlaced ? 'Trigger Set in Broker' : 'Mark Trigger Placed'}
                            </button>
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() =>
                                onCloseLot(item.position, item.triggerPlan.primaryTriggerPx)
                              }
                              className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-md disabled:opacity-50 whitespace-nowrap"
                            >
                              Filled? Record Exit @ {formatINR(item.triggerPlan.primaryTriggerPx)}
                            </button>
                          </div>
                        </div>

                        {/* Exact Broker Order Numbers Strip */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-white/90 border border-slate-200/80 rounded-md p-3 text-xs font-mono tabular-nums">
                          <div>
                            <div className="font-sans text-[11px] text-slate-500">Sell Qty (Lot #{item.position.trancheNumber})</div>
                            <div className="mt-0.5 font-semibold text-slate-900">
                              {item.position.units} units
                            </div>
                          </div>
                          <div>
                            <div className="font-sans text-[11px] text-slate-500">
                              {isDual ? 'Upper Spike Sell Trigger' : 'Limit Sell Trigger Price'}
                            </div>
                            <div className="mt-0.5 font-semibold text-indigo-800">
                              {formatINR(item.triggerPlan.primaryTriggerPx)} (+{item.triggerPlan.primaryTargetPct.toFixed(1)}%)
                            </div>
                          </div>
                          <div>
                            <div className="font-sans text-[11px] text-slate-500">
                              {isDual ? 'Profit-Lock Floor GTT' : 'Distance From Live'}
                            </div>
                            <div className="mt-0.5 font-semibold text-slate-900">
                              {isDual && item.triggerPlan.protectiveFloorPx
                                ? `${formatINR(item.triggerPlan.protectiveFloorPx)} (+${(item.triggerPlan.protectiveFloorPct ?? 6).toFixed(1)}%)`
                                : `+${item.triggerPlan.distanceToTriggerPct.toFixed(2)}% (${item.triggerPlan.intradayHitLikelihood})`}
                            </div>
                          </div>
                          <div>
                            <div className="font-sans text-[11px] text-slate-500">Entry Cost</div>
                            <div className="mt-0.5 font-semibold text-slate-700">
                              {formatINR(item.position.entryPx)}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 2C. STILL WORKING TOWARD TARGET */}
              {waitingLots.length > 0 && (
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Open Lots — Hold &amp; Standing GTT ({waitingLots.length})
                  </div>
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                          <th className="py-2.5 px-3.5">ETF</th>
                          <th className="py-2.5 px-3.5 text-right">Entry</th>
                          <th className="py-2.5 px-3.5 text-right">Current</th>
                          <th className="py-2.5 px-3.5 text-right">P&amp;L</th>
                          <th className="py-2.5 px-3.5 text-right">Standing GTT</th>
                          <th className="py-2.5 px-3.5">Status &amp; News Check</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {waitingLots.map((item) => (
                          <tr key={item.position.id} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-3.5">
                              <div className="font-mono font-semibold text-slate-900">
                                {item.position.symbol}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                Lot #{item.position.trancheNumber} · {item.position.units}u ·{' '}
                                {item.themeLabel}
                              </div>
                            </td>
                            <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-slate-700">
                              {formatINR(item.position.entryPx)}
                            </td>
                            <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-slate-900 font-medium">
                              {formatINR(item.livePx)}
                            </td>
                            <td
                              className={`py-2.5 px-3.5 text-right font-mono tabular-nums font-semibold ${
                                item.pnlPct >= 0 ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {formatPct(item.pnlPct)}
                            </td>
                            <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-slate-700">
                              {formatINR(item.triggerPlan.primaryTriggerPx)}
                            </td>
                            <td className="py-2.5 px-3.5 text-slate-600">
                              <div>
                                {item.isDipZone
                                  ? `Hold (down ${Math.abs(item.pnlPct).toFixed(1)}% — eligible for dip-add)`
                                  : `Hold (${r2(fund.targetProfitPct - item.pnlPct).toFixed(1)}% to target)`}
                              </div>
                              {item.newsGuidance && (
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  News ({item.newsGuidance.newsSentiment}): {item.newsGuidance.catalystSummary}
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* SECTION 3: PURCHASED ETF DAILY AI NOTES (STRICTLY 2 COMMENTS: 14-DAY SUMMARY + TODAY) */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <MessageSquareText className="w-3.5 h-3.5" />
              3. Purchased ETF Daily AI Commentary ({groupedPurchasedEtfs.length} Held{' '}
              {groupedPurchasedEtfs.length === 1 ? 'ETF' : 'ETFs'})
            </div>
            <div className="mt-0.5 text-xs text-slate-600">
              Every daily note is saved permanently per ETF. Shown here: only the{' '}
              <span className="font-medium text-slate-900">14-day rolling summary</span> and{' '}
              <span className="font-medium text-slate-900">today’s fresh note</span>.
            </div>
          </div>

          {groupedPurchasedEtfs.length > 0 && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={onRunMorningBriefing}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${busyAction === 'briefing' ? 'animate-spin' : ''}`}
              />
              {busyAction === 'briefing'
                ? 'Analyzing Held ETFs...'
                : todayBriefedCount === groupedPurchasedEtfs.length
                ? 'Update Today’s Notes'
                : `Generate Today’s Notes (${groupedPurchasedEtfs.length - todayBriefedCount} pending)`}
            </button>
          )}
        </div>

        <div className="divide-y divide-slate-100">
          {groupedPurchasedEtfs.length === 0 ? (
            <div className="p-6 text-center">
              <div className="text-sm font-medium text-slate-900">
                No purchased ETFs open right now
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Once you purchase an ETF, each day at {briefingTimeIst} IST the model will save a daily holding analysis against that ticker and show its 14-day memory summary plus today’s fresh comment here.
              </p>
            </div>
          ) : (
            groupedPurchasedEtfs.map((holding) => {
              const displayNote = holding.todayCommentary ?? holding.latestCommentary;
              const isFromToday = Boolean(holding.todayCommentary);
              const verdictMeta = displayNote
                ? formatHoldingVerdictLabel(displayNote.holdingVerdict)
                : null;
              const isHistoryOpen = expandedHistorySymbol === holding.symbol;

              return (
                <div key={holding.symbol} className="p-6 space-y-4">
                  {/* Top Row: ETF Identity + Tabular Metrics + Verdict */}
                  <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2">
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                      <span className="text-base font-bold font-mono text-slate-900">
                        {holding.symbol}
                      </span>
                      <span className="text-xs text-slate-500">{holding.themeLabel}</span>
                      <span className="text-xs text-slate-400">·</span>
                      <span className="text-xs font-mono tabular-nums text-slate-600">
                        {holding.lots.length} {holding.lots.length === 1 ? 'lot' : 'lots'}
                        {holding.lots.length > 1 && holding.readyLotsCount > 0
                          ? ` (${holding.readyLotsCount} ready ≥+${fund.targetProfitPct}%)`
                          : ''}{' '}
                        · {holding.totalUnits}u · Avg {formatINR(holding.avgEntryPx)} →{' '}
                        {formatINR(holding.livePx)}
                      </span>
                      <span className="text-xs text-slate-400">·</span>
                      <span
                        className={`text-xs font-mono tabular-nums font-semibold ${
                          holding.pnlPct >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {formatPct(holding.pnlPct)}
                      </span>
                      <span className="text-xs text-slate-400">·</span>
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        Held {holding.daysHeldMax}d · Target {formatINR(holding.closestTargetPx)}
                      </span>
                    </div>

                    {verdictMeta && (
                      <div className={`text-xs font-semibold whitespace-nowrap ${verdictMeta.colorClass}`}>
                        {verdictMeta.label}
                      </div>
                    )}
                  </div>

                  {/* Strictly 2 Comments Displayed: (1) Last 14-Day Summary, (2) Today's Fresh Analysis */}
                  {displayNote ? (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {/* Comment 1: 14-Day Rolling Context Summary */}
                      <div className="bg-slate-50 border border-slate-200/80 rounded-md p-4 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-800">
                            1. Last 14-Day Comment Summary
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {displayNote.priorCommentsCount === 0
                              ? 'Day 1 baseline · 0 prior notes'
                              : `${displayNote.priorCommentsCount} raw ${
                                  displayNote.priorCommentsCount === 1 ? 'note' : 'notes'
                                }${holding.prior14dDateSpan ? ` · ${holding.prior14dDateSpan}` : ''}`}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 leading-relaxed">
                          {displayNote.rolling14dSummary}
                        </p>
                      </div>

                      {/* Comment 2: Today's Fresh Analysis */}
                      <div className="bg-white border border-slate-200 rounded-md p-4 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-900">
                            2. {isFromToday ? `Today’s Analysis (${displayNote.commentDate})` : `Latest Analysis (${displayNote.commentDate})`}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {isFromToday
                              ? `${displayNote.briefingTimeIst} IST`
                              : 'Awaiting today’s 09:00 refresh'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-800 leading-relaxed">
                          {displayNote.dailyComment}
                        </p>
                        <div className="pt-1.5 border-t border-slate-100 space-y-1 text-[11px] text-slate-600">
                          <div>
                            <span className="font-semibold text-slate-800">Expected sell:</span>{' '}
                            {displayNote.expectedSellPlan}
                          </div>
                          <div>
                            <span className="font-semibold text-slate-800">Related news:</span>{' '}
                            {displayNote.newsImpactNote}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-slate-50 border border-slate-200/80 rounded-md px-4 py-3 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        No AI holding commentary saved for <span className="font-mono font-semibold text-slate-900">{holding.symbol}</span> yet. Run the {briefingTimeIst} IST morning briefing to generate its baseline 14-day context and today’s fresh note.
                      </span>
                    </div>
                  )}

                  {/* Subtle expandable audit trail of all saved daily comments for this ETF */}
                  {holding.allSavedNotes.length > 0 && (
                    <div className="pt-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedHistorySymbol(isHistoryOpen ? null : holding.symbol)
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                      >
                        {isHistoryOpen ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                        {isHistoryOpen
                          ? `Hide saved history for ${holding.symbol}`
                          : `View all saved comments for ${holding.symbol} (${holding.allSavedNotes.length})`}
                      </button>

                      {isHistoryOpen && (
                        <div className="mt-3 border border-slate-200 rounded-md divide-y divide-slate-100 bg-slate-50/50">
                          {holding.allSavedNotes.map((entry) => {
                            const v = formatHoldingVerdictLabel(entry.holdingVerdict);
                            return (
                              <div key={entry.id} className="px-4 py-3 space-y-1 text-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="font-mono text-[11px] text-slate-600 tabular-nums">
                                    <span className="font-semibold text-slate-900">
                                      {entry.commentDate}
                                    </span>{' '}
                                    · {entry.briefingTimeIst} IST · Live {formatINR(entry.livePx)} (
                                    {formatPct(entry.pnlPct)}) · Held {entry.daysHeldMax}d
                                  </div>
                                  <span className={`text-[11px] font-semibold ${v.colorClass}`}>
                                    {v.label}
                                  </span>
                                </div>
                                <p className="text-slate-800 leading-relaxed">
                                  {entry.dailyComment}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Quiet Under-the-Hood Links (kept minimal so Daily Update stays distraction-free) */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-slate-500">
        <div>
          Fund NAV:{' '}
          <span className="font-mono font-semibold text-slate-800">
            {formatINR(metrics.fundNav)}
          </span>{' '}
          · Active Strategy: ContextSix-ETF v1.4
        </div>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => onNavigate('selection')}
            className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 font-medium"
          >
            View full 75-ETF ranking &amp; audit
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('docs')}
            className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 font-medium"
          >
            How the model works
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
