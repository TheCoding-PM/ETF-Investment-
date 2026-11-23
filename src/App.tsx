import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  CheckCircle2,
  FileText,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Menu,
  Newspaper,
  SearchCheck,
  Users,
  X,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { DailyUpdateView } from './components/DailyUpdateView.tsx';
import { NewsAuditView } from './components/NewsAuditView.tsx';
import { CommandDeskView } from './components/CommandDeskView.tsx';
import { ContextSixView } from './components/ContextSixView.tsx';
import { AllocationView } from './components/AllocationView.tsx';
import { LedgerView } from './components/LedgerView.tsx';
import { PartnersConfigView } from './components/PartnersConfigView.tsx';
import { SimulationView } from './components/SimulationView.tsx';
import { DocumentationView } from './components/DocumentationView.tsx';
import { useCapitalGridData } from './hooks/useCapitalGridData.ts';
import {
  compoundReinvestmentPool,
  distributeDividendPool,
  executeBuyTranche,
  executeParkLiquid,
  initializeFundWorkspace,
  onboardPartnerSubscription,
  recordMonthlyAiSubscription,
  saveHoldingCommentariesBatch,
  saveNewsAuditRun,
  saveSignalRun,
  settlePartnerExit,
  settleSingleTrancheExit,
  sweepAllSixPercentExits,
  syncLiveTechnicalQuotes,
  syncUniverseToFund,
  updateFundSystemConfig,
  updateInstrumentQuote,
  type SaveHoldingCommentaryItem,
} from './lib/ledgerService.ts';
import { getEtfThemeCluster, parseNseEtfCsv } from './lib/universe.ts';
import {
  getIstMarketClockStatus,
  getTodayIstIsoDate,
  resolveNseTradeDate,
} from './lib/nseCalendar.ts';
import {
  computeFundMetrics,
  computeIntradaySellTriggerPlan,
  evaluateDD3XSignal,
  evaluateLiveLotStretchGuidance,
  formatINR,
  r2,
} from './lib/math.ts';
import {
  finalizeBatchRanking,
  isSignalRunCurrentForModel,
  isSignalRunV14,
} from './lib/signalAudit.ts';
import {
  DEFAULT_CONTEXTSIX_V12_CONTROLS,
  type AllocationDecision,
  type ContextSixV12Controls,
  type GroundingSource,
  type HoldingCommentaryTrigger,
  type HoldingVerdict,
  type LiquidSymbol,
  type NewsAuditItem,
  type NewsAuditRun,
  type NewsRiskStance,
  type PartnerAccount,
  type PartnerRole,
  type PositionNewsGuidance,
  type RankedETF,
  type RankingProgress,
  type TranchePosition,
} from './types/capitalgrid.ts';

type WorkspaceTab = 'daily' | 'news' | 'overview' | 'selection' | 'allocation' | 'simulation' | 'ledger' | 'partners' | 'docs';

const NAV_ITEMS: Array<{ id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'daily', label: 'Daily Update', icon: CheckCircle2 },
  { id: 'news', label: 'News Audit', icon: Newspaper },
  { id: 'overview', label: 'Command Desk', icon: LayoutDashboard },
  { id: 'selection', label: 'ContextSix-ETF', icon: SearchCheck },
  { id: 'allocation', label: 'DD3X-PARKING', icon: GitBranch },
  { id: 'simulation', label: 'Model Simulation', icon: Activity },
  { id: 'ledger', label: 'CapitalGrid Ledger', icon: BookOpen },
  { id: 'partners', label: 'Partners & Config', icon: Users },
  { id: 'docs', label: 'Documentation', icon: FileText },
];

function CapitalGridWorkspace() {
  const {
    user,
    authReady,
    authError,
    fundsLoaded,
    fund,
    instruments,
    signalRuns,
    newsAudits,
    holdingCommentaries,
    positions,
    ledger,
    partners,
    signInWithGoogle,
    signOutUser,
  } = useCapitalGridData();

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('daily');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [runDate, setRunDate] = useState<string>(getTodayIstIsoDate());
  const [selectedRunId, setSelectedRunId] = useState<string>('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [rankingProgress, setRankingProgress] = useState<RankingProgress | null>(null);
  const rankAbortRef = useRef<AbortController | null>(null);
  const autoNewsKeyRef = useRef<string | null>(null);
  const autoBriefingKeyRef = useRef<string | null>(null);
  const [apiDecisionOverride, setApiDecisionOverride] = useState<AllocationDecision | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [v12Controls, setV12Controls] = useState<ContextSixV12Controls>(
    DEFAULT_CONTEXTSIX_V12_CONTROLS
  );
  const [pickupTimeIst, setPickupTimeIst] = useState<string>('08:30');
  const [briefingTimeIst, setBriefingTimeIst] = useState<string>('09:00');
  const [autoPreMarketEnabled, setAutoPreMarketEnabled] = useState<boolean>(true);
  const [clockTick, setClockTick] = useState<number>(() => Date.now());

  // Load persisted ContextSix v1.2 controls per fund from localStorage
  useEffect(() => {
    if (!fund?.id) return;
    try {
      const raw = window.localStorage.getItem(`capitalgrid_v12_controls_${fund.id}`);
      if (!raw) {
        setV12Controls(DEFAULT_CONTEXTSIX_V12_CONTROLS);
        return;
      }
      const parsed = JSON.parse(raw) as Partial<ContextSixV12Controls>;
      const validStretchModes = new Set([
        'FIXED_TARGET',
        'ELITE_SMA10_UNCAPPED',
        'ELITE_SMA10_CAP10',
        'ELITE_SMA10_CAP12',
      ]);
      setV12Controls({
        minEntryScore: Number.isFinite(Number(parsed.minEntryScore))
          ? Math.max(0, Math.min(95, Number(parsed.minEntryScore)))
          : DEFAULT_CONTEXTSIX_V12_CONTROLS.minEntryScore,
        minDipScore: Number.isFinite(Number(parsed.minDipScore))
          ? Math.max(0, Math.min(95, Number(parsed.minDipScore)))
          : DEFAULT_CONTEXTSIX_V12_CONTROLS.minDipScore,
        minTurnoverCr: Number.isFinite(Number(parsed.minTurnoverCr))
          ? Math.max(0, Math.min(50, Number(parsed.minTurnoverCr)))
          : DEFAULT_CONTEXTSIX_V12_CONTROLS.minTurnoverCr,
        maxRsi14: Number.isFinite(Number(parsed.maxRsi14))
          ? Math.max(0, Math.min(95, Number(parsed.maxRsi14)))
          : DEFAULT_CONTEXTSIX_V12_CONTROLS.maxRsi14,
        requireUptrendSma200:
          typeof parsed.requireUptrendSma200 === 'boolean'
            ? parsed.requireUptrendSma200
            : DEFAULT_CONTEXTSIX_V12_CONTROLS.requireUptrendSma200,
        excludeOverseas:
          typeof parsed.excludeOverseas === 'boolean'
            ? parsed.excludeOverseas
            : DEFAULT_CONTEXTSIX_V12_CONTROLS.excludeOverseas,
        useIntradayLimitFill:
          typeof parsed.useIntradayLimitFill === 'boolean'
            ? parsed.useIntradayLimitFill
            : DEFAULT_CONTEXTSIX_V12_CONTROLS.useIntradayLimitFill,
        allowParkedMultiDip:
          typeof parsed.allowParkedMultiDip === 'boolean'
            ? parsed.allowParkedMultiDip
            : DEFAULT_CONTEXTSIX_V12_CONTROLS.allowParkedMultiDip,
        profitStretchMode:
          typeof parsed.profitStretchMode === 'string' &&
          validStretchModes.has(parsed.profitStretchMode)
            ? parsed.profitStretchMode
            : DEFAULT_CONTEXTSIX_V12_CONTROLS.profitStretchMode,
        maxEtfsPerTheme: Number.isFinite(Number(parsed.maxEtfsPerTheme))
          ? Math.max(0, Math.min(5, Math.round(Number(parsed.maxEtfsPerTheme))))
          : DEFAULT_CONTEXTSIX_V12_CONTROLS.maxEtfsPerTheme,
      });
    } catch {
      setV12Controls(DEFAULT_CONTEXTSIX_V12_CONTROLS);
    }
  }, [fund?.id]);

  const handleUpdateV12Controls = (next: ContextSixV12Controls) => {
    setV12Controls(next);
    setApiDecisionOverride(null);
    if (fund?.id) {
      try {
        window.localStorage.setItem(`capitalgrid_v12_controls_${fund.id}`, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
    }
  };

  // Load persisted pre-market news & 09:00 briefing schedule settings per fund
  useEffect(() => {
    if (!fund?.id) return;
    try {
      const savedTime = window.localStorage.getItem(`capitalgrid_news_pickup_${fund.id}`);
      if (savedTime && /^\d{2}:\d{2}$/.test(savedTime)) {
        setPickupTimeIst(savedTime);
      } else {
        setPickupTimeIst('08:30');
      }
      const savedBriefing = window.localStorage.getItem(`capitalgrid_news_briefing_${fund.id}`);
      if (savedBriefing && /^\d{2}:\d{2}$/.test(savedBriefing)) {
        setBriefingTimeIst(savedBriefing);
      } else {
        setBriefingTimeIst('09:00');
      }
      const savedAuto = window.localStorage.getItem(`capitalgrid_news_auto_${fund.id}`);
      setAutoPreMarketEnabled(savedAuto !== 'false');
    } catch {
      setPickupTimeIst('08:30');
      setBriefingTimeIst('09:00');
      setAutoPreMarketEnabled(true);
    }
  }, [fund?.id]);

  // Refresh IST market clock every 60s so 08:30 news pickup and 09:00 briefing trigger on time
  useEffect(() => {
    const id = window.setInterval(() => setClockTick(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const clockStatus = useMemo(() => {
    void clockTick;
    return getIstMarketClockStatus(pickupTimeIst, briefingTimeIst);
  }, [pickupTimeIst, briefingTimeIst, clockTick]);

  const handleChangePickupTime = (hhmm: string) => {
    setPickupTimeIst(hhmm);
    if (fund?.id) {
      try {
        window.localStorage.setItem(`capitalgrid_news_pickup_${fund.id}`, hhmm);
      } catch {
        // Ignore storage quota errors
      }
    }
  };

  const handleChangeBriefingTime = (hhmm: string) => {
    setBriefingTimeIst(hhmm);
    if (fund?.id) {
      try {
        window.localStorage.setItem(`capitalgrid_news_briefing_${fund.id}`, hhmm);
      } catch {
        // Ignore storage quota errors
      }
    }
  };

  const handleToggleAutoPreMarket = (enabled: boolean) => {
    setAutoPreMarketEnabled(enabled);
    if (fund?.id) {
      try {
        window.localStorage.setItem(`capitalgrid_news_auto_${fund.id}`, String(enabled));
      } catch {
        // Ignore storage quota errors
      }
    }
  };

  // Setup state when user has no fund yet
  const [initFundName, setInitFundName] = useState('CapitalGrid-ETF Core Fund');
  const [initCapital, setInitCapital] = useState('100000');
  const [initDBase, setInitDBase] = useState('4000');
  const [initLiquid, setInitLiquid] = useState<LiquidSymbol>('LIQUIDBEES');

  const showNotice = (kind: 'success' | 'error', text: string) => {
    setNotice({ kind, text });
  };

  const tradeDateInfo = useMemo(() => resolveNseTradeDate(runDate), [runDate]);
  const activeInstruments = useMemo(
    () => instruments.filter((i) => i.activeFlag),
    [instruments]
  );

  // Saved run matching the resolved last NSE working day (prefer current v1.4 model & full universe)
  const effectiveDateSavedRun = useMemo(() => {
    const matches = signalRuns.filter((r) => r.runDate === tradeDateInfo.effectiveTradeDate);
    if (matches.length === 0) return null;
    return (
      matches.find(
        (r) =>
          isSignalRunCurrentForModel(r, v12Controls) &&
          r.rankedEtfs.length === activeInstruments.length
      ) ??
      matches.find(
        (r) => isSignalRunV14(r) && r.rankedEtfs.length === activeInstruments.length
      ) ??
      matches.find((r) => r.rankedEtfs.length === activeInstruments.length) ??
      matches[0]
    );
  }, [signalRuns, tradeDateInfo.effectiveTradeDate, activeInstruments.length, v12Controls]);

  const isEffectiveRunOutdated = useMemo(() => {
    if (!effectiveDateSavedRun) return false;
    return !isSignalRunCurrentForModel(effectiveDateSavedRun, v12Controls);
  }, [effectiveDateSavedRun, v12Controls]);

  const hasFreshEffectiveRun = useMemo(() => {
    return Boolean(
      effectiveDateSavedRun &&
        effectiveDateSavedRun.rankedEtfs.length === activeInstruments.length &&
        isSignalRunCurrentForModel(effectiveDateSavedRun, v12Controls)
    );
  }, [effectiveDateSavedRun, activeInstruments.length, v12Controls]);

  const latestRun = useMemo(() => {
    if (selectedRunId) {
      return signalRuns.find((r) => r.id === selectedRunId) ?? signalRuns[0] ?? null;
    }
    if (tradeDateInfo.isMarketClosed && effectiveDateSavedRun) {
      return effectiveDateSavedRun;
    }
    return signalRuns[0] ?? null;
  }, [selectedRunId, signalRuns, tradeDateInfo.isMarketClosed, effectiveDateSavedRun]);

  const isLatestRunSyncedWithTodayNews = useMemo(() => {
    const todayAudit = newsAudits.find((a) => a.auditDate === clockStatus.istDate) ?? null;
    if (!todayAudit) return true; // No today news audit yet to sync against
    if (!latestRun) return false;
    const hasExplicitNewsTag = (latestRun.auditReport?.newsCatalysts ?? []).some((c) =>
      c.includes(`08:30 News Audit ${todayAudit.auditDate}`)
    );
    if (!hasExplicitNewsTag) return false;
    const runTs = latestRun.createdAtMs ?? 0;
    const newsTs = todayAudit.createdAtMs ?? 0;
    if (runTs > 0 && newsTs > 0 && newsTs > runTs) return false;
    return true;
  }, [latestRun, newsAudits, clockStatus.istDate]);

  const autoRefreshedLegacyKeyRef = useRef<string | null>(null);

  const metrics = useMemo(() => {
    if (!fund) return null;
    return computeFundMetrics(fund, instruments, positions, partners);
  }, [fund, instruments, positions, partners]);

  const effectiveRankedEtfs = useMemo(() => {
    if (!latestRun) return [];
    const overseasSet = new Set(
      instruments
        .filter(
          (i) =>
            i.isOverseas ||
            i.category === 'International' ||
            i.category === 'Global'
        )
        .map((i) => i.symbol)
    );
    return latestRun.rankedEtfs.map((e) => {
      if (v12Controls.excludeOverseas && overseasSet.has(e.symbol) && !e.inav_veto_flag) {
        return {
          ...e,
          inav_veto_flag: true,
          veto_reason: e.veto_reason || 'RBI Overseas Cap Exclusion (v1.2)',
        };
      }
      return e;
    });
  }, [latestRun, instruments, v12Controls.excludeOverseas]);

  const themeBySymbol = useMemo(() => {
    const map: Record<string, string> = {};
    for (const i of instruments) {
      map[i.symbol] = getEtfThemeCluster(i.symbol, i.underlyingIndex, i.category);
    }
    return map;
  }, [instruments]);

  const openPositions = useMemo(
    () => positions.filter((p) => p.status === 'OPEN'),
    [positions]
  );

  const localDecision = useMemo(() => {
    if (!fund || !latestRun) return null;
    const prices: Record<string, number> = {};
    for (const i of instruments) prices[i.symbol] = i.closePx;

    return evaluateDD3XSignal({
      d_base: fund.dBase,
      cap_multiplier: fund.capMultiplier,
      dip_trigger_pct: fund.dipTriggerPct,
      target_profit_pct: fund.targetProfitPct,
      liquid_symbol: fund.liquidSymbol,
      min_entry_score: v12Controls.minEntryScore,
      min_dip_score: v12Controls.minDipScore,
      avoid_peak_revisit: v12Controls.allowParkedMultiDip,
      max_etfs_per_theme: v12Controls.maxEtfsPerTheme,
      theme_by_symbol: themeBySymbol,
      parked_reserve_inr: v12Controls.allowParkedMultiDip
        ? Math.max(0, r2(fund.liquidBalance - fund.dBase))
        : 0,
      ranked_etfs: effectiveRankedEtfs,
      prices,
      open_lots: openPositions.map((p) => ({
        position_id: p.id,
        symbol: p.symbol,
        entry_px: p.entryPx,
        cost: p.investedAmt,
        entry_date: p.entryDate,
        createdAtMs: p.createdAtMs,
      })),
    });
  }, [fund, latestRun, instruments, openPositions, v12Controls, effectiveRankedEtfs, themeBySymbol]);

  const activeDecision = apiDecisionOverride ?? localDecision;

  const postJsonWithRetry = async <T,>(
    url: string,
    payload: unknown,
    signal: AbortSignal,
    maxAttempts = 2
  ): Promise<T> => {
    let lastError: Error | null = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const resp = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
        signal,
      });

      const rawText = await resp.text();
      let parsed: (T & { error?: string }) | null = null;
      try {
        parsed = JSON.parse(rawText) as T & { error?: string };
      } catch {
        const titleMatch = rawText.match(/<title[^>]*>([^<]{1,80})<\/title>/i);
        const hint = titleMatch ? ` (${titleMatch[1].trim()})` : '';
        lastError = new Error(
          `API returned non-JSON response (HTTP ${resp.status}${hint}). Please refresh the preview or retry.`
        );
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 700));
          continue;
        }
        throw lastError;
      }

      if (!resp.ok) {
        const msg = String(parsed?.error || `Request failed (HTTP ${resp.status}).`);
        if ((resp.status === 502 || resp.status === 503 || resp.status === 504) && attempt < maxAttempts) {
          lastError = new Error(msg);
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        throw new Error(msg);
      }

      return parsed as T;
    }
    throw lastError ?? new Error('Request failed.');
  };

  const handleCancelRanking = () => {
    rankAbortRef.current?.abort();
    rankAbortRef.current = null;
  };

  // Trigger 1: ContextSix-ETF Batch-Wise Selection via Server-Side Gemini + Google Search
  // Runs in fast 10-ETF batches with a live X / 75 counter so it never times out.
  const handleRunRanking = async (
    forceRefresh = false,
    options?: { newsAudit?: NewsAuditRun | null; keepBusy?: boolean; suppressNotice?: boolean }
  ): Promise<RankedETF[] | null> => {
    if (!fund || !user) return null;
    if (!options?.suppressNotice) setNotice(null);
    setApiDecisionOverride(null);

    // If NSE is closed (weekend/holiday) and we already have a FRESH v1.4 full-universe run
    // matching current controls for the last NSE working day, surface it unless user asks to re-run.
    if (!forceRefresh && tradeDateInfo.isMarketClosed && hasFreshEffectiveRun && effectiveDateSavedRun) {
      setSelectedRunId(effectiveDateSavedRun.id);
      if (!options?.suppressNotice) {
        showNotice(
          'success',
          `NSE is closed on ${tradeDateInfo.requestedDayLabel} (${tradeDateInfo.closureReason}). Showing current ContextSix-ETF v1.4 results for the last working day: ${tradeDateInfo.effectiveDayLabel} (${tradeDateInfo.effectiveTradeDate}).`
        );
      }
      return effectiveDateSavedRun.rankedEtfs;
    }

    const totalCount = activeInstruments.length;
    if (totalCount === 0) {
      if (!options?.suppressNotice) {
        showNotice('error', 'No active ETFs in workspace. Click Sync 75 ETFs first.');
      }
      return null;
    }

    const BATCH_SIZE = 10;
    const batches: typeof activeInstruments[] = [];
    for (let i = 0; i < totalCount; i += BATCH_SIZE) {
      batches.push(activeInstruments.slice(i, i + BATCH_SIZE));
    }

    const controller = new AbortController();
    rankAbortRef.current = controller;
    const startedAtMs = Date.now();
    setBusyAction('rank');
    setRankingProgress({
      phase: 'macro',
      requestedDate: tradeDateInfo.requestedDate,
      effectiveTradeDate: tradeDateInfo.effectiveTradeDate,
      effectiveDayLabel: tradeDateInfo.effectiveDayLabel,
      isMarketClosed: tradeDateInfo.isMarketClosed,
      closureReason: tradeDateInfo.closureReason,
      completedCount: 0,
      totalCount,
      currentBatch: 0,
      totalBatches: batches.length,
      activeBatchSymbols: [],
      macroHeadline: null,
      geminiModel: null,
      searchGrounded: null,
      newsSourcesCount: 0,
      searchQueriesCount: 0,
      scoredPreview: [],
    });

    try {
      // Pick the freshest verified 08:30 IST Pre-Market News Audit (preferring today's IST date)
      const activeNewsForRanking =
        options?.newsAudit ??
        newsAudits.find((a) => a.auditDate === clockStatus.istDate) ??
        newsAudits[0] ??
        null;

      const premarketNewsAuditPayload =
        activeNewsForRanking && activeNewsForRanking.items.length > 0
          ? {
              audit_date: activeNewsForRanking.auditDate,
              pickup_time_ist: activeNewsForRanking.pickupTimeIst,
              overall_risk_stance: activeNewsForRanking.overallRiskStance,
              market_regime_headline: activeNewsForRanking.marketRegimeHeadline,
              global_cues_summary: activeNewsForRanking.globalCuesSummary,
              india_macro_summary: activeNewsForRanking.indiaMacroSummary,
              anti_greed_policy_note: activeNewsForRanking.antiGreedPolicyNote,
              items: activeNewsForRanking.items.slice(0, 12).map((it) => ({
                headline: it.headline,
                what_we_understood: it.whatWeUnderstood,
                how_it_helps_model: it.howItHelpsModel,
                impact_action: it.impactAction,
                impacted_symbols: it.impactedSymbols,
              })),
              search_queries: activeNewsForRanking.searchQueries,
              grounding_sources: activeNewsForRanking.groundingSources,
            }
          : undefined;

      // Flatten per-ETF signals from today's 08:30 News Audit (matching BOTH direct symbols AND impacted themes across all 75 ETFs)
      const premarketSymbolSignals: Array<{
        symbol: string;
        impact_action: string;
        headline: string;
        understood: string;
      }> = [];
      if (activeNewsForRanking) {
        const seenSignalKey = new Set<string>();
        const pushSignal = (
          sym: string,
          impact_action: string,
          headline: string,
          understood: string
        ) => {
          const cleanSym = sym.trim().toUpperCase();
          if (!cleanSym) return;
          const key = `${cleanSym}::${impact_action}::${headline.slice(0, 60)}`;
          if (seenSignalKey.has(key)) return;
          seenSignalKey.add(key);
          premarketSymbolSignals.push({
            symbol: cleanSym,
            impact_action,
            headline,
            understood,
          });
        };

        const etfSearchMeta = activeInstruments.map((inst) => {
          const cluster = getEtfThemeCluster(inst.symbol, inst.underlyingIndex, inst.category);
          const haystack = `${inst.symbol} ${cluster} ${inst.category} ${inst.underlyingIndex} ${inst.name}`
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, ' ');
          return { symbol: inst.symbol.toUpperCase(), cluster: cluster.toLowerCase(), haystack };
        });

        for (const it of activeNewsForRanking.items) {
          for (const rawSym of it.impactedSymbols ?? []) {
            pushSignal(String(rawSym || ''), it.impactAction, it.headline, it.whatWeUnderstood);
          }
          // Expand impacted themes (e.g. "Gold", "IT", "PSU Banks", "Pharma") to every matching ETF in the 75-ETF universe
          for (const rawTheme of it.impactedThemes ?? []) {
            const normTheme = String(rawTheme || '')
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, ' ')
              .trim();
            if (!normTheme || normTheme.length < 2) continue;
            // Avoid matching overly broad catch-all labels like "broad market" or "india" as a hard single-sector signal
            if (
              normTheme === 'broad market' ||
              normTheme === 'india' ||
              normTheme === 'global' ||
              normTheme === 'macro'
            ) {
              continue;
            }
            const tokens = normTheme.split(/\s+/).filter((t) => t.length >= 2);
            if (tokens.length === 0) continue;
            for (const meta of etfSearchMeta) {
              const matched =
                meta.cluster.includes(normTheme.replace(/\s+/g, '_')) ||
                meta.haystack.includes(` ${normTheme} `) ||
                meta.haystack.startsWith(`${normTheme} `) ||
                (tokens.length >= 1 && tokens.every((tok) => meta.haystack.includes(` ${tok} `) || meta.haystack.startsWith(`${tok} `)));
              if (matched) {
                pushSignal(meta.symbol, it.impactAction, it.headline, it.whatWeUnderstood);
              }
            }
          }
        }
      }
      const premarketNewsContextPayload = activeNewsForRanking
        ? {
            audit_date: activeNewsForRanking.auditDate,
            risk_stance: activeNewsForRanking.overallRiskStance,
            symbol_signals: premarketSymbolSignals,
          }
        : undefined;

      // Phase 1: Live News & Macro Research (~3s, directly consuming 08:30 News Audit when available)
      const macroData = await postJsonWithRetry<{
        requested_date: string;
        effective_trade_date: string;
        effective_day_label: string;
        is_market_closed: boolean;
        closure_reason: string | null;
        macro_regime_headline: string;
        news_catalysts_checked: string[];
        sector_stance_brief: string;
        macro_veto_sectors: string[];
        gemini_model: string;
        search_grounded: boolean;
        search_queries: string[];
        grounding_sources: GroundingSource[];
        grounded_claims_count: number;
        used_premarket_news_audit_date?: string;
        live_quotes?: Record<
          string,
          {
            close: number;
            sma200: number;
            rsi2: number;
            rsi14: number;
            mfi14: number;
            turnover20dCr: number;
            asOfDate: string;
          }
        >;
        live_technicals_count?: number;
      }>(
        '/api/v1/selection/macro-research',
        {
          run_date: tradeDateInfo.requestedDate,
          premarket_news_audit: premarketNewsAuditPayload,
        },
        controller.signal,
        2
      );

      const liveQuotes = macroData.live_quotes ?? {};

      const resolvedRunDate = String(
        macroData.effective_trade_date || tradeDateInfo.effectiveTradeDate
      );
      const effectiveDayLabel = String(
        macroData.effective_day_label || tradeDateInfo.effectiveDayLabel
      );
      const macroHeadline = String(macroData.macro_regime_headline || '');
      const newsCatalysts = Array.isArray(macroData.news_catalysts_checked)
        ? macroData.news_catalysts_checked
        : [];
      const sectorBrief = String(macroData.sector_stance_brief || '');
      const macroVetoSectors = Array.isArray(macroData.macro_veto_sectors)
        ? macroData.macro_veto_sectors
        : [];
      const searchQueries = Array.isArray(macroData.search_queries) ? macroData.search_queries : [];
      const groundingSources = Array.isArray(macroData.grounding_sources)
        ? macroData.grounding_sources
        : [];
      const groundedClaimsCount = Number(macroData.grounded_claims_count) || 0;
      const searchGrounded = Boolean(macroData.search_grounded);
      const geminiModel = String(macroData.gemini_model || 'gemini-4-hydrogen');

      // Phase 2: Sequential 10-ETF Batches with Live Counter (10/75 -> 20/75 -> ... -> 75/75)
      const aiScoredMap = new Map<string, RankedETF>();

      const toPayloadEtfs = (list: typeof activeInstruments) =>
        list.map((i) => ({
          symbol: i.symbol,
          name: i.name,
          category: i.category,
          is_overseas: i.isOverseas,
          close_px: i.closePx,
          inav_px: i.inavPx,
          rsi_2: i.rsi2,
          sma_200: i.sma200,
        }));

      for (let batchIdx = 0; batchIdx < batches.length; batchIdx++) {
        const batchEtfs = batches[batchIdx];
        setRankingProgress({
          phase: 'scoring',
          requestedDate: tradeDateInfo.requestedDate,
          effectiveTradeDate: resolvedRunDate,
          effectiveDayLabel,
          isMarketClosed: Boolean(macroData.is_market_closed),
          closureReason: macroData.closure_reason ?? tradeDateInfo.closureReason,
          completedCount: aiScoredMap.size,
          totalCount,
          currentBatch: batchIdx + 1,
          totalBatches: batches.length,
          activeBatchSymbols: batchEtfs.map((e) => e.symbol),
          macroHeadline,
          geminiModel,
          searchGrounded,
          newsSourcesCount: groundingSources.length,
          searchQueriesCount: searchQueries.length,
          scoredPreview: Array.from(aiScoredMap.values()),
        });

        const batchData = await postJsonWithRetry<{
          ranked_etfs: RankedETF[];
          gemini_model: string;
        }>(
          '/api/v1/selection/score-batch',
          {
            effective_trade_date: resolvedRunDate,
            effective_day_label: effectiveDayLabel,
            macro_regime_headline: macroHeadline,
            news_catalysts_checked: newsCatalysts,
            sector_stance_brief: sectorBrief,
            macro_veto_sectors: macroVetoSectors,
            batch_label: `Batch ${batchIdx + 1}/${batches.length}`,
            v12_controls: {
              minEntryScore: v12Controls.minEntryScore,
              minDipScore: v12Controls.minDipScore,
              minTurnoverCr: v12Controls.minTurnoverCr,
              maxRsi14: v12Controls.maxRsi14,
              requireUptrendSma200: v12Controls.requireUptrendSma200,
              excludeOverseas: v12Controls.excludeOverseas,
              maxEtfsPerTheme: v12Controls.maxEtfsPerTheme,
              profitStretchMode: v12Controls.profitStretchMode,
            },
            premarket_news_context: premarketNewsContextPayload,
            etfs: toPayloadEtfs(batchEtfs),
          },
          controller.signal,
          2
        );

        if (Array.isArray(batchData.ranked_etfs)) {
          for (const item of batchData.ranked_etfs) {
            if (item && typeof item.symbol === 'string') {
              aiScoredMap.set(item.symbol.trim().toUpperCase(), {
                ...item,
                ai_verified: true,
              });
            }
          }
        }

        // Update live counter immediately after batch completes
        setRankingProgress({
          phase: 'scoring',
          requestedDate: tradeDateInfo.requestedDate,
          effectiveTradeDate: resolvedRunDate,
          effectiveDayLabel,
          isMarketClosed: Boolean(macroData.is_market_closed),
          closureReason: macroData.closure_reason ?? tradeDateInfo.closureReason,
          completedCount: aiScoredMap.size,
          totalCount,
          currentBatch: batchIdx + 1,
          totalBatches: batches.length,
          activeBatchSymbols: batchEtfs.map((e) => e.symbol),
          macroHeadline,
          geminiModel,
          searchGrounded,
          newsSourcesCount: groundingSources.length,
          searchQueriesCount: searchQueries.length,
          scoredPreview: Array.from(aiScoredMap.values()),
        });
      }

      // Optional Completion Pass if Gemini omitted any ticker across batches
      let passesExecuted = 1;
      const omittedEtfs = activeInstruments.filter((i) => !aiScoredMap.has(i.symbol));
      if (omittedEtfs.length > 0 && omittedEtfs.length <= 30) {
        passesExecuted = 2;
        setRankingProgress({
          phase: 'completing',
          requestedDate: tradeDateInfo.requestedDate,
          effectiveTradeDate: resolvedRunDate,
          effectiveDayLabel,
          isMarketClosed: Boolean(macroData.is_market_closed),
          closureReason: macroData.closure_reason ?? tradeDateInfo.closureReason,
          completedCount: aiScoredMap.size,
          totalCount,
          currentBatch: batches.length,
          totalBatches: batches.length,
          activeBatchSymbols: omittedEtfs.map((e) => e.symbol),
          macroHeadline,
          geminiModel,
          searchGrounded,
          newsSourcesCount: groundingSources.length,
          searchQueriesCount: searchQueries.length,
          scoredPreview: Array.from(aiScoredMap.values()),
        });

        try {
          const completionData = await postJsonWithRetry<{ ranked_etfs: RankedETF[] }>(
            '/api/v1/selection/score-batch',
            {
              effective_trade_date: resolvedRunDate,
              effective_day_label: effectiveDayLabel,
              macro_regime_headline: macroHeadline,
              news_catalysts_checked: newsCatalysts,
              sector_stance_brief: sectorBrief,
              macro_veto_sectors: macroVetoSectors,
              batch_label: 'Completion Pass',
              v12_controls: {
                minEntryScore: v12Controls.minEntryScore,
                minDipScore: v12Controls.minDipScore,
                minTurnoverCr: v12Controls.minTurnoverCr,
                maxRsi14: v12Controls.maxRsi14,
                requireUptrendSma200: v12Controls.requireUptrendSma200,
                excludeOverseas: v12Controls.excludeOverseas,
                maxEtfsPerTheme: v12Controls.maxEtfsPerTheme,
                profitStretchMode: v12Controls.profitStretchMode,
              },
              premarket_news_context: premarketNewsContextPayload,
              etfs: toPayloadEtfs(omittedEtfs),
            },
            controller.signal,
            2
          );
          if (Array.isArray(completionData.ranked_etfs)) {
            for (const item of completionData.ranked_etfs) {
              if (item && typeof item.symbol === 'string') {
                aiScoredMap.set(item.symbol.trim().toUpperCase(), {
                  ...item,
                  ai_verified: true,
                });
              }
            }
          }
        } catch {
          // Any remaining omitted ticker will be honestly flagged ai_verified: false in auditReport
        }
      }

      // Phase 3: Deterministic Finalize + Full Audit Report + Firestore Persistence
      setRankingProgress({
        phase: 'saving',
        requestedDate: tradeDateInfo.requestedDate,
        effectiveTradeDate: resolvedRunDate,
        effectiveDayLabel,
        isMarketClosed: Boolean(macroData.is_market_closed),
        closureReason: macroData.closure_reason ?? tradeDateInfo.closureReason,
        completedCount: totalCount,
        totalCount,
        currentBatch: batches.length,
        totalBatches: batches.length,
        activeBatchSymbols: [],
        macroHeadline,
        geminiModel,
        searchGrounded,
        newsSourcesCount: groundingSources.length,
        searchQueriesCount: searchQueries.length,
        scoredPreview: Array.from(aiScoredMap.values()),
      });

      const { rankedEtfs, auditReport } = await finalizeBatchRanking({
        requestedDate: tradeDateInfo.requestedDate,
        effectiveTradeDate: resolvedRunDate,
        isMarketClosed: Boolean(macroData.is_market_closed),
        closureReason: macroData.closure_reason ?? tradeDateInfo.closureReason,
        searchGrounded,
        passesExecuted,
        instruments: activeInstruments,
        aiScoredMap,
        searchQueries,
        newsCatalysts,
        groundedClaimsCount,
        latencyMs: Date.now() - startedAtMs,
        v12Controls,
      });

      const savedRunId = await saveSignalRun({
        fundId: fund.id,
        ownerId: user.uid,
        runDate: resolvedRunDate,
        macroRegimeHeadline: macroHeadline,
        geminiModel,
        rankedEtfs,
        groundingSources,
        auditReport,
      });

      let quotesUpdated = 0;
      if (Object.keys(liveQuotes).length > 0) {
        quotesUpdated = await syncLiveTechnicalQuotes({
          fundId: fund.id,
          instruments: activeInstruments,
          liveQuotes,
        });
      }

      setSelectedRunId(savedRunId);

      const closedPrefix = macroData.is_market_closed
        ? `NSE closed on ${tradeDateInfo.requestedDayLabel} (${macroData.closure_reason || tradeDateInfo.closureReason}) — refreshed last working day ${effectiveDayLabel} (${resolvedRunDate}) on ContextSix v1.4. `
        : '';
      const newsUsedSuffix = macroData.used_premarket_news_audit_date
        ? ` Integrated ${pickupTimeIst} Pre-Market News (${macroData.used_premarket_news_audit_date}).`
        : '';
      const techSuffix =
        quotesUpdated > 0 ? ` Synced live close/200-SMA/RSI-2 for ${quotesUpdated} ETFs.` : '';

      if (!options?.suppressNotice) {
        showNotice(
          'success',
          !searchGrounded
            ? `${closedPrefix}Completed ${auditReport.aiScoredCount}/${totalCount} ETFs across ${batches.length} batches via ${geminiModel} and saved full audit to Firestore.${newsUsedSuffix}${techSuffix}`
            : `${closedPrefix}Completed ${auditReport.aiScoredCount}/${totalCount} ETFs across ${batches.length} batches with ${groundingSources.length} verified news sources and saved full audit to Firestore.${newsUsedSuffix}${techSuffix}`
        );
      }
      return rankedEtfs;
    } catch (err: unknown) {
      if (!options?.suppressNotice) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          showNotice('error', 'Ranking run stopped before completion.');
        } else {
          showNotice('error', err instanceof Error ? err.message : 'Failed to run ranking.');
        }
      }
      return null;
    } finally {
      rankAbortRef.current = null;
      setRankingProgress(null);
      if (!options?.keepBusy) {
        setBusyAction(null);
      }
    }
  };

  // Automatically refresh a legacy (pre-v1.4) saved run for the resolved last working day (e.g. Friday)
  // once per session so the user immediately gets the upgraded 4-rule RSI/Uptrend/Theme-Cap ranking.
  useEffect(() => {
    if (!fund || !user || !fundsLoaded || activeInstruments.length === 0 || busyAction !== null) {
      return;
    }
    if (!effectiveDateSavedRun || isSignalRunV14(effectiveDateSavedRun)) {
      return;
    }
    const key = `${fund.id}:${tradeDateInfo.effectiveTradeDate}`;
    if (autoRefreshedLegacyKeyRef.current === key) {
      return;
    }
    autoRefreshedLegacyKeyRef.current = key;
    void handleRunRanking(true);
  }, [
    fund?.id,
    user?.uid,
    fundsLoaded,
    activeInstruments.length,
    busyAction,
    effectiveDateSavedRun,
    tradeDateInfo.effectiveTradeDate,
  ]);

  // Stage 1 (08:30 IST): Strict Pre-Market News Reading & Audit (runs via server-side live wires + Gemini)
  const handleRunPreMarketNews = async (
    triggeredBy: 'PREMARKET_AUTO' | 'MANUAL_PREMARKET' | 'INTRADAY_REFRESH' = 'MANUAL_PREMARKET',
    options?: { keepBusy?: boolean; suppressNotice?: boolean }
  ): Promise<NewsAuditRun | null> => {
    if (!fund || !user) return null;
    if (!options?.suppressNotice) setNotice(null);
    setBusyAction('news');

    const controller = new AbortController();
    try {
      const instMap = new Map(activeInstruments.map((i) => [i.symbol, i]));
      const openPayload = openPositions.map((pos) => {
        const inst = instMap.get(pos.symbol);
        const livePx = inst?.closePx ?? pos.entryPx;
        const pnlPct = pos.entryPx > 0 ? r2(((livePx - pos.entryPx) / pos.entryPx) * 100) : 0;
        const targetPx = r2(pos.entryPx * (1 + fund.targetProfitPct / 100));
        return {
          symbol: pos.symbol,
          name: inst?.name ?? pos.symbol,
          category: inst?.category ?? 'ETF',
          theme: themeBySymbol[pos.symbol] ?? inst?.category ?? 'ETF',
          entry_px: pos.entryPx,
          live_px: livePx,
          pnl_pct: pnlPct,
          target_px: targetPx,
        };
      });

      const candidatePayload = effectiveRankedEtfs
        .filter((e) => !e.inav_veto_flag)
        .slice(0, 8)
        .map((e) => {
          const inst = instMap.get(e.symbol);
          return {
            symbol: e.symbol,
            category: inst?.category ?? 'ETF',
            theme: themeBySymbol[e.symbol] ?? inst?.category ?? 'ETF',
            score: e.context_score,
          };
        });

      const data = await postJsonWithRetry<{
        audit_date: string;
        pickup_time_ist: string;
        triggered_by: 'PREMARKET_AUTO' | 'MANUAL_PREMARKET' | 'INTRADAY_REFRESH';
        market_window_label: string;
        market_regime_headline: string;
        global_cues_summary: string;
        india_macro_summary: string;
        overall_risk_stance: NewsRiskStance;
        anti_greed_policy_note: string;
        items: NewsAuditItem[];
        position_guidance: PositionNewsGuidance[];
        search_queries: string[];
        grounding_sources: GroundingSource[];
        grounded_claims_count: number;
        gemini_model: string;
        search_grounded: boolean;
        evaluated_at_iso: string;
      }>(
        '/api/v1/news/premarket-audit',
        {
          audit_date: clockStatus.istDate,
          pickup_time_ist: pickupTimeIst,
          triggered_by: triggeredBy,
          open_positions: openPayload,
          top_candidates: candidatePayload,
        },
        controller.signal
      );

      const savedId = await saveNewsAuditRun({
        fundId: fund.id,
        ownerId: user.uid,
        auditDate: data.audit_date || clockStatus.istDate,
        pickupTimeIst: data.pickup_time_ist || pickupTimeIst,
        triggeredBy: data.triggered_by || triggeredBy,
        marketWindowLabel: data.market_window_label || clockStatus.windowLabel,
        marketRegimeHeadline: data.market_regime_headline,
        globalCuesSummary: data.global_cues_summary,
        indiaMacroSummary: data.india_macro_summary,
        overallRiskStance: data.overall_risk_stance,
        antiGreedPolicyNote: data.anti_greed_policy_note,
        items: data.items ?? [],
        positionGuidance: data.position_guidance ?? [],
        searchQueries: data.search_queries ?? [],
        groundingSources: data.grounding_sources ?? [],
        groundedClaimsCount: data.grounded_claims_count ?? 0,
        geminiModel: data.gemini_model,
        searchGrounded: Boolean(data.search_grounded),
        evaluatedAtIso: data.evaluated_at_iso || new Date().toISOString(),
      });

      const savedAudit: NewsAuditRun = {
        id: savedId,
        fundId: fund.id,
        ownerId: user.uid,
        auditDate: data.audit_date || clockStatus.istDate,
        pickupTimeIst: data.pickup_time_ist || pickupTimeIst,
        triggeredBy: data.triggered_by || triggeredBy,
        marketWindowLabel: data.market_window_label || clockStatus.windowLabel,
        marketRegimeHeadline: data.market_regime_headline,
        globalCuesSummary: data.global_cues_summary,
        indiaMacroSummary: data.india_macro_summary,
        overallRiskStance: data.overall_risk_stance,
        antiGreedPolicyNote: data.anti_greed_policy_note,
        items: data.items ?? [],
        positionGuidance: data.position_guidance ?? [],
        searchQueries: data.search_queries ?? [],
        groundingSources: data.grounding_sources ?? [],
        groundedClaimsCount: data.grounded_claims_count ?? 0,
        geminiModel: data.gemini_model,
        searchGrounded: Boolean(data.search_grounded),
        evaluatedAtIso: data.evaluated_at_iso || new Date().toISOString(),
        createdAtMs: Date.now(),
      };

      if (!options?.suppressNotice) {
        showNotice(
          'success',
          `Pre-Market News Audit saved for ${savedAudit.auditDate} (${savedAudit.items.length} stories analyzed, ${savedAudit.groundingSources.length} verified sources, stance: ${savedAudit.overallRiskStance}).`
        );
      }
      return savedAudit;
    } catch (err: unknown) {
      if (!options?.suppressNotice) {
        showNotice(
          'error',
          err instanceof Error ? err.message : 'Failed to run pre-market news audit.'
        );
      }
      return null;
    } finally {
      if (!options?.keepBusy) {
        setBusyAction(null);
      }
    }
  };

  // Stage 2 (09:00 IST): Morning Decision & Per-ETF Daily AI Commentary + 14-Day Rolling Memory
  const handleRunMorningBriefing = async (
    triggeredBy: HoldingCommentaryTrigger = 'MANUAL_BRIEFING'
  ) => {
    if (!fund || !user) return;
    setNotice(null);
    setBusyAction('briefing');

    const controller = new AbortController();
    try {
      // Step 1: Ensure today's 08:30 IST pre-market news audit is available before writing 09:00 ETF notes
      let activeNewsAudit: NewsAuditRun | null =
        newsAudits.find((a) => a.auditDate === clockStatus.istDate) ?? null;

      if (!activeNewsAudit) {
        activeNewsAudit = await handleRunPreMarketNews(
          triggeredBy === 'MORNING_AUTO_0900' ? 'PREMARKET_AUTO' : 'MANUAL_PREMARKET',
          { keepBusy: true, suppressNotice: true }
        );
        setBusyAction('briefing');
      }

      // Fall back to latest available audit only if live news fetch failed
      const newsForContext = activeNewsAudit ?? newsAudits[0] ?? null;

      // Step 1.5: Ensure ContextSix-ETF 75-ETF ranking incorporates today's 08:30 IST Pre-Market News!
      // If no ranking exists yet, or if today's 08:30 News Audit is newer than the active ContextSix ranking,
      // automatically re-rank ContextSix-ETF with today's verified news before generating 09:00 decisions & ETF notes.
      let rankedForBriefing = effectiveRankedEtfs;
      const latestRunTs = latestRun?.createdAtMs ?? 0;
      const activeNewsTs = activeNewsAudit?.createdAtMs ?? 0;
      const hasExplicitTodayNewsTag = Boolean(
        latestRun &&
          activeNewsAudit &&
          (latestRun.auditReport?.newsCatalysts ?? []).some((c) =>
            c.includes(`08:30 News Audit ${activeNewsAudit.auditDate}`)
          )
      );
      const isNewsNewerThanRun = Boolean(
        latestRunTs > 0 && activeNewsTs > 0 && activeNewsTs > latestRunTs
      );
      const alreadyRankedWithTodayNews = hasExplicitTodayNewsTag && !isNewsNewerThanRun;

      let rerankedWithNews = false;
      if (
        activeInstruments.length > 0 &&
        (!latestRun || isEffectiveRunOutdated || (activeNewsAudit && !alreadyRankedWithTodayNews))
      ) {
        const freshlyRanked = await handleRunRanking(true, {
          newsAudit: newsForContext,
          keepBusy: true,
          suppressNotice: true,
        });
        setBusyAction('briefing');
        if (freshlyRanked && freshlyRanked.length > 0) {
          rankedForBriefing = freshlyRanked;
          rerankedWithNews = true;
        }
      }

      if (openPositions.length === 0) {
        showNotice(
          'success',
          activeNewsAudit
            ? `09:00 Morning Briefing complete: ${pickupTimeIst} News saved (${activeNewsAudit.items.length} stories, ${activeNewsAudit.overallRiskStance})${rerankedWithNews ? ' + ContextSix-ETF 75-ETF ranking refreshed with today’s news' : ''}. Your Daily Update Buy/Park recommendation is ready!`
            : 'Morning briefing checked — no open purchased ETFs yet for daily holding commentary.'
        );
        return;
      }

      // Step 2: Aggregate open lots by ETF symbol so each purchased ETF gets 1 unified daily commentary
      const instMap = new Map(activeInstruments.map((i) => [i.symbol.toUpperCase(), i]));
      const rankedMap = new Map(rankedForBriefing.map((r) => [r.symbol.toUpperCase(), r]));
      const newsGuidanceMap = new Map(
        (newsForContext?.positionGuidance ?? []).map((g) => [g.symbol.toUpperCase(), g])
      );

      const todayMs = Date.parse(`${clockStatus.istDate}T00:00:00Z`);
      const groupedBySymbol = new Map<string, TranchePosition[]>();
      for (const pos of openPositions) {
        const sym = pos.symbol.toUpperCase();
        const list = groupedBySymbol.get(sym) ?? [];
        list.push(pos);
        groupedBySymbol.set(sym, list);
      }

      const holdingsPayload = Array.from(groupedBySymbol.entries()).map(([sym, lots]) => {
        const inst = instMap.get(sym);
        const ranked = rankedMap.get(sym);
        const newsGuide = newsGuidanceMap.get(sym) ?? null;

        const totalUnits = lots.reduce((sum, l) => sum + l.units, 0);
        const totalInvested = lots.reduce((sum, l) => sum + l.investedAmt, 0);
        const avgEntryPx =
          totalUnits > 0 ? r2(totalInvested / totalUnits) : r2(lots[0]?.entryPx ?? 0);
        const livePx = inst?.closePx ?? avgEntryPx;
        const pnlPct = avgEntryPx > 0 ? r2(((livePx - avgEntryPx) / avgEntryPx) * 100) : 0;

        let daysHeldMax = 0;
        let closestTargetPx = r2(avgEntryPx * (1 + fund.targetProfitPct / 100));
        let bestLot = lots[0];
        for (const lot of lots) {
          const entryMs = Date.parse(`${lot.entryDate}T00:00:00Z`);
          if (Number.isFinite(entryMs) && Number.isFinite(todayMs)) {
            const diffDays = Math.max(0, Math.round((todayMs - entryMs) / 86_400_000));
            if (diffDays > daysHeldMax) daysHeldMax = diffDays;
          }
          if (lot.target6pctPx < closestTargetPx) {
            closestTargetPx = lot.target6pctPx;
            bestLot = lot;
          }
        }

        const guidance = evaluateLiveLotStretchGuidance({
          entryPx: bestLot.entryPx,
          livePx,
          targetPx: bestLot.target6pctPx,
          targetProfitPct: fund.targetProfitPct,
          mode: v12Controls.profitStretchMode,
          instrument: inst,
          ranked,
        });
        const triggerPlan = computeIntradaySellTriggerPlan({
          entryPx: bestLot.entryPx,
          livePx,
          targetPx: bestLot.target6pctPx,
          targetProfitPct: fund.targetProfitPct,
          mode: v12Controls.profitStretchMode,
          guidance,
          newsGuidance: newsGuide,
        });

        // Deduplicate strictly by canonical YYYY-MM-DD and pass ONLY raw dailyComment (never rolling14dSummary)
        const priorByDate = new Map<
          string,
          { date: string; pnl_pct: number; verdict: string; comment: string; ts: number }
        >();
        for (const c of holdingCommentaries) {
          if (c.symbol.toUpperCase() !== sym) continue;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(c.commentDate)) continue;
          if (c.commentDate >= clockStatus.istDate) continue;
          const cMs = Date.parse(`${c.commentDate}T00:00:00Z`);
          if (!Number.isFinite(cMs) || !Number.isFinite(todayMs)) continue;
          const diffDays = Math.round((todayMs - cMs) / 86_400_000);
          if (diffDays < 1 || diffDays > 14) continue;
          const prev = priorByDate.get(c.commentDate);
          const ts = c.updatedAtMs || c.createdAtMs || 0;
          if (!prev || ts >= prev.ts) {
            priorByDate.set(c.commentDate, {
              date: c.commentDate,
              pnl_pct: c.pnlPct,
              verdict: c.holdingVerdict,
              comment: c.dailyComment,
              ts,
            });
          }
        }
        const priorComments14d = Array.from(priorByDate.values())
          .sort((a, b) => a.date.localeCompare(b.date))
          .slice(-14)
          .map(({ date, pnl_pct, verdict, comment }) => ({
            date,
            pnl_pct,
            verdict,
            comment,
          }));

        // Compact multi-tranche breakdown so grouped ETF notes see individual dip-lots ready for +6% exit
        const trancheBreakdown = lots
          .slice()
          .sort((a, b) => a.target6pctPx - b.target6pctPx)
          .map((lot) => {
            const lotPnl =
              lot.entryPx > 0 ? r2(((livePx - lot.entryPx) / lot.entryPx) * 100) : 0;
            return {
              entry_date: lot.entryDate,
              entry_px: lot.entryPx,
              units: lot.units,
              pnl_pct: lotPnl,
              target_px: lot.target6pctPx,
              ready_for_exit: livePx >= lot.target6pctPx,
            };
          });

        return {
          symbol: sym,
          name: inst?.name ?? sym,
          theme: themeBySymbol[sym] ?? inst?.category ?? 'ETF',
          open_lots_count: lots.length,
          total_units: totalUnits,
          avg_entry_px: avgEntryPx,
          live_px: livePx,
          pnl_pct: pnlPct,
          days_held_max: daysHeldMax,
          closest_target_px: closestTargetPx,
          trigger_summary: `${triggerPlan.orderTypeLabel}: ${triggerPlan.headline} (Target ${formatINR(triggerPlan.primaryTriggerPx)}${triggerPlan.protectiveFloorPx ? `, Floor ${formatINR(triggerPlan.protectiveFloorPx)}` : ''}). ${triggerPlan.antiGreedReason}`,
          sma_200: inst?.sma200 ?? null,
          rsi_2: inst?.rsi2 ?? null,
          context_score: ranked?.context_score ?? null,
          tranche_breakdown: trancheBreakdown,
          prior_comments_14d: priorComments14d,
        };
      });

      const newsContextPayload = newsForContext
        ? {
            audit_date: newsForContext.auditDate,
            risk_stance: newsForContext.overallRiskStance,
            headline: newsForContext.marketRegimeHeadline,
            global_cues: newsForContext.globalCuesSummary,
            india_macro: newsForContext.indiaMacroSummary,
            anti_greed_note: newsForContext.antiGreedPolicyNote,
            key_items: newsForContext.items.slice(0, 9).map((it) => ({
              headline: it.headline,
              impact_action: it.impactAction,
              symbols: it.impactedSymbols,
              understood: it.whatWeUnderstood,
            })),
          }
        : undefined;

      // Step 3: Bounded parallel batching (chunks of 8 ETFs, up to 3 concurrent requests)
      // Cuts latency for 16-24 held ETFs from ~60s down to ~20-25s ahead of the 09:15 IST open.
      const CHUNK_SIZE = 8;
      const chunks: Array<typeof holdingsPayload> = [];
      for (let i = 0; i < holdingsPayload.length; i += CHUNK_SIZE) {
        chunks.push(holdingsPayload.slice(i, i + CHUNK_SIZE));
      }

      type BriefingApiResponse = {
        briefing_date: string;
        briefing_time_ist: string;
        commentaries: Array<{
          symbol: string;
          comment_date: string;
          briefing_time_ist: string;
          theme_label: string;
          open_lots_count: number;
          avg_entry_px: number;
          live_px: number;
          pnl_pct: number;
          days_held_max: number;
          holding_verdict: HoldingVerdict;
          rolling_14d_summary: string;
          prior_comments_count: number;
          daily_comment: string;
          why_holding: string;
          expected_sell_plan: string;
          news_impact_note: string;
          related_news_date: string;
          gemini_model: string;
        }>;
      };

      const allItemsToSave: SaveHoldingCommentaryItem[] = [];
      const MAX_CONCURRENCY = 3;
      for (let w = 0; w < chunks.length; w += MAX_CONCURRENCY) {
        const wave = chunks.slice(w, w + MAX_CONCURRENCY);
        const waveResults = await Promise.all(
          wave.map((chunk) =>
            postJsonWithRetry<BriefingApiResponse>(
              '/api/v1/holdings/daily-briefing',
              {
                briefing_date: clockStatus.istDate,
                briefing_time_ist: briefingTimeIst,
                news_context: newsContextPayload,
                holdings: chunk,
              },
              controller.signal
            )
          )
        );

        for (const resp of waveResults) {
          for (const row of resp.commentaries ?? []) {
            allItemsToSave.push({
              symbol: row.symbol,
              commentDate: row.comment_date || clockStatus.istDate,
              briefingTimeIst: row.briefing_time_ist || briefingTimeIst,
              triggeredBy,
              themeLabel: row.theme_label,
              openLotsCount: row.open_lots_count,
              avgEntryPx: row.avg_entry_px,
              livePx: row.live_px,
              pnlPct: row.pnl_pct,
              daysHeldMax: row.days_held_max,
              holdingVerdict: row.holding_verdict,
              rolling14dSummary: row.rolling_14d_summary,
              priorCommentsCount: row.prior_comments_count,
              dailyComment: row.daily_comment,
              whyHolding: row.why_holding,
              expectedSellPlan: row.expected_sell_plan,
              newsImpactNote: row.news_impact_note,
              relatedNewsDate:
                row.related_news_date || newsForContext?.auditDate || clockStatus.istDate,
              geminiModel: row.gemini_model,
            });
          }
        }
      }

      if (allItemsToSave.length > 0) {
        const existingIds = new Set(holdingCommentaries.map((c) => c.id));
        await saveHoldingCommentariesBatch({
          fundId: fund.id,
          ownerId: user.uid,
          items: allItemsToSave,
          existingIds,
        });
      }

      showNotice(
        'success',
        `09:00 Morning Briefing saved for ${clockStatus.istDate}: updated daily AI notes & 14-day memory for ${allItemsToSave.length} purchased ETF${allItemsToSave.length === 1 ? '' : 's'}${activeNewsAudit ? ` using today’s ${pickupTimeIst} news (${activeNewsAudit.overallRiskStance})` : ''}.`
      );
    } catch (err: unknown) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Failed to generate 09:00 morning briefing.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  // Stage 1 Auto Trigger (default 08:30 IST): reads live pre-market news once per trading day
  useEffect(() => {
    if (
      !autoPreMarketEnabled ||
      !fund ||
      !user ||
      !fundsLoaded ||
      busyAction !== null ||
      clockStatus.isMarketClosedToday ||
      !clockStatus.isPastPickupTime
    ) {
      return;
    }
    const alreadyAuditedToday = newsAudits.some((a) => a.auditDate === clockStatus.istDate);
    if (alreadyAuditedToday) return;

    const autoKey = `${fund.id}:${clockStatus.istDate}`;
    if (autoNewsKeyRef.current === autoKey) return;
    autoNewsKeyRef.current = autoKey;
    void handleRunPreMarketNews('PREMARKET_AUTO');
  }, [
    autoPreMarketEnabled,
    fund?.id,
    user?.uid,
    fundsLoaded,
    busyAction,
    clockStatus.isMarketClosedToday,
    clockStatus.isPastPickupTime,
    clockStatus.istDate,
    newsAudits,
  ]);

  // Stage 2 Auto Trigger (default 09:00 IST): generates daily AI notes & 14-day summary for every held ETF
  useEffect(() => {
    if (
      !autoPreMarketEnabled ||
      !fund ||
      !user ||
      !fundsLoaded ||
      busyAction !== null ||
      clockStatus.isMarketClosedToday ||
      !clockStatus.isPastBriefingTime ||
      openPositions.length === 0
    ) {
      return;
    }

    const heldSymbols = Array.from(
      new Set(openPositions.map((p) => p.symbol.toUpperCase()))
    ).sort();
    const todayCommented = new Set(
      holdingCommentaries
        .filter((c) => c.commentDate === clockStatus.istDate)
        .map((c) => c.symbol.toUpperCase())
    );
    const missingAny = heldSymbols.some((sym) => !todayCommented.has(sym));
    if (!missingAny) return;

    const autoKey = `${fund.id}:${clockStatus.istDate}:${heldSymbols.join(',')}`;
    if (autoBriefingKeyRef.current === autoKey) return;
    autoBriefingKeyRef.current = autoKey;
    void handleRunMorningBriefing('MORNING_AUTO_0900');
  }, [
    autoPreMarketEnabled,
    fund?.id,
    user?.uid,
    fundsLoaded,
    busyAction,
    clockStatus.isMarketClosedToday,
    clockStatus.isPastBriefingTime,
    clockStatus.istDate,
    openPositions,
    holdingCommentaries,
  ]);

  // Verify DD3X-PARKING via server route POST /api/v1/allocation/decide-daily
  const handleVerifyAllocationApi = async () => {
    if (!fund || !latestRun) return;
    setBusyAction('decide');
    setNotice(null);
    try {
      const prices: Record<string, number> = {};
      for (const i of instruments) prices[i.symbol] = i.closePx;
      const resp = await fetch('/api/v1/allocation/decide-daily', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          d_base: fund.dBase,
          cap_multiplier: fund.capMultiplier,
          dip_trigger_pct: fund.dipTriggerPct,
          target_profit_pct: fund.targetProfitPct,
          liquid_symbol: fund.liquidSymbol,
          min_entry_score: v12Controls.minEntryScore,
          min_dip_score: v12Controls.minDipScore,
          avoid_peak_revisit: v12Controls.allowParkedMultiDip,
          max_etfs_per_theme: v12Controls.maxEtfsPerTheme,
          theme_by_symbol: themeBySymbol,
          parked_reserve_inr: v12Controls.allowParkedMultiDip
            ? Math.max(0, r2(fund.liquidBalance - fund.dBase))
            : 0,
          ranked_etfs: effectiveRankedEtfs,
          prices,
          open_lots: openPositions.map((p) => ({
            position_id: p.id,
            symbol: p.symbol,
            entry_px: p.entryPx,
            cost: p.investedAmt,
            entry_date: p.entryDate,
            createdAtMs: p.createdAtMs,
          })),
        }),
      });
      const rawText = await resp.text();
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        throw new Error(`Allocation API returned non-JSON response (HTTP ${resp.status}).`);
      }
      if (!resp.ok) {
        throw new Error(String(data?.error || 'Allocation API check failed.'));
      }
      setApiDecisionOverride(data as unknown as AllocationDecision);
      showNotice(
        'success',
        `DD3X-PARKING API verified: ${String(data.rule)} -> ${String(data.action)} ${String(data.symbol)} (${formatINR(Number(data.invested_amt || 0))}).`
      );
    } catch (err: unknown) {
      showNotice('error', err instanceof Error ? err.message : 'Allocation verification failed.');
    } finally {
      setBusyAction(null);
    }
  };

  // Trigger 3: Record Buy or Park Liquid into Firestore
  const handleExecuteDecision = async () => {
    if (!fund || !activeDecision) return;
    setBusyAction('execute');
    setNotice(null);
    try {
      if (activeDecision.action === 'BUY_ETF') {
        await executeBuyTranche({
          fund,
          decision: activeDecision,
          existingOpenPositions: positions,
          entryDate: tradeDateInfo.effectiveTradeDate,
        });
        showNotice(
          'success',
          `Recorded ${activeDecision.rule} buy: ${activeDecision.units}u ${activeDecision.symbol} @ ${formatINR(activeDecision.entry_px ?? 0)} (Target ${formatINR(activeDecision.target_6pct_px ?? 0)}).`
        );
      } else {
        await executeParkLiquid({
          fund,
          decision: activeDecision,
          entryDate: tradeDateInfo.effectiveTradeDate,
        });
        showNotice('success', `Logged cash parking in ${activeDecision.symbol}.`);
      }
      setApiDecisionOverride(null);
    } catch (err: unknown) {
      showNotice('error', err instanceof Error ? err.message : 'Order recording failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleManualBuy = async (
    symbol: string,
    entryPx: number,
    units: number,
    rule: 'P1_DIP_3PCT' | 'P2_TOP5_NEW' | 'P3_TOP5_REVISIT' | 'MANUAL_BUY',
    customEntryDate?: string
  ) => {
    if (!fund) return;
    setBusyAction('execute');
    setNotice(null);
    try {
      const cleanSymbol = symbol.trim().toUpperCase();
      const entryDate =
        customEntryDate && /^\d{4}-\d{2}-\d{2}$/.test(customEntryDate)
          ? customEntryDate
          : clockStatus.istDate || tradeDateInfo.effectiveTradeDate;
      const invested = r2(entryPx * units);
      const target = r2(entryPx * (1 + fund.targetProfitPct / 100));
      await executeBuyTranche({
        fund,
        decision: {
          action: 'BUY_ETF',
          rule,
          symbol: cleanSymbol,
          entry_px: entryPx,
          target_6pct_px: target,
          units,
          invested_amt: invested,
          cap_3x: r2(fund.dBase * fund.capMultiplier),
          reason: `Executed broker fill recorded for ${cleanSymbol} (${units}u @ ₹${entryPx.toFixed(2)}).`,
        },
        existingOpenPositions: positions,
        entryDate,
      });
      showNotice(
        'success',
        `Logged executed buy: ${units}u ${cleanSymbol} @ ${formatINR(entryPx)} (${formatINR(invested)} invested, +${fund.targetProfitPct.toFixed(1)}% target ${formatINR(target)}).`
      );
    } catch (err: unknown) {
      showNotice('error', err instanceof Error ? err.message : 'Trade logging failed.');
    } finally {
      setBusyAction(null);
    }
  };

  // Trigger 2: Exit Settlement (Single Lot & Sweep All +6%)
  const handleCloseLot = async (position: TranchePosition, exitPx: number) => {
    if (!fund) return;
    setBusyAction('close');
    setNotice(null);
    try {
      await settleSingleTrancheExit({
        fund,
        position,
        exitPx,
        exitDate: tradeDateInfo.effectiveTradeDate,
      });
      showNotice(
        'success',
        `Settled ${position.symbol} #${position.trancheNumber} @ ${formatINR(exitPx)} and routed post-tax profit to 60/30/10 pools.`
      );
    } catch (err: unknown) {
      showNotice('error', err instanceof Error ? err.message : 'Lot exit settlement failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSweepExits = async () => {
    if (!fund) return;
    setBusyAction('sweep');
    setNotice(null);
    try {
      const count = await sweepAllSixPercentExits({
        fund,
        instruments,
        openPositions: positions,
        exitDate: tradeDateInfo.effectiveTradeDate,
      });
      showNotice(
        'success',
        count > 0
          ? `Swept and settled ${count} target-hit tranche${count > 1 ? 's' : ''} into LIQUID balance and 60/30/10 pools.`
          : 'No open tranches have reached their +6.0% target yet.'
      );
    } catch (err: unknown) {
      showNotice('error', err instanceof Error ? err.message : 'Sweep exits failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeductAiCost = async (customAmount?: number) => {
    if (!fund) return;
    setBusyAction('ai-cost');
    setNotice(null);
    try {
      await recordMonthlyAiSubscription({
        fund,
        entryDate: runDate,
        customAmount,
      });
      showNotice(
        'success',
        `Recorded monthly AI subscription deduction (${formatINR(customAmount ?? fund.monthlyAiCost)}).`
      );
    } catch (err: unknown) {
      showNotice('error', err instanceof Error ? err.message : 'AI cost deduction failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCompoundReinvest = async () => {
    if (!fund) return;
    setBusyAction('compound');
    setNotice(null);
    try {
      const newDBase = await compoundReinvestmentPool({ fund, entryDate: runDate });
      showNotice('success', `Compounded Reinvestment Pool into D_base -> ${formatINR(newDBase)}.`);
    } catch (err: unknown) {
      showNotice('error', err instanceof Error ? err.message : 'Compounding failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDistributeDividends = async () => {
    if (!fund) return;
    setBusyAction('dividends');
    setNotice(null);
    try {
      await distributeDividendPool({ fund, partners, entryDate: runDate });
      showNotice('success', 'Distributed realized profit dividends to active unit holders.');
    } catch (err: unknown) {
      showNotice('error', err instanceof Error ? err.message : 'Dividend distribution failed.');
    } finally {
      setBusyAction(null);
    }
  };

  // Trigger 4: Partner Subscription & Exit
  const handleSubscribePartner = async (name: string, role: PartnerRole, capital: number) => {
    if (!fund || !metrics) return;
    setBusyAction('subscribe');
    setNotice(null);
    try {
      await onboardPartnerSubscription({
        fund,
        metrics,
        partnerName: name,
        role,
        capitalAdded: capital,
        entryDate: runDate,
      });
      showNotice('success', `Onboarded ${name} (${formatINR(capital)}) at ${formatINR(metrics.navPerUnit, 4)} NAV/unit.`);
    } catch (err: unknown) {
      showNotice('error', err instanceof Error ? err.message : 'Partner subscription failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSettlePartnerExit = async (partner: PartnerAccount) => {
    if (!fund || !metrics) return;
    setBusyAction('partner-exit');
    setNotice(null);
    try {
      await settlePartnerExit({
        fund,
        partner,
        metrics,
        exitDate: runDate,
      });
      showNotice('success', `Settled exit and redeemed units for ${partner.partnerName}.`);
    } catch (err: unknown) {
      showNotice('error', err instanceof Error ? err.message : 'Partner exit failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleUpdateConfig = async (config: Parameters<typeof updateFundSystemConfig>[1]) => {
    if (!fund) return;
    setBusyAction('config');
    setNotice(null);
    try {
      await updateFundSystemConfig(fund.id, config);
      showNotice('success', 'Saved system_config parameters to Firestore.');
    } catch (err: unknown) {
      showNotice('error', err instanceof Error ? err.message : 'Config update failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSync75Universe = async () => {
    if (!fund || !user) return;
    setBusyAction('sync-universe');
    setNotice(null);
    try {
      const res = await syncUniverseToFund({
        fundId: fund.id,
        ownerId: user.uid,
        existingInstruments: instruments,
      });
      showNotice(
        'success',
        `Synced 75-ETF NSE universe to Firestore (${res.added} added, ${res.updated} updated${res.deactivated > 0 ? `, ${res.deactivated} deactivated` : ''}).`
      );
    } catch (err: unknown) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to sync 75-ETF universe.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportCsv = async (csvText: string) => {
    if (!fund || !user) return;
    setBusyAction('sync-universe');
    setNotice(null);
    try {
      const parsed = parseNseEtfCsv(csvText);
      if (parsed.length === 0) {
        throw new Error('Could not find SYMBOL and LTP columns in the uploaded CSV.');
      }
      const res = await syncUniverseToFund({
        fundId: fund.id,
        ownerId: user.uid,
        existingInstruments: instruments,
        targetUniverse: parsed,
      });
      showNotice(
        'success',
        `Imported ${parsed.length} ETFs from CSV (${res.added} added, ${res.updated} quotes updated).`
      );
    } catch (err: unknown) {
      showNotice('error', err instanceof Error ? err.message : 'CSV import failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleInitializeFund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setBusyAction('init');
    setNotice(null);
    try {
      await initializeFundWorkspace({
        ownerId: user.uid,
        fundName: initFundName,
        initialCapital: Math.max(10000, Number(initCapital) || 100000),
        dBase: Math.max(500, Number(initDBase) || 4000),
        liquidSymbol: initLiquid,
      });
      showNotice('success', 'Initialized CapitalGrid-ETF workspace with 75 NSE ETFs and founder NAV units.');
    } catch (err: unknown) {
      showNotice('error', err instanceof Error ? err.message : 'Fund initialization failed.');
    } finally {
      setBusyAction(null);
    }
  };

  // Loading Auth State
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="text-sm text-slate-600">Connecting to CapitalGrid-ETF workspace...</div>
      </div>
    );
  }

  // Unauthenticated Sign-In Gate
  if (!user) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-between">
        <header className="px-6 py-4 bg-white border-b border-slate-200 flex items-center justify-between gap-8">
          <div className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            CapitalGrid-ETF
          </div>
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Sign in with Google
          </button>
        </header>

        <main className="max-w-3xl mx-auto px-6 py-16 w-full">
          <div className="bg-white border border-slate-200 rounded-lg p-8">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
              Unified NSE ETF Selection, DD3X Allocation &amp; Treasury Ledger
            </h1>
            <p className="mt-3 text-sm text-slate-600 leading-relaxed max-w-2xl">
              Sign in with Google to access your persistent Firestore workspace integrating all three engines: daily Gemini Search full-universe rankings, strict 3× capped dip-add &amp; top-five rotation, and unitized NAV partner accounting.
            </p>

            <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-6 pt-6 border-t border-slate-100">
              <div>
                <div className="text-sm font-semibold text-slate-900">01. ContextSix-ETF</div>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Ranks all 75 NSE ETFs daily via Gemini with macro and overseas iNAV veto guardrails.
                </p>
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-900">02. DD3X-PARKING</div>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Priority dip-add (&le; -3.0%), non-repeating Top-5 rotation, Cap_3x ceiling, and liquid cash parking.
                </p>
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-900">03. CapitalGrid Ledger</div>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Specific-lot +6.0% exits, 20% STCG reserve, ₹2,000 AI cost recovery, 60/30/10 split, and NAV partner exits.
                </p>
              </div>
            </div>

            {authError && (
              <div className="mt-6 p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
                {authError}
              </div>
            )}

            <div className="mt-8">
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors"
              >
                Continue with Google
              </button>
            </div>
          </div>
        </main>

        <footer className="px-6 py-4 text-xs text-slate-500 border-t border-slate-200 bg-white">
          CapitalGrid-ETF · Persistent Firestore Accounting &amp; Gemini Search Grounding
        </footer>
      </div>
    );
  }

  // First-Run Fund Initialization Form (when signed in but no fund exists in Firestore yet)
  if (fundsLoaded && !fund) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
        <header className="px-6 py-4 bg-white border-b border-slate-200 flex items-center justify-between gap-8">
          <div className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            CapitalGrid-ETF
          </div>
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            Sign Out ({user.email})
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <form
            onSubmit={(e) => void handleInitializeFund(e)}
            className="max-w-lg w-full bg-white border border-slate-200 rounded-lg p-6 space-y-5"
          >
            <div>
              <h1 className="text-lg font-semibold text-slate-900">
                Initialize CapitalGrid-ETF Fund Ledger
              </h1>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                Seeds your persistent Firestore workspace with the 75-ETF NSE universe, Founders Suyash &amp; Ankur (unitized at ₹100.0000 NAV), and initial liquidity in your selected liquid ETF.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Fund Workspace Name
                </label>
                <input
                  type="text"
                  value={initFundName}
                  onChange={(e) => setInitFundName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Initial Capital (₹)
                  </label>
                  <input
                    type="number"
                    min="10000"
                    step="1000"
                    value={initCapital}
                    onChange={(e) => setInitCapital(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Daily Budget D_base (₹)
                  </label>
                  <input
                    type="number"
                    min="500"
                    step="100"
                    value={initDBase}
                    onChange={(e) => setInitDBase(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Liquid Cash-Parking ETF
                </label>
                <select
                  value={initLiquid}
                  onChange={(e) => setInitLiquid(e.target.value as LiquidSymbol)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md bg-white"
                >
                  <option value="LIQUIDBEES">LIQUIDBEES — Nippon India ETF Liquid BeES</option>
                  <option value="LIQUIDCASE">LIQUIDCASE — Zero-cost Liquid Cash ETF</option>
                </select>
              </div>
            </div>

            {notice && notice.kind === 'error' && (
              <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
                {notice.text}
              </div>
            )}

            <button
              type="submit"
              disabled={busyAction !== null}
              className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50 transition-colors"
            >
              {busyAction === 'init' ? 'Creating Persistent Ledger...' : 'Initialize Workspace'}
            </button>
          </form>
        </main>
      </div>
    );
  }

  if (!fund || !metrics) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="text-sm text-slate-600">Loading fund ledger from Firestore...</div>
      </div>
    );
  }

  const activeNavLabel = NAV_ITEMS.find((i) => i.id === activeTab)?.label ?? 'Command Desk';

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 bg-white border-r border-slate-200 shrink-0">
        <div className="h-14 px-5 flex items-center border-b border-slate-200">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            CapitalGrid-ETF
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="text-xs">
            <div className="font-medium text-slate-900 truncate">{fund.name}</div>
            <div className="text-slate-500 truncate mt-0.5">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-64 max-w-full bg-white h-full flex flex-col border-r border-slate-200">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="text-base font-bold text-slate-900">CapitalGrid-ETF</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-md ${
                      active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="w-full px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-md"
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on Left, Single Primary Action on Right */}
        <header className="h-14 px-4 sm:px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-6 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-md"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 hidden sm:inline whitespace-nowrap">
                {fund.name}
              </span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 truncate">{activeNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void handleRunRanking(isEffectiveRunOutdated || !isLatestRunSyncedWithTodayNews)
              }
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 font-mono"
            >
              {busyAction === 'rank' && rankingProgress
                ? `Ranking ${rankingProgress.completedCount}/${rankingProgress.totalCount}...`
                : busyAction === 'rank'
                ? 'Ranking...'
                : isEffectiveRunOutdated
                ? `Refresh ${tradeDateInfo.effectiveTradeDate} (v1.4)`
                : !isLatestRunSyncedWithTodayNews
                ? `Re-Rank w/ ${pickupTimeIst} News`
                : tradeDateInfo.isMarketClosed
                ? `Last Working Day (${tradeDateInfo.effectiveTradeDate})`
                : 'Run Daily Ranking'}
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1400px] w-full mx-auto space-y-5">
          {notice && (
            <div
              className={`px-4 py-3 rounded-md border flex items-center justify-between gap-4 text-xs ${
                notice.kind === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              <span>{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="text-current opacity-70 hover:opacity-100 shrink-0"
                aria-label="Dismiss message"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {activeTab === 'daily' && (
            <DailyUpdateView
              fund={fund}
              metrics={metrics}
              instruments={activeInstruments}
              latestRun={latestRun}
              effectiveRankedEtfs={effectiveRankedEtfs}
              decision={activeDecision}
              openPositions={openPositions}
              tradeDateInfo={tradeDateInfo}
              clockStatus={clockStatus}
              latestNewsAudit={newsAudits[0] ?? null}
              holdingCommentaries={holdingCommentaries}
              pickupTimeIst={pickupTimeIst}
              briefingTimeIst={briefingTimeIst}
              isEffectiveRunOutdated={isEffectiveRunOutdated}
              v12Controls={v12Controls}
              busyAction={busyAction}
              rankingProgress={rankingProgress}
              onCancelRanking={handleCancelRanking}
              onRefreshRanking={() => void handleRunRanking(true)}
              onRunPreMarketNews={() => void handleRunPreMarketNews('MANUAL_PREMARKET')}
              onRunMorningBriefing={() => void handleRunMorningBriefing('MANUAL_BRIEFING')}
              onExecuteDecision={() => void handleExecuteDecision()}
              onRecordCustomBuy={handleManualBuy}
              onCloseLot={(pos, px) => void handleCloseLot(pos, px)}
              onSweepExits={() => void handleSweepExits()}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'news' && (
            <NewsAuditView
              newsAudits={newsAudits}
              clockStatus={clockStatus}
              pickupTimeIst={pickupTimeIst}
              briefingTimeIst={briefingTimeIst}
              autoPreMarketEnabled={autoPreMarketEnabled}
              busyAction={busyAction}
              onChangePickupTime={handleChangePickupTime}
              onChangeBriefingTime={handleChangeBriefingTime}
              onToggleAutoPreMarket={handleToggleAutoPreMarket}
              onRunPreMarketNews={(mode) => void handleRunPreMarketNews(mode)}
            />
          )}

          {activeTab === 'overview' && (
            <CommandDeskView
              fund={fund}
              metrics={metrics}
              activeEtfCount={activeInstruments.length}
              tradeDateInfo={tradeDateInfo}
              hasSavedEffectiveRun={hasFreshEffectiveRun}
              isEffectiveRunOutdated={isEffectiveRunOutdated}
              latestRun={latestRun}
              decision={activeDecision}
              v12Controls={v12Controls}
              recentLedger={ledger}
              busyAction={busyAction}
              rankingProgress={rankingProgress}
              onCancelRanking={handleCancelRanking}
              onRunRanking={() => void handleRunRanking(false)}
              onForceRerunRanking={() => void handleRunRanking(true)}
              onSync75Universe={() => void handleSync75Universe()}
              onSweepExits={() => void handleSweepExits()}
              onExecuteDecision={() => void handleExecuteDecision()}
              onDeductAiCost={() => void handleDeductAiCost()}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'selection' && (
            <ContextSixView
              instruments={instruments}
              signalRuns={signalRuns}
              selectedRunId={selectedRunId}
              onSelectedRunIdChange={setSelectedRunId}
              runDate={runDate}
              onRunDateChange={(nextDate) => {
                setRunDate(nextDate);
                setSelectedRunId('');
              }}
              tradeDateInfo={tradeDateInfo}
              hasSavedEffectiveRun={hasFreshEffectiveRun}
              isEffectiveRunOutdated={isEffectiveRunOutdated}
              busyAction={busyAction}
              rankingProgress={rankingProgress}
              v12Controls={v12Controls}
              onChangeV12Controls={handleUpdateV12Controls}
              openPositions={openPositions}
              liquidSymbol={fund.liquidSymbol}
              dipTriggerPct={fund.dipTriggerPct}
              onCancelRanking={handleCancelRanking}
              onRunRanking={() => void handleRunRanking(false)}
              onForceRerunRanking={() => void handleRunRanking(true)}
              onSync75Universe={() => void handleSync75Universe()}
              onImportCsv={(csvText) => void handleImportCsv(csvText)}
              onUpdateQuote={updateInstrumentQuote}
            />
          )}

          {activeTab === 'allocation' && (
            <AllocationView
              fund={fund}
              metrics={metrics}
              instruments={instruments.filter((i) => i.activeFlag)}
              latestRun={latestRun}
              decision={activeDecision}
              positions={positions}
              busyAction={busyAction}
              v12Controls={v12Controls}
              onVerifyViaApi={handleVerifyAllocationApi}
              onExecuteDecision={() => void handleExecuteDecision()}
              onManualBuy={handleManualBuy}
              onCloseLot={handleCloseLot}
              onSweepExits={() => void handleSweepExits()}
            />
          )}

          {activeTab === 'simulation' && (
            <SimulationView
              defaultEndDate={tradeDateInfo.effectiveTradeDate}
              initialControls={v12Controls}
            />
          )}

          {activeTab === 'ledger' && (
            <LedgerView
              fund={fund}
              ledger={ledger}
              partners={partners}
              busyAction={busyAction}
              onDeductAiCost={handleDeductAiCost}
              onCompoundReinvest={handleCompoundReinvest}
              onDistributeDividends={handleDistributeDividends}
            />
          )}

          {activeTab === 'partners' && (
            <PartnersConfigView
              fund={fund}
              metrics={metrics}
              partners={partners}
              busyAction={busyAction}
              onSubscribePartner={handleSubscribePartner}
              onSettlePartnerExit={handleSettlePartnerExit}
              onUpdateConfig={handleUpdateConfig}
            />
          )}

          {activeTab === 'docs' && (
            <DocumentationView fund={fund} v12Controls={v12Controls} />
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CapitalGridWorkspace />
    </ErrorBoundary>
  );
}
