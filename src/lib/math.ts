import type {
  AiCostDeductionResult,
  AllocationDecision,
  DividendPayoutLine,
  EtfInstrument,
  ExitSettlementResult,
  FundMetrics,
  FundWorkspace,
  LiquidSymbol,
  PartnerAccount,
  PartnerExitResult,
  PartnerSubscribeResult,
  PositionNewsGuidance,
  ProfitStretchMode,
  RankedETF,
  TranchePosition,
} from '../types/capitalgrid.ts';
import { formatThemeClusterLabel, getEtfThemeCluster } from './universe.ts';

/**
 * Exact ROUND_HALF_UP rounding helpers matching Python Decimal("0.01") and Decimal("0.0001").
 */
export function r2(x: number): number {
  if (!Number.isFinite(x)) return 0;
  const sign = x < 0 ? -1 : 1;
  return (sign * Math.round((Math.abs(x) + Number.EPSILON) * 100)) / 100;
}

export function r4(x: number): number {
  if (!Number.isFinite(x)) return 0;
  const sign = x < 0 ? -1 : 1;
  return (sign * Math.round((Math.abs(x) + Number.EPSILON) * 10000)) / 10000;
}

export function formatINR(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  const sign = safe < 0 ? '-' : '';
  const absVal = Math.abs(safe);
  return `${sign}₹${absVal.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatUnits(value: number, decimals = 4): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatPct(value: number, decimals = 2, showPlus = false): string {
  const safe = Number.isFinite(value) ? value : 0;
  const prefix = showPlus && safe > 0 ? '+' : '';
  return `${prefix}${safe.toFixed(decimals)}%`;
}

export function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function roundToNseTick(price: number, tick = 0.05): number {
  if (!Number.isFinite(price) || price <= 0) return 0;
  return r2(Math.round(price / tick) * tick);
}

/**
 * Deterministic DD3X-PARKING + ContextSix v1.2 allocation engine.
 * - Enforces minimum ContextSix quality floors (>= 60 new entry, >= 55 dip scale-in)
 * - Blocks all buys & dip-adds on macro_veto_flag or inav_veto_flag
 * - Parks cash in LIQUIDBEES/LIQUIDCASE when no ETF clears quality gates
 * - Deploys accumulated parked reserve across multiple qualified dips on the same day
 */
export function evaluateDD3XSignal(params: {
  d_base: number;
  cap_multiplier: number;
  dip_trigger_pct: number;
  target_profit_pct?: number;
  liquid_symbol?: LiquidSymbol;
  min_entry_score?: number;
  min_dip_score?: number;
  parked_reserve_inr?: number;
  avoid_peak_revisit?: boolean;
  max_etfs_per_theme?: number;
  theme_by_symbol?: Record<string, string>;
  ranked_etfs: RankedETF[];
  prices: Record<string, number>;
  open_lots: Array<{
    position_id?: string;
    symbol: string;
    entry_px: number;
    cost: number;
    entry_date?: string;
    createdAtMs?: number;
  }>;
}): AllocationDecision {
  const dBase = params.d_base;
  const cap3x = r2(dBase * params.cap_multiplier);
  const dipThreshold = Math.abs(params.dip_trigger_pct);
  const targetMult = 1 + (params.target_profit_pct ?? 6.0) / 100;
  const liquidSymbol: LiquidSymbol = params.liquid_symbol ?? 'LIQUIDBEES';
  const parkRule = liquidSymbol === 'LIQUIDCASE' ? 'PARK_LIQUIDCASE' : 'PARK_LIQUIDBEES';
  const minEntryScore = params.min_entry_score ?? 60;
  const minDipScore = params.min_dip_score ?? 55;
  const avoidPeakRevisit = params.avoid_peak_revisit !== false;
  const maxEtfsPerTheme = Math.max(0, Math.round(params.max_etfs_per_theme ?? 0));
  let availableParkedReserve = Math.max(0, params.parked_reserve_inr ?? 0);

  const resolveTheme = (sym: string): string =>
    params.theme_by_symbol?.[sym] ?? getEtfThemeCluster(sym);

  const rankedBySymbol = new Map<string, RankedETF>();
  for (const item of params.ranked_etfs) {
    rankedBySymbol.set(item.symbol, item);
  }

  // 1. Aggregate held exposure & most recent purchase price (last_buy_px) per ETF
  const sortedLots = [...params.open_lots].sort((a, b) => {
    if (a.createdAtMs && b.createdAtMs && a.createdAtMs !== b.createdAtMs) {
      return a.createdAtMs - b.createdAtMs;
    }
    return (a.entry_date ?? '').localeCompare(b.entry_date ?? '');
  });

  const held: Record<string, { cost: number; last_px: number }> = {};
  const heldSymbolsByTheme = new Map<string, Set<string>>();
  for (const lot of sortedLots) {
    if (!held[lot.symbol]) {
      held[lot.symbol] = { cost: 0, last_px: lot.entry_px };
    }
    held[lot.symbol].cost = r2(held[lot.symbol].cost + lot.cost);
    held[lot.symbol].last_px = lot.entry_px;

    const theme = resolveTheme(lot.symbol);
    let set = heldSymbolsByTheme.get(theme);
    if (!set) {
      set = new Set<string>();
      heldSymbolsByTheme.set(theme, set);
    }
    set.add(lot.symbol);
  }

  // 2. Filter eligible (exclude macro_veto_flag, inav_veto_flag, and below minEntryScore)
  const rawEligible = [...params.ranked_etfs]
    .filter(
      (e) =>
        !e.macro_veto_flag &&
        !e.inav_veto_flag &&
        e.context_score >= minEntryScore
    )
    .sort((a, b) => a.rank_order - b.rank_order);

  // Enforce Theme / Sector Cluster Cap on NEW unheld ETFs (dip-adds into already-held ETFs stay allowed up to Cap_3x)
  const themeCapBlocked: NonNullable<AllocationDecision['theme_cap_blocked']> = [];
  const eligible =
    maxEtfsPerTheme > 0
      ? rawEligible.filter((e) => {
          if (held[e.symbol]) return true; // already held -> never blocked as duplicate theme
          const theme = resolveTheme(e.symbol);
          const heldInTheme = heldSymbolsByTheme.get(theme);
          if (heldInTheme && heldInTheme.size >= maxEtfsPerTheme) {
            themeCapBlocked.push({
              symbol: e.symbol,
              theme,
              held_symbols: Array.from(heldInTheme),
            });
            return false;
          }
          return true;
        })
      : rawEligible;

  const top5 = eligible.slice(0, 5);
  const vetoedSet = new Set(
    params.ranked_etfs.filter((e) => e.macro_veto_flag || e.inav_veto_flag).map((e) => e.symbol)
  );

  // 3. Priority 1 — Qualified Dip-Add From Last Purchase Price (v1.2: requires no veto AND score >= minDipScore)
  const dips: Array<{
    symbol: string;
    last_buy_px: number;
    current_px: number;
    chg_pct: number;
    open_invested_amt: number;
    context_score: number;
  }> = [];

  for (const [sym, info] of Object.entries(held)) {
    const px = params.prices[sym];
    const rankObj = rankedBySymbol.get(sym);
    const score = rankObj?.context_score ?? 0;
    if (
      typeof px === 'number' &&
      px > 0 &&
      !vetoedSet.has(sym) &&
      score >= minDipScore &&
      r2(info.cost + dBase) <= cap3x &&
      info.last_px > 0
    ) {
      const chg = ((px - info.last_px) / info.last_px) * 100.0;
      if (chg <= -dipThreshold) {
        dips.push({
          symbol: sym,
          last_buy_px: info.last_px,
          current_px: px,
          chg_pct: r2(chg),
          open_invested_amt: info.cost,
          context_score: score,
        });
      }
    }
  }

  if (dips.length > 0) {
    // Prefer deepest qualified dip; tie-break by higher ContextSix score, then symbol
    dips.sort(
      (a, b) =>
        a.chg_pct - b.chg_pct ||
        b.context_score - a.context_score ||
        a.symbol.localeCompare(b.symbol)
    );
    const chosen = dips[0];
    const units = Math.floor(dBase / chosen.current_px);
    if (units >= 1) {
      const investedAmt = r2(units * chosen.current_px);

      // Deploy accumulated Parked Reserve into additional qualified dips on the same day
      const extraDipOrders: NonNullable<AllocationDecision['extra_dip_orders']> = [];
      for (let i = 1; i < dips.length && availableParkedReserve >= dBase; i++) {
        const extra = dips[i];
        const extraUnits = Math.floor(dBase / extra.current_px);
        if (extraUnits >= 1) {
          const extraInvested = r2(extraUnits * extra.current_px);
          if (extraInvested <= availableParkedReserve) {
            availableParkedReserve = r2(availableParkedReserve - extraInvested);
            extraDipOrders.push({
              symbol: extra.symbol,
              entry_px: extra.current_px,
              target_6pct_px: roundToNseTick(extra.current_px * targetMult),
              units: extraUnits,
              invested_amt: extraInvested,
              chg_pct: extra.chg_pct,
              context_score: extra.context_score,
            });
          }
        }
      }

      return {
        action: 'BUY_ETF',
        rule: 'P1_DIP_3PCT',
        symbol: chosen.symbol,
        entry_px: chosen.current_px,
        target_6pct_px: roundToNseTick(chosen.current_px * targetMult),
        units,
        invested_amt: investedAmt,
        cap_3x: cap3x,
        dip_candidates: dips,
        extra_dip_orders: extraDipOrders,
        top5_symbols: top5.map((t) => t.symbol),
        theme_cap_blocked: themeCapBlocked,
        reason:
          extraDipOrders.length > 0
            ? `${chosen.symbol} dipped ${chosen.chg_pct.toFixed(2)}% (score ${chosen.context_score.toFixed(1)}, no macro veto). Also deploying parked reserve into ${extraDipOrders.map((e) => e.symbol).join(', ')}.`
            : `${chosen.symbol} dropped ${chosen.chg_pct.toFixed(2)}% from last buy ${formatINR(chosen.last_buy_px)} (score ${chosen.context_score.toFixed(1)} >= ${minDipScore}, open ${formatINR(chosen.open_invested_amt)} within ${formatINR(cap3x)} Cap_3x).`,
      };
    }
  }

  // 4. Priority 2 — Non-Repeating Top-5 Rotation (only ETFs clearing >= minEntryScore & Theme Cluster Cap)
  for (const etf of top5) {
    const px = params.prices[etf.symbol];
    if (!held[etf.symbol] && typeof px === 'number' && px > 0 && dBase <= cap3x) {
      const units = Math.floor(dBase / px);
      if (units >= 1) {
        const investedAmt = r2(units * px);
        const themeLabel = formatThemeClusterLabel(resolveTheme(etf.symbol));
        const themeCapNote =
          maxEtfsPerTheme > 0 && themeCapBlocked.length > 0
            ? ` (Theme Cap Max ${maxEtfsPerTheme} skipped ${themeCapBlocked
                .slice(0, 2)
                .map((b) => `${b.symbol} [${formatThemeClusterLabel(b.theme)}]`)
                .join(', ')})`
            : '';
        return {
          action: 'BUY_ETF',
          rule: 'P2_TOP5_NEW',
          symbol: etf.symbol,
          entry_px: px,
          target_6pct_px: roundToNseTick(px * targetMult),
          units,
          invested_amt: investedAmt,
          cap_3x: cap3x,
          dip_candidates: [],
          extra_dip_orders: [],
          top5_symbols: top5.map((t) => t.symbol),
          theme_cap_blocked: themeCapBlocked,
          reason: `No qualified held ETF dipped <= -${dipThreshold.toFixed(1)}%. Rotating to unheld Rank #${etf.rank_order} ${etf.symbol} [${themeLabel}] (score ${etf.context_score.toFixed(1)} >= ${minEntryScore}) at ${formatINR(px)}${themeCapNote}.`,
        };
      }
    }
  }

  // 5. Priority 3 — Revisit Already-Held Top-5 ETFs (disabled under v1.2 Smart Cash Parking so 2nd/3rd tranches only scale in on real dips, never at peaks)
  if (!avoidPeakRevisit) {
    for (const etf of top5) {
      const px = params.prices[etf.symbol];
      if (
        held[etf.symbol] &&
        typeof px === 'number' &&
        px > 0 &&
        r2(held[etf.symbol].cost + dBase) <= cap3x
      ) {
        const units = Math.floor(dBase / px);
        if (units >= 1) {
          const investedAmt = r2(units * px);
          return {
            action: 'BUY_ETF',
            rule: 'P3_TOP5_REVISIT',
            symbol: etf.symbol,
            entry_px: px,
            target_6pct_px: roundToNseTick(px * targetMult),
            units,
            invested_amt: investedAmt,
            cap_3x: cap3x,
            dip_candidates: [],
            extra_dip_orders: [],
            top5_symbols: top5.map((t) => t.symbol),
            theme_cap_blocked: themeCapBlocked,
            reason: `All qualified Top-5 ETFs are already held. Revisiting Rank #${etf.rank_order} ${etf.symbol} (score ${etf.context_score.toFixed(1)}, open ${formatINR(held[etf.symbol].cost)} + ${formatINR(dBase)} <= ${formatINR(cap3x)} Cap_3x).`,
          };
        }
      }
    }
  }

  // 6. Fallback — Smart Cash Parking in Liquid ETF (Dry Powder for Future Unheld Leaders or Multi-Dip Days)
  return {
    action: 'PARK_LIQUID',
    rule: parkRule,
    symbol: liquidSymbol,
    invested_amt: r2(dBase),
    cap_3x: cap3x,
    dip_candidates: [],
    extra_dip_orders: [],
    top5_symbols: top5.map((t) => t.symbol),
    theme_cap_blocked: themeCapBlocked,
    reason:
      top5.length === 0
        ? maxEtfsPerTheme > 0 && themeCapBlocked.length > 0
          ? `All qualified ETFs >= ${minEntryScore} belong to already-held themes (Theme Cap Max ${maxEtfsPerTheme}). Parking ${formatINR(dBase)} in ${liquidSymbol} for fresh sector leaders or dip-adds.`
          : `No ETF passed ContextSix v1.2 quality floor (score >= ${minEntryScore}, no macro/iNAV veto). Parking ${formatINR(dBase)} in ${liquidSymbol} as dry powder for future dip opportunities.`
        : avoidPeakRevisit
        ? `All qualified Top-5 ETFs (${top5.map((t) => t.symbol).join(', ')}) are already held and none dipped <= -${dipThreshold.toFixed(1)}%. Parking ${formatINR(dBase)} in ${liquidSymbol} rather than chasing peaks; dry powder will deploy on qualified multi-dip days.`
        : `All qualified Top-5 ETFs have reached ${formatINR(cap3x)} Cap_3x or are macro-vetoed; parking ${formatINR(dBase)} in ${liquidSymbol}.`,
  };
}

export interface LiveLotStretchGuidance {
  verdict: 'OPEN_HOLD' | 'EXIT_6PCT_NOW' | 'HOLD_STRETCH' | 'EXIT_STRETCH_CAP';
  label: string;
  detail: string;
  floorPx: number | null;
  capPx: number | null;
}

/**
 * Evaluates live Profit-Stretch guidance for an open specific lot using active ContextSix controls.
 */
export function evaluateLiveLotStretchGuidance(params: {
  entryPx: number;
  livePx: number;
  targetPx: number;
  targetProfitPct: number;
  mode: ProfitStretchMode;
  instrument?: EtfInstrument | null;
  ranked?: RankedETF | null;
}): LiveLotStretchGuidance {
  const { entryPx, livePx, targetPx, targetProfitPct, mode, instrument, ranked } = params;
  const gainPct = entryPx > 0 ? r2(((livePx - entryPx) / entryPx) * 100) : 0;

  if (livePx < targetPx) {
    return {
      verdict: 'OPEN_HOLD',
      label: 'Open',
      detail: `Holding toward +${targetProfitPct.toFixed(1)}% target (${formatINR(targetPx)}).`,
      floorPx: null,
      capPx: null,
    };
  }

  if (mode === 'FIXED_TARGET') {
    return {
      verdict: 'EXIT_6PCT_NOW',
      label: `Book +${targetProfitPct.toFixed(1)}%`,
      detail: 'Fixed target mode active — settle profit now and recycle capital.',
      floorPx: targetPx,
      capPx: targetPx,
    };
  }

  const capPct = mode === 'ELITE_SMA10_CAP10' ? 10 : mode === 'ELITE_SMA10_CAP12' ? 12 : 0;
  const capPx = capPct > 0 ? roundToNseTick(entryPx * (1 + capPct / 100)) : null;

  if (capPx !== null && livePx >= capPx) {
    return {
      verdict: 'EXIT_STRETCH_CAP',
      label: `Book +${capPct}% Cap`,
      detail: `Hit +${capPct}% swing stretch ceiling (${formatINR(capPx)}) — book profit now.`,
      floorPx: roundToNseTick(entryPx * 1.06),
      capPx,
    };
  }

  // Parse MFI_14 and RSI_14 if present in flow note from AI/quantitative run
  const note = ranked?.etf_flow_note ?? '';
  const mfiMatch = note.match(/MFI(?:\s*14)?[:\s]*([0-9]+(?:\.[0-9]+)?)/i);
  const rsi14Match = note.match(/RSI\s*14[:\s]*([0-9]+(?:\.[0-9]+)?)/i);
  const mfi14 = mfiMatch ? Number(mfiMatch[1]) : null;
  const rsi14 = rsi14Match ? Number(rsi14Match[1]) : null;

  const noVeto = Boolean(ranked && !ranked.macro_veto_flag && !ranked.inav_veto_flag);
  const scoreOk = (ranked?.context_score ?? 0) >= 68;
  const above200 = instrument ? instrument.sma200 <= 0 || livePx > instrument.sma200 : true;
  const mfiOk = mfi14 === null || mfi14 >= 60;
  const rsiOk = rsi14 === null ? (instrument ? instrument.rsi2 <= 92 : true) : rsi14 <= 76;

  const isElite = noVeto && scoreOk && above200 && mfiOk && rsiOk;
  const floorPct = gainPct >= 7.5 ? 6.0 : 5.5;
  const floorPx = roundToNseTick(entryPx * (1 + floorPct / 100));

  if (isElite) {
    return {
      verdict: 'HOLD_STRETCH',
      label: capPct > 0 ? `Hold Stretch (→+${capPct}%)` : 'Hold Stretch (SMA-10)',
      detail: `Elite trend active (Score ${ranked!.context_score.toFixed(1)} ≥68, >200D, no veto). Protect EOD floor ${formatINR(floorPx)} (+${floorPct.toFixed(1)}%) & exit if Close < SMA-10.`,
      floorPx,
      capPx,
    };
  }

  const reasons: string[] = [];
  if (!ranked) reasons.push('no fresh ranking');
  if (ranked?.macro_veto_flag || ranked?.inav_veto_flag) reasons.push('veto active');
  if (!scoreOk) reasons.push(`score ${(ranked?.context_score ?? 0).toFixed(0)} < 68`);
  if (!above200) reasons.push('below 200-SMA');
  if (!mfiOk && mfi14 !== null) reasons.push(`MFI14 ${mfi14.toFixed(0)} < 60`);
  if (!rsiOk) reasons.push(rsi14 !== null ? `RSI14 ${rsi14.toFixed(0)} > 76` : 'RSI stretched');

  return {
    verdict: 'EXIT_6PCT_NOW',
    label: `Book +${targetProfitPct.toFixed(1)}% Now`,
    detail: `Elite stretch gate not met (${reasons.join(', ')}) — book +${gainPct.toFixed(1)}% profit now.`,
    floorPx: targetPx,
    capPx,
  };
}

export interface IntradaySellTriggerPlan {
  priority: 'IMMEDIATE_SELL' | 'DUAL_GTT_STRETCH' | 'SET_INTRADAY_TRIGGER' | 'GTT_STANDING';
  orderTypeLabel: string;
  headline: string;
  primaryTriggerPx: number;
  primaryTargetPct: number;
  protectiveFloorPx: number | null;
  protectiveFloorPct: number | null;
  distanceToTriggerPct: number;
  intradayHitLikelihood: 'HIGH' | 'MODERATE' | 'LOW';
  newsOverrideApplied: boolean;
  antiGreedReason: string;
}

/**
 * Computes exact NSE-tick-rounded (₹0.05) pre-market / intraday broker sell trigger (GTT / Limit Order)
 * combining ContextSix v1.4 technical Profit-Stretch rules with today's verified Pre-Market News Audit.
 * Anti-greed law: anything above +6% is already a win — stretch only when trend AND verified news align.
 */
export function computeIntradaySellTriggerPlan(params: {
  entryPx: number;
  livePx: number;
  targetPx: number;
  targetProfitPct: number;
  mode: ProfitStretchMode;
  guidance: LiveLotStretchGuidance;
  newsGuidance?: PositionNewsGuidance | null;
}): IntradaySellTriggerPlan {
  const { entryPx, livePx, targetPx, targetProfitPct, mode, guidance, newsGuidance } = params;
  const pnlPct = entryPx > 0 ? r2(((livePx - entryPx) / entryPx) * 100) : 0;
  const baseTargetPx = roundToNseTick(targetPx);
  const pctGapToBase = livePx > 0 ? r2(((baseTargetPx - livePx) / livePx) * 100) : 0;

  // 1. News override: if already above +6% and verified pre-market news warns to BOOK_6PCT_NOW
  if (
    pnlPct >= targetProfitPct &&
    (guidance.verdict === 'EXIT_6PCT_NOW' ||
      guidance.verdict === 'EXIT_STRETCH_CAP' ||
      newsGuidance?.stretchAction === 'BOOK_6PCT_NOW')
  ) {
    const newsOverrideApplied =
      guidance.verdict === 'HOLD_STRETCH' && newsGuidance?.stretchAction === 'BOOK_6PCT_NOW';
    const sellPx = roundToNseTick(Math.max(livePx, baseTargetPx));
    const sellPct = entryPx > 0 ? r2(((sellPx - entryPx) / entryPx) * 100) : targetProfitPct;
    return {
      priority: 'IMMEDIATE_SELL',
      orderTypeLabel: 'Limit Sell @ Open / Marketable Limit',
      headline: newsOverrideApplied
        ? `News Alert: Lock +${pnlPct.toFixed(1)}% Win Now`
        : `Set Immediate Sell @ ${formatINR(sellPx)}`,
      primaryTriggerPx: sellPx,
      primaryTargetPct: sellPct,
      protectiveFloorPx: baseTargetPx,
      protectiveFloorPct: targetProfitPct,
      distanceToTriggerPct: 0,
      intradayHitLikelihood: 'HIGH',
      newsOverrideApplied,
      antiGreedReason: newsOverrideApplied
        ? `Pre-market news caution (${newsGuidance?.catalystSummary || 'sector headwind'}). Anything above +${targetProfitPct.toFixed(1)}% is a win — lock profit instead of stretching.`
        : guidance.detail,
    };
  }

  // 2. Above +6% and Elite Profit-Stretch active -> Dual GTT (Protective Floor + Upper Intraday Spike Limit)
  if (pnlPct >= targetProfitPct && guidance.verdict === 'HOLD_STRETCH') {
    const modeCapPct = mode === 'ELITE_SMA10_CAP10' ? 10 : mode === 'ELITE_SMA10_CAP12' ? 12 : 12;
    const isBullishNews = newsGuidance?.stretchAction === 'STRETCH_HIGHER';
    const isTightNews = newsGuidance?.stretchAction === 'HOLD_TIGHT_FLOOR';

    const rawFloorPct =
      newsGuidance?.protectiveFloorPct && newsGuidance.protectiveFloorPct >= 5.5
        ? Math.min(pnlPct - 0.3, Math.max(5.5, newsGuidance.protectiveFloorPct))
        : pnlPct >= 7.5 || isTightNews
        ? targetProfitPct
        : 5.5;
    const protectiveFloorPct = r2(Math.max(5.5, rawFloorPct));
    const protectiveFloorPx = roundToNseTick(entryPx * (1 + protectiveFloorPct / 100));

    let upperPct: number;
    if (newsGuidance?.recommendedUpperTriggerPct && newsGuidance.recommendedUpperTriggerPct > pnlPct + 0.5) {
      upperPct = Math.min(modeCapPct, Math.max(targetProfitPct + 1.5, newsGuidance.recommendedUpperTriggerPct));
    } else if (isBullishNews) {
      upperPct = Math.min(modeCapPct, Math.max(pnlPct + 2.5, 10.0));
    } else if (isTightNews) {
      upperPct = Math.min(modeCapPct, Math.max(pnlPct + 1.2, 8.0));
    } else {
      upperPct = Math.min(modeCapPct, Math.max(pnlPct + 2.0, 9.0));
    }
    upperPct = r2(upperPct);
    const upperTriggerPx = roundToNseTick(entryPx * (1 + upperPct / 100));
    const distPct = livePx > 0 ? r2(((upperTriggerPx - livePx) / livePx) * 100) : 0;

    return {
      priority: 'DUAL_GTT_STRETCH',
      orderTypeLabel: 'Broker OCO / Dual GTT (Floor + Spike Target)',
      headline: `Stretch Target ${formatINR(upperTriggerPx)} (+${upperPct.toFixed(1)}%) · Floor ${formatINR(protectiveFloorPx)}`,
      primaryTriggerPx: upperTriggerPx,
      primaryTargetPct: upperPct,
      protectiveFloorPx,
      protectiveFloorPct,
      distanceToTriggerPct: distPct,
      intradayHitLikelihood: distPct <= 2.2 ? 'HIGH' : distPct <= 4.0 ? 'MODERATE' : 'LOW',
      newsOverrideApplied: Boolean(newsGuidance),
      antiGreedReason: newsGuidance
        ? `${newsGuidance.antiGreedNote} Floor at +${protectiveFloorPct.toFixed(1)}% guarantees you keep your win while catching an intraday spike to +${upperPct.toFixed(1)}%.`
        : `Anything above +${targetProfitPct.toFixed(1)}% is a win. Protect +${protectiveFloorPct.toFixed(1)}% floor and auto-book if intraday momentum spikes to +${upperPct.toFixed(1)}%.`,
    };
  }

  // 3. Approaching +6% target (within 3.5% of target — high/moderate chance to touch intraday!)
  if (pctGapToBase > 0 && pctGapToBase <= 3.5) {
    // If strong bullish news + stretch mode active, suggest +6.0% base OR +7.0% news spike limit (never greedy)
    const bullishStretchBoost =
      mode !== 'FIXED_TARGET' && newsGuidance?.stretchAction === 'STRETCH_HIGHER';
    const triggerPct = bullishStretchBoost ? r2(targetProfitPct + 1.0) : targetProfitPct;
    const triggerPx = bullishStretchBoost
      ? roundToNseTick(entryPx * (1 + triggerPct / 100))
      : baseTargetPx;
    const distPct = livePx > 0 ? r2(((triggerPx - livePx) / livePx) * 100) : pctGapToBase;

    return {
      priority: 'SET_INTRADAY_TRIGGER',
      orderTypeLabel: 'Pre-Market Intraday Limit Sell / GTT',
      headline: `Set Sell Trigger @ ${formatINR(triggerPx)} (+${triggerPct.toFixed(1)}%) before 9:15 AM`,
      primaryTriggerPx: triggerPx,
      primaryTargetPct: triggerPct,
      protectiveFloorPx: null,
      protectiveFloorPct: null,
      distanceToTriggerPct: distPct,
      intradayHitLikelihood: distPct <= 1.8 ? 'HIGH' : 'MODERATE',
      newsOverrideApplied: bullishStretchBoost,
      antiGreedReason: bullishStretchBoost
        ? `Only +${pctGapToBase.toFixed(1)}% from +${targetProfitPct.toFixed(1)}% with bullish pre-market news (${newsGuidance?.catalystSummary || 'sector tailwind'}). Set +${triggerPct.toFixed(1)}% spike sell trigger (or keep +${targetProfitPct.toFixed(1)}% at ${formatINR(baseTargetPx)} to lock fast).`
        : `Only +${distPct.toFixed(1)}% away from +${targetProfitPct.toFixed(1)}% — strong chance to hit on an intraday spike. Place a Limit Sell / GTT at ${formatINR(triggerPx)} before market open so it executes automatically.`,
    };
  }

  // 4. Early hold or dip zone (> 3.5% away from target)
  return {
    priority: 'GTT_STANDING',
    orderTypeLabel: 'Standing GTT Target Sell',
    headline: `Standing GTT @ ${formatINR(baseTargetPx)} (+${targetProfitPct.toFixed(1)}%)`,
    primaryTriggerPx: baseTargetPx,
    primaryTargetPct: targetProfitPct,
    protectiveFloorPx: null,
    protectiveFloorPct: null,
    distanceToTriggerPct: pctGapToBase,
    intradayHitLikelihood: 'LOW',
    newsOverrideApplied: false,
    antiGreedReason: newsGuidance
      ? `${newsGuidance.catalystSummary} Keep standing +${targetProfitPct.toFixed(1)}% GTT at ${formatINR(baseTargetPx)}.`
      : `Still +${pctGapToBase.toFixed(1)}% below +${targetProfitPct.toFixed(1)}% target — optional standing GTT at ${formatINR(baseTargetPx)}.`,
  };
}

/**
 * Exact CapitalGrid-ETF Exit Proceeds, Friction, 20% STCG Tax, AI Recovery, and 60/30/10 Waterfall.
 */
export function calculateExitWaterfall(params: {
  symbol: string;
  buy_cost: number;
  exit_val: number;
  stt_rate?: number;
  other_fee_rate?: number;
  stcg_rate?: number;
  unrecovered_ai_cost?: number;
  split_reinvest_pct?: number;
  split_dividend_pct?: number;
  split_ai_reserve_pct?: number;
}): ExitSettlementResult {
  const sttRate = params.stt_rate ?? 0.001;
  const otherRate = params.other_fee_rate ?? 0.0005;
  const stcgRate = params.stcg_rate ?? 0.2;
  const unrecoveredAi = Math.max(0, params.unrecovered_ai_cost ?? 0);
  const splitReinvest = params.split_reinvest_pct ?? 0.6;
  const splitDividend = params.split_dividend_pct ?? 0.3;
  const splitAiReserve = params.split_ai_reserve_pct ?? 0.1;

  const buyCost = r2(params.buy_cost);
  const exitVal = r2(params.exit_val);
  const grossPnl = r2(exitVal - buyCost);
  const turnover = r2(buyCost + exitVal);
  const sttCost = r2(turnover * sttRate);
  const otherFees = r2(turnover * otherRate);
  const txFriction = r2(sttCost + otherFees);
  const preTaxGain = r2(Math.max(0, grossPnl - txFriction));
  const estStcgTax = r2(preTaxGain * stcgRate);
  const netPostTax = r2(grossPnl - txFriction - estStcgTax);

  // Clear any prior unrecovered AI cost before 60/30/10 waterfall
  const positiveNet = Math.max(0, netPostTax);
  const aiRecovered = r2(Math.min(positiveNet, unrecoveredAi));
  const distributableNet = r2(Math.max(0, positiveNet - aiRecovered));

  const split60 = r2(distributableNet * splitReinvest);
  const split30 = r2(distributableNet * splitDividend);
  const split10 = r2(distributableNet * splitAiReserve);

  return {
    symbol: params.symbol,
    buy_cost: buyCost,
    exit_val: exitVal,
    gross_pnl: grossPnl,
    turnover,
    stt_cost: sttCost,
    other_fees: otherFees,
    tx_friction: txFriction,
    pre_tax_gain: preTaxGain,
    est_stcg_tax: estStcgTax,
    net_post_tax: netPostTax,
    ai_recovered: aiRecovered,
    distributable_net: distributableNet,
    split_60_reinvest: split60,
    split_30_dividend: split30,
    split_10_ai_reserve: split10,
  };
}

/**
 * Monthly AI Subscription Deduction (₹2,000/month default).
 * Deducted strictly from realized profit reserves (first ai_reserve_pool, then reinvest_pool).
 * Shortfall is logged in unrecovered_ai_cost rather than eroding principal.
 */
export function calculateAiCostDeduction(params: {
  monthly_cost: number;
  ai_reserve_pool: number;
  reinvest_pool: number;
  current_unrecovered_ai_cost: number;
}): AiCostDeductionResult {
  const cost = r2(Math.max(0, params.monthly_cost));
  const reserveAvail = Math.max(0, params.ai_reserve_pool);
  const fromAiReserve = r2(Math.min(reserveAvail, cost));
  const remainingAfterReserve = r2(cost - fromAiReserve);

  const reinvestAvail = Math.max(0, params.reinvest_pool);
  const fromReinvestPool = r2(Math.min(reinvestAvail, remainingAfterReserve));

  const totalCovered = r2(fromAiReserve + fromReinvestPool);
  const shortfall = r2(Math.max(0, cost - totalCovered));

  return {
    monthly_cost: cost,
    from_ai_reserve: fromAiReserve,
    from_reinvest_pool: fromReinvestPool,
    total_covered: totalCovered,
    unrecovered_ai_delta: shortfall,
    new_unrecovered_ai_cost: r2(params.current_unrecovered_ai_cost + shortfall),
  };
}

/**
 * Unitized NAV Partner Subscription Calculation (Pages 10-12 & 16-17).
 */
export function calculatePartnerSubscription(params: {
  partner_name: string;
  capital_added: number;
  current_fund_nav: number;
  current_total_units: number;
}): PartnerSubscribeResult {
  const navPerUnit =
    params.current_total_units > 0
      ? r4(params.current_fund_nav / params.current_total_units)
      : 100.0;
  const newUnits = r4(params.capital_added / navPerUnit);
  const postFundNav = r2(params.current_fund_nav + params.capital_added);
  const postTotalUnits = r4(params.current_total_units + newUnits);
  const ownershipPct = postTotalUnits > 0 ? r2((newUnits / postTotalUnits) * 100) : 100;

  return {
    partner_name: params.partner_name,
    nav_per_unit: navPerUnit,
    units_issued: newUnits,
    post_fund_nav: postFundNav,
    post_total_units: postTotalUnits,
    new_ownership_pct: ownershipPct,
  };
}

/**
 * Partner Exit / Unit Redemption Calculation (Page 11).
 * settlement = min(contributed_capital, round(units_held * NAV_per_unit, 2)).
 * Prior profit-funded dividends remain with the investor.
 */
export function calculatePartnerExit(params: {
  partner_name: string;
  contributed_capital: number;
  units_held: number;
  cumulative_dividends_paid: number;
  nav_per_unit: number;
  available_liquid_balance: number;
}): PartnerExitResult {
  const mtmValue = r2(params.units_held * params.nav_per_unit);
  const settlement = r2(Math.min(params.contributed_capital, mtmValue));
  return {
    partner_name: params.partner_name,
    contributed_capital: r2(params.contributed_capital),
    units_redeemed: r4(params.units_held),
    nav_per_unit: r4(params.nav_per_unit),
    mtm_unit_value: mtmValue,
    settlement_amount: settlement,
    cumulative_dividends_retained: r2(params.cumulative_dividends_paid),
    total_cash_received_lifetime: r2(settlement + params.cumulative_dividends_paid),
    sufficient_liquidity: params.available_liquid_balance >= settlement,
  };
}

/**
 * Dividend Distribution with Operator "Brain" Carry (20% split 50-50 between founders
 * when external CO_INVESTORs participate; 50-50 between founders when only founders are active).
 */
export function calculateDividendDistribution(params: {
  dividendPool: number;
  operatorCarryPct: number;
  partners: PartnerAccount[];
}): DividendPayoutLine[] {
  const active = params.partners.filter((p) => p.activeFlag && p.unitsHeld > 0);
  if (active.length === 0 || params.dividendPool <= 0) return [];

  const founders = active.filter(
    (p) => p.role === 'FOUNDER_BRAIN' || p.role === 'FOUNDER_CAPITAL'
  );
  const externalInvestors = active.filter((p) => p.role === 'CO_INVESTOR');
  const totalUnits = active.reduce((sum, p) => sum + p.unitsHeld, 0);

  // If only founders are active, split evenly 50-50 (or pro-rata across founders)
  if (externalInvestors.length === 0) {
    const share = r2(params.dividendPool / active.length);
    return active.map((p, idx) => {
      // Absorb any 1-paisa rounding difference on the first founder
      const adjusted =
        idx === 0
          ? r2(params.dividendPool - share * (active.length - 1))
          : share;
      return {
        partnerId: p.id,
        partnerName: p.partnerName,
        role: p.role,
        carryShare: 0,
        proRataShare: adjusted,
        totalPayout: adjusted,
      };
    });
  }

  // External co-investors are present: apply Operator Brain Carry (default 20%) split equally among founders
  const carryPool = r2(params.dividendPool * params.operatorCarryPct);
  const proRataPool = r2(params.dividendPool - carryPool);
  const founderCarryEach = founders.length > 0 ? r2(carryPool / founders.length) : 0;

  return active.map((p) => {
    const isFounder = p.role === 'FOUNDER_BRAIN' || p.role === 'FOUNDER_CAPITAL';
    const carryShare = isFounder ? founderCarryEach : 0;
    const proRataShare = totalUnits > 0 ? r2(proRataPool * (p.unitsHeld / totalUnits)) : 0;
    return {
      partnerId: p.id,
      partnerName: p.partnerName,
      role: p.role,
      carryShare,
      proRataShare,
      totalPayout: r2(carryShare + proRataShare),
    };
  });
}

/**
 * Fund NAV & Portfolio Metrics computation.
 * Keeps realized profit strictly separate from unrealized paper P&L.
 */
export function computeFundMetrics(
  fund: FundWorkspace,
  instruments: EtfInstrument[],
  positions: TranchePosition[],
  partners: PartnerAccount[]
): FundMetrics {
  const priceMap: Record<string, number> = {};
  for (const inst of instruments) {
    priceMap[inst.symbol] = inst.closePx;
  }

  const openPositions = positions.filter((p) => p.status === 'OPEN');
  const closedPositions = positions.filter((p) => p.status === 'CLOSED_6PCT');

  let openMarketVal = 0;
  let openCostVal = 0;
  const exitReadyPositions: TranchePosition[] = [];

  for (const lot of openPositions) {
    const livePx = priceMap[lot.symbol] ?? lot.entryPx;
    openMarketVal = r2(openMarketVal + lot.units * livePx);
    openCostVal = r2(openCostVal + lot.investedAmt);
    if (livePx >= lot.target6pctPx) {
      exitReadyPositions.push(lot);
    }
  }

  const unrealizedPnl = r2(openMarketVal - openCostVal);
  const unrealizedPnlPct = openCostVal > 0 ? r2((unrealizedPnl / openCostVal) * 100) : 0;
  const liquidAndCash = r2(fund.liquidBalance + fund.cashBalance);
  const accruedLiabilities = r2(fund.accruedTaxReserve + fund.unrecoveredAiCost);
  const fundNav = r2(openMarketVal + liquidAndCash - accruedLiabilities);

  const activePartners = partners.filter((p) => p.activeFlag);
  const totalActiveUnits = r4(activePartners.reduce((s, p) => s + p.unitsHeld, 0));
  const navPerUnit = totalActiveUnits > 0 ? r4(fundNav / totalActiveUnits) : 100.0;

  return {
    openMarketVal,
    openCostVal,
    unrealizedPnl,
    unrealizedPnlPct,
    liquidAndCash,
    accruedLiabilities,
    fundNav,
    totalActiveUnits,
    navPerUnit,
    cap3x: r2(fund.dBase * fund.capMultiplier),
    openTranchesCount: openPositions.length,
    closedTranchesCount: closedPositions.length,
    exitReadyPositions,
  };
}
