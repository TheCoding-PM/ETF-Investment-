import { evaluateDD3XSignal, r2, roundToNseTick } from './math.ts';
import { getEtfThemeCluster } from './universe.ts';
import type { RankedETF } from '../types/capitalgrid.ts';
import type {
  EquityCurvePoint,
  EtfBreakdownStat,
  HoldingBucketStat,
  RuleBreakdownStat,
  SimulatedTrade,
  SimulationExitReason,
  SimulationParams,
  SimulationReport,
  SimulationTradeRule,
} from '../types/simulation.ts';

export interface HistoricalEtfMeta {
  symbol: string;
  name: string;
  category: string;
  underlyingIndex?: string;
  isOverseas: boolean;
}

export interface DailyBar {
  date: string; // YYYY-MM-DD
  close: number;
  high: number;
  low: number;
  volume: number;
}

export interface HistoricalSeriesMap {
  metaBySymbol: Map<string, HistoricalEtfMeta>;
  barsBySymbol: Map<string, DailyBar[]>;
}

interface InternalOpenLot {
  tradeNo: number;
  symbol: string;
  name: string;
  category: string;
  themeCluster: string;
  trancheNumber: number;
  rule: SimulationTradeRule;
  entryScore: number;
  entryDate: string;
  entryDayIdx: number;
  entryPx: number;
  units: number;
  investedAmt: number;
  targetPx: number;
  lowestSeenPx: number;
  peakClosePx: number;
  stretched: boolean;
  createdAtMs: number;
}

function diffCalendarDays(startIso: string, endIso: string): number {
  const s = Date.parse(`${startIso}T00:00:00Z`);
  const e = Date.parse(`${endIso}T00:00:00Z`);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return 0;
  return Math.max(0, Math.round((e - s) / 86400000));
}

function computeWilderRsi(closes: number[], period: number): number {
  const n = closes.length;
  if (n < period + 1) return 50;
  const lookback = Math.min(n - 1, Math.max(period * 4, 60));
  const start = n - 1 - lookback;
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = start + 1; i <= start + period && i < n; i++) {
    const chg = closes[i] - closes[i - 1];
    if (chg > 0) avgGain += chg;
    else avgLoss += -chg;
  }
  avgGain /= period;
  avgLoss /= period;
  for (let i = start + period + 1; i < n; i++) {
    const chg = closes[i] - closes[i - 1];
    const gain = chg > 0 ? chg : 0;
    const loss = chg < 0 ? -chg : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }
  if (avgLoss === 0) return avgGain === 0 ? 50 : 98;
  const rs = avgGain / avgLoss;
  return r2(100 - 100 / (1 + rs));
}

function computeSma(closes: number[], period: number): number | null {
  if (closes.length < period) return null;
  let sum = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    sum += closes[i];
  }
  return sum / period;
}

/**
 * Real 14-day Money Flow Index (MFI_14) from daily OHLCV bars strictly <= idx.
 */
function computeMfi14(bars: DailyBar[], idx: number): number {
  if (idx < 14) return 50;
  let posFlow = 0;
  let negFlow = 0;
  for (let k = idx - 13; k <= idx; k++) {
    const cur = bars[k];
    const prev = bars[k - 1];
    const tpCur = (cur.high + cur.low + cur.close) / 3;
    const tpPrev = (prev.high + prev.low + prev.close) / 3;
    const rawMf = tpCur * Math.max(cur.volume, 1);
    if (tpCur > tpPrev) posFlow += rawMf;
    else if (tpCur < tpPrev) negFlow += rawMf;
  }
  if (negFlow === 0) return posFlow === 0 ? 50 : 95;
  const ratio = posFlow / negFlow;
  return r2(100 - 100 / (1 + ratio));
}

/**
 * 20-day Average True Range as % of Close (Condition C5 volatility / event-risk proxy).
 */
function computeAtr20Pct(bars: DailyBar[], idx: number): number {
  if (idx < 20) return 1.2;
  let sumTr = 0;
  for (let k = idx - 19; k <= idx; k++) {
    const cur = bars[k];
    const prevClose = bars[k - 1].close;
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prevClose),
      Math.abs(cur.low - prevClose)
    );
    sumTr += tr;
  }
  const atr = sumTr / 20;
  const close = bars[idx].close;
  return close > 0 ? r2((atr / close) * 100) : 1.2;
}

/**
 * 20-day Average Daily Turnover in INR (Condition C3 liquidity gate: >= ₹1.5 Cr).
 */
function computeTurnover20dInr(bars: DailyBar[], idx: number): number {
  const start = Math.max(0, idx - 19);
  const count = idx - start + 1;
  if (count <= 0) return 0;
  let sum = 0;
  for (let k = start; k <= idx; k++) {
    sum += bars[k].close * Math.max(0, bars[k].volume);
  }
  return sum / count;
}

interface LotExitIndicators {
  sma10: number | null;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  mfi14: number;
  rsi14: number;
  macroVeto: boolean;
  inavVeto: boolean;
}

/**
 * Strictly point-in-time (<= idx) technical & veto indicators for a held lot on `date`.
 * Computed directly from barsBySymbol so a held lot always evaluates stretch/exit rules
 * even if its 20d turnover temporarily dips below the new-entry liquidity filter.
 */
function computeLotExitIndicators(
  symbol: string,
  date: string,
  metaBySymbol: Map<string, HistoricalEtfMeta>,
  barIndexBySymbol: Map<string, Map<string, number>>,
  barsBySymbol: Map<string, DailyBar[]>
): LotExitIndicators | null {
  const idxMap = barIndexBySymbol.get(symbol);
  const bars = barsBySymbol.get(symbol);
  const meta = metaBySymbol.get(symbol);
  if (!idxMap || !bars || !meta) return null;
  const idx = idxMap.get(date);
  if (idx === undefined || idx < 15) return null;
  const close = bars[idx].close;
  if (!(close > 0)) return null;

  const sliceStart = Math.max(0, idx - 210);
  const closes: number[] = [];
  for (let k = sliceStart; k <= idx; k++) {
    closes.push(bars[k].close);
  }

  const sma10 = computeSma(closes, 10);
  const sma20 = computeSma(closes, Math.min(20, closes.length));
  const sma50 = computeSma(closes, Math.min(50, closes.length));
  const sma200 = computeSma(closes, Math.min(200, closes.length));
  const mfi14 = computeMfi14(bars, idx);
  const rsi14 = computeWilderRsi(closes, 14);

  const px5 = closes[Math.max(0, closes.length - 6)];
  const px20 = closes[Math.max(0, closes.length - 21)];
  const ret5 = px5 > 0 ? ((close - px5) / px5) * 100 : 0;
  const ret20 = px20 > 0 ? ((close - px20) / px20) * 100 : 0;

  const aboveSma50 = sma50 !== null ? close > sma50 : true;
  const aboveSma200 = sma200 !== null ? close > sma200 : true;
  const distSma200Pct = sma200 && sma200 > 0 ? ((close - sma200) / sma200) * 100 : 0;

  const macroVeto =
    (!aboveSma50 && (ret20 < -5.0 || mfi14 < 50)) ||
    (!aboveSma200 && ret20 < -3.0);
  const inavVeto = meta.isOverseas && (ret5 >= 6.0 || distSma200Pct >= 20.0);

  return {
    sma10,
    sma20,
    sma50,
    sma200,
    mfi14,
    rsi14,
    macroVeto,
    inavVeto,
  };
}

export interface LiveTechnicalSnapshot {
  symbol: string;
  asOfDate: string;
  close: number;
  sma10: number | null;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  rsi2: number;
  rsi14: number;
  mfi14: number;
  ret3: number;
  ret5: number;
  ret20: number;
  ret21: number;
  ret63: number;
  turnover20dCr: number;
  aboveSma200: boolean;
  aboveSma50: boolean;
  belowSma20Dip: boolean;
  distSma200Pct: number;
  quantMacroVeto: boolean;
  quantMacroVetoReason: string | null;
}

/**
 * Computes real point-in-time NSE technical indicators as of `effectiveTradeDate` (latest bar <= date)
 * for every ETF in `barsBySymbol`. Shared by live ContextSix-ETF v1.4 ranking so Friday refreshes
 * enforce the exact validated 200-SMA, RSI-14 <= 70, MFI-14, RSI-2 <= 20, and 20d liquidity rules.
 */
export function computeTechnicalSnapshotsAsOf(
  effectiveTradeDate: string,
  barsBySymbol: Map<string, DailyBar[]>
): Map<string, LiveTechnicalSnapshot> {
  const snapshots = new Map<string, LiveTechnicalSnapshot>();

  for (const [symbol, bars] of barsBySymbol.entries()) {
    if (!bars || bars.length < 20) continue;

    // Find latest bar on or before effectiveTradeDate
    let idx = -1;
    for (let i = bars.length - 1; i >= 0; i--) {
      if (bars[i].date <= effectiveTradeDate) {
        idx = i;
        break;
      }
    }
    if (idx < 15) continue;

    const close = bars[idx].close;
    if (!(close > 0)) continue;

    const sliceStart = Math.max(0, idx - 210);
    const closes: number[] = [];
    for (let k = sliceStart; k <= idx; k++) {
      closes.push(bars[k].close);
    }

    const px3 = closes[Math.max(0, closes.length - 4)];
    const px5 = closes[Math.max(0, closes.length - 6)];
    const px20 = closes[Math.max(0, closes.length - 21)];
    const px21 = closes[Math.max(0, closes.length - 22)];
    const px63 = closes[Math.max(0, closes.length - 64)];

    const ret3 = px3 > 0 ? r2(((close - px3) / px3) * 100) : 0;
    const ret5 = px5 > 0 ? r2(((close - px5) / px5) * 100) : 0;
    const ret20 = px20 > 0 ? r2(((close - px20) / px20) * 100) : 0;
    const ret21 = px21 > 0 ? r2(((close - px21) / px21) * 100) : ret20;
    const ret63 = px63 > 0 ? r2(((close - px63) / px63) * 100) : ret21;

    const sma10 = computeSma(closes, 10);
    const sma20 = computeSma(closes, Math.min(20, closes.length));
    const sma50 = computeSma(closes, Math.min(50, closes.length));
    const sma200 = computeSma(closes, Math.min(200, closes.length));
    const rsi2 = computeWilderRsi(closes, 2);
    const rsi14 = computeWilderRsi(closes, 14);
    const mfi14 = computeMfi14(bars, idx);
    const turnover20dCr = r2(computeTurnover20dInr(bars, idx) / 1e7);

    const aboveSma200 = sma200 !== null ? close > sma200 : true;
    const aboveSma50 = sma50 !== null ? close > sma50 : true;
    const belowSma20Dip = sma20 !== null ? close <= sma20 * 0.985 : false;
    const distSma200Pct = sma200 && sma200 > 0 ? r2(((close - sma200) / sma200) * 100) : 0;

    const quantMacroVeto =
      (!aboveSma50 && (ret20 < -5.0 || mfi14 < 50)) ||
      (!aboveSma200 && ret20 < -3.0);

    const quantMacroVetoReason = quantMacroVeto
      ? !aboveSma50 && mfi14 < 50
        ? `Falling-knife veto: below 50-SMA + weak flow (MFI14 ${mfi14.toFixed(0)}, 20d ${ret20.toFixed(1)}%)`
        : `Structural breakdown: below ${!aboveSma200 ? '200-SMA' : '50-SMA'} (20d ${ret20.toFixed(1)}%)`
      : null;

    snapshots.set(symbol, {
      symbol,
      asOfDate: bars[idx].date,
      close: r2(close),
      sma10: sma10 !== null ? r2(sma10) : null,
      sma20: sma20 !== null ? r2(sma20) : null,
      sma50: sma50 !== null ? r2(sma50) : null,
      sma200: sma200 !== null ? r2(sma200) : null,
      rsi2,
      rsi14,
      mfi14,
      ret3,
      ret5,
      ret20,
      ret21,
      ret63,
      turnover20dCr,
      aboveSma200,
      aboveSma50,
      belowSma20Dip,
      distSma200Pct,
      quantMacroVeto,
      quantMacroVetoReason,
    });
  }

  return snapshots;
}

/**
 * ContextSix-ETF v1.2 Point-in-Time Quantitative Engine (Strict Zero Look-Ahead).
 * Implements the exact Section 2 & Section 3 specification:
 * - C2 MACRO_HEADWIND_VETO: close < SMA_50 AND (ROC_20 < -5% OR MFI_14 < 50), or deep sub-SMA200 breakdown
 * - C3 Liquidity Gate: 20d avg INR turnover >= minTurnoverCr * 1e7, plus Overseas RBI-cap premium guardrail
 * - C4 Trend & Flow: SMA_200, SMA_50, SMA_20, MFI_14, ROC_63, ROC_21, RSI_2
 * - Section 3 Composite Formula (0-100): 40*trend_flow + 30*timing + 30*relative_context
 */
function rankUniverseContextSixV12(
  symbols: string[],
  date: string,
  params: SimulationParams,
  metaBySymbol: Map<string, HistoricalEtfMeta>,
  barIndexBySymbol: Map<string, Map<string, number>>,
  barsBySymbol: Map<string, DailyBar[]>
): {
  ranked: RankedETF[];
  macroVetoCount: number;
  rsi14OverboughtCount: number;
  liquidityBlockedCount: number;
} {
  interface RawFeature {
    symbol: string;
    category: string;
    isOverseas: boolean;
    close: number;
    ret3: number;
    ret5: number;
    ret20: number;
    ret21: number;
    ret63: number;
    rsi2: number;
    rsi14: number;
    mfi14: number;
    atr20Pct: number;
    turnover20dInr: number;
    aboveSma200: boolean;
    aboveSma50: boolean;
    belowSma20Dip: boolean;
    distSma200Pct: number;
  }

  const minTurnoverInr = Math.max(0, params.minTurnoverCr) * 1e7;
  const features: RawFeature[] = [];
  let liquidityBlockedCount = 0;

  for (const symbol of symbols) {
    const idxMap = barIndexBySymbol.get(symbol);
    const bars = barsBySymbol.get(symbol);
    const meta = metaBySymbol.get(symbol);
    if (!idxMap || !bars || !meta) continue;
    if (params.excludeOverseas && meta.isOverseas) continue;

    const idx = idxMap.get(date);
    if (idx === undefined || idx < 25) continue;

    const close = bars[idx].close;
    if (!(close > 0)) continue;

    const turnover20dInr = computeTurnover20dInr(bars, idx);
    // Note: if Yahoo Finance volume is 0 for a bar window, allow only if minTurnoverCr === 0
    if (minTurnoverInr > 0 && turnover20dInr < minTurnoverInr) {
      liquidityBlockedCount++;
      continue;
    }

    const sliceStart = Math.max(0, idx - 210);
    const closes: number[] = [];
    for (let k = sliceStart; k <= idx; k++) {
      closes.push(bars[k].close);
    }

    const px3 = closes[Math.max(0, closes.length - 4)];
    const px5 = closes[Math.max(0, closes.length - 6)];
    const px20 = closes[Math.max(0, closes.length - 21)];
    const px21 = closes[Math.max(0, closes.length - 22)];
    const px63 = closes[Math.max(0, closes.length - 64)];

    const ret3 = px3 > 0 ? ((close - px3) / px3) * 100 : 0;
    const ret5 = px5 > 0 ? ((close - px5) / px5) * 100 : 0;
    const ret20 = px20 > 0 ? ((close - px20) / px20) * 100 : 0;
    const ret21 = px21 > 0 ? ((close - px21) / px21) * 100 : ret20;
    const ret63 = px63 > 0 ? ((close - px63) / px63) * 100 : ret21;

    const sma20 = computeSma(closes, Math.min(20, closes.length)) ?? close;
    const sma50 = computeSma(closes, Math.min(50, closes.length)) ?? sma20;
    const sma200 = computeSma(closes, Math.min(200, closes.length)) ?? sma50;
    const rsi2 = computeWilderRsi(closes, 2);
    const rsi14 = computeWilderRsi(closes, 14);
    const mfi14 = computeMfi14(bars, idx);
    const atr20Pct = computeAtr20Pct(bars, idx);

    features.push({
      symbol,
      category: meta.category,
      isOverseas: meta.isOverseas,
      close,
      ret3,
      ret5,
      ret20,
      ret21,
      ret63,
      rsi2,
      rsi14,
      mfi14,
      atr20Pct,
      turnover20dInr,
      aboveSma200: close > sma200,
      aboveSma50: close > sma50,
      belowSma20Dip: close <= sma20 * 0.985,
      distSma200Pct: sma200 > 0 ? ((close - sma200) / sma200) * 100 : 0,
    });
  }

  if (features.length === 0) {
    return { ranked: [], macroVetoCount: 0, rsi14OverboughtCount: 0, liquidityBlockedCount };
  }

  // Cross-sectional momentum percentiles (strictly point-in-time across eligible universe on day `date`)
  const byRet21 = [...features].sort((a, b) => a.ret21 - b.ret21);
  const byRet63 = [...features].sort((a, b) => a.ret63 - b.ret63);
  const pct21Map = new Map<string, number>();
  const pct63Map = new Map<string, number>();
  const denom = Math.max(1, features.length - 1);
  byRet21.forEach((f, i) => pct21Map.set(f.symbol, i / denom));
  byRet63.forEach((f, i) => pct63Map.set(f.symbol, i / denom));

  let macroVetoCount = 0;
  let rsi14OverboughtCount = 0;
  const maxRsi14 = params.maxRsi14 ?? 70;

  const scored: RankedETF[] = features.map((f) => {
    const p21 = pct21Map.get(f.symbol) ?? 0.5;
    const p63 = pct63Map.get(f.symbol) ?? 0.5;

    const strongFlow = f.mfi14 >= 55 && f.ret63 > 0;
    const shortTermDip = f.rsi2 <= 20 || (f.belowSma20Dip && f.aboveSma200);
    const rsi14Overbought = maxRsi14 > 0 && f.rsi14 > maxRsi14;
    if (rsi14Overbought) rsi14OverboughtCount++;
    const eventRiskFlag = f.atr20Pct > 2.5;

    // --- Rule 3: MACRO_HEADWIND_VETO (replaces blind RSI < 30 cutoff; blocks falling knives) ---
    // Triggered when price breaks below SMA_50 alongside weakening money flow or -5% 20d slide,
    // or structural breakdown below SMA_200 with negative momentum.
    const macroVeto =
      (!f.aboveSma50 && (f.ret20 < -5.0 || f.mfi14 < 50)) ||
      (!f.aboveSma200 && f.ret20 < -3.0);

    if (macroVeto) macroVetoCount++;

    // --- Condition C3: Overseas Extreme Premium / Spike Proxy ---
    const inavVeto = f.isOverseas && (f.ret5 >= 6.0 || f.distSma200Pct >= 20.0);

    // --- Rule 1: Uptrend & Money Flow (Price > 200-SMA, > 50-SMA, MFI_14 >= 55, ROC_63 > 0) ---
    let trendFlow = 0;
    if (f.aboveSma200) trendFlow += 0.35;
    if (f.aboveSma50) trendFlow += 0.2;
    if (f.mfi14 >= 55) trendFlow += 0.25;
    else if (f.mfi14 >= 45) trendFlow += 0.1;
    if (f.ret63 > 0) trendFlow += 0.2;
    else if (f.ret21 > 0) trendFlow += 0.05;

    // --- Rules 2 & 4: Overbought Peak Brake (RSI_14 > 70) + Red-Day Dip Inside Uptrend (RSI_2 <= 20) ---
    let timingScore = 0.45;
    if (f.ret3 > 8.0 || f.rsi2 > 90 || rsi14Overbought) {
      timingScore = 0.2; // Block chasing overheated RSI_14 > 70 / parabolic spikes
    } else if (f.aboveSma200 && shortTermDip) {
      timingScore = 0.85; // High-priority red-day pullback (RSI_2 <= 20) inside confirmed 200-SMA uptrend
    } else if (f.aboveSma200 && strongFlow && f.ret3 <= 8.0) {
      timingScore = 0.7; // Measured uptrend with healthy MFI_14 >= 55 flow and RSI_14 <= 70
    }

    // --- Section 3 Sub-Score 3: relative_context_score (0.00 - 1.00, point-in-time proxy for news/regime) ---
    const relStrength = 0.55 * p21 + 0.45 * p63;
    let contextScoreComponent = Math.max(0.0, Math.min(1.0, 0.2 + 0.8 * relStrength));
    if (eventRiskFlag) {
      contextScoreComponent = Math.max(0.0, contextScoreComponent - 0.2);
    }

    // Exact Section 3 Weighted Composite (scaled 0 - 100)
    const composite01 =
      0.4 * trendFlow + 0.3 * timingScore + 0.3 * contextScoreComponent;
    const contextScore = Math.max(0, Math.min(100, r2(composite01 * 100)));

    return {
      symbol: f.symbol,
      rank_order: 999,
      context_score: contextScore,
      macro_veto_flag: macroVeto,
      inav_veto_flag: inavVeto,
      veto_reason: macroVeto
        ? `C2 Macro/Trend Headwind (below SMA50, 20d ${f.ret20.toFixed(1)}%, MFI14 ${f.mfi14.toFixed(0)})`
        : inavVeto
        ? `C3 Overseas Premium Risk (+${f.ret5.toFixed(1)}% 5d)`
        : null,
      macro_summary: `${f.aboveSma200 ? 'Above' : 'Below'} 200-SMA · ${f.aboveSma50 ? 'Above' : 'Below'} 50-SMA`,
      micro_sector_driver: `ROC21 ${f.ret21 >= 0 ? '+' : ''}${f.ret21.toFixed(1)}% · ROC63 ${f.ret63 >= 0 ? '+' : ''}${f.ret63.toFixed(1)}%`,
      etf_flow_note: `MFI14 ${f.mfi14.toFixed(0)} · RSI14 ${f.rsi14.toFixed(0)} · RSI2 ${f.rsi2.toFixed(0)} · ₹${(f.turnover20dInr / 1e7).toFixed(1)}Cr/d`,
      ai_verified: true,
    };
  });

  scored.sort((a, b) => {
    if (b.context_score !== a.context_score) return b.context_score - a.context_score;
    const av = a.macro_veto_flag || a.inav_veto_flag ? 1 : 0;
    const bv = b.macro_veto_flag || b.inav_veto_flag ? 1 : 0;
    if (av !== bv) return av - bv;
    return a.symbol.localeCompare(b.symbol);
  });

  return {
    ranked: scored.map((item, idx) => ({ ...item, rank_order: idx + 1 })),
    macroVetoCount,
    rsi14OverboughtCount,
    liquidityBlockedCount,
  };
}

export function runHistoricalSimulation(
  params: SimulationParams,
  series: HistoricalSeriesMap,
  metaInfo: {
    provider: string;
    requestedEtfsCount: number;
    unavailableSymbols: string[];
    cached: boolean;
    computeStartMs: number;
  }
): SimulationReport {
  const { metaBySymbol, barsBySymbol } = series;

  const barIndexBySymbol = new Map<string, Map<string, number>>();
  let historyFrom = '9999-12-31';
  let historyTo = '0000-01-01';

  for (const [symbol, bars] of barsBySymbol.entries()) {
    const idxMap = new Map<string, number>();
    for (let i = 0; i < bars.length; i++) {
      idxMap.set(bars[i].date, i);
      if (bars[i].date < historyFrom) historyFrom = bars[i].date;
      if (bars[i].date > historyTo) historyTo = bars[i].date;
    }
    barIndexBySymbol.set(symbol, idxMap);
  }

  const niftyBars = barsBySymbol.get('NIFTYBEES') ?? [];
  const allDatesSet = new Set<string>();
  if (niftyBars.length > 0) {
    for (const b of niftyBars) allDatesSet.add(b.date);
  } else {
    for (const bars of barsBySymbol.values()) {
      for (const b of bars) allDatesSet.add(b.date);
    }
  }

  const simDates = Array.from(allDatesSet)
    .filter((d) => d >= params.startDate && d <= params.endDate)
    .sort();

  if (simDates.length === 0) {
    throw new Error(
      `No NSE trading days found between ${params.startDate} and ${params.endDate}.`
    );
  }

  const symbols = Array.from(barsBySymbol.keys()).filter((s) => metaBySymbol.has(s));
  const themeBySymbol: Record<string, string> = {};
  for (const sym of symbols) {
    const meta = metaBySymbol.get(sym);
    themeBySymbol[sym] = getEtfThemeCluster(sym, meta?.underlyingIndex, meta?.category);
  }
  const initialCapital = r2(params.entryCount * params.trancheSize);
  const stretchMode = params.profitStretchMode ?? 'ELITE_SMA10_UNCAPPED';
  const maxEtfsPerTheme =
    typeof params.maxEtfsPerTheme === 'number' && Number.isFinite(params.maxEtfsPerTheme)
      ? Math.max(0, Math.round(params.maxEtfsPerTheme))
      : 1;

  const STT_RATE = params.includeFriction ? 0.001 : 0;
  const OTHER_FEE_RATE = params.includeFriction ? 0.0005 : 0;
  const STCG_RATE = params.includeStcgTax ? 0.2 : 0;
  const DAILY_LIQUID_RATE = params.includeLiquidYield ? 0.065 / 252 : 0;

  let cashBalance = initialCapital;
  let parkedReserveBalance = 0;
  let liquidYieldEarned = 0;
  let realizedGrossPnl = 0;
  let totalFrictionPaid = 0;
  let totalStcgTaxPaid = 0;
  let realizedNetPnl = 0;
  let totalCapitalTurnedOver = 0;
  let totalEntriesExecuted = 0;
  let daysParkedCount = 0;
  let parkedMultiDipEntries = 0;
  let macroVetoBlockedCount = 0;
  let rsi14OverboughtBlockedCount = 0;
  let liquidityBlockedCount = 0;
  let themeCapBlockedCount = 0;
  let nextTradeNo = 1;

  const openLots: InternalOpenLot[] = [];
  const closedTrades: SimulatedTrade[] = [];
  const equityCurve: EquityCurvePoint[] = [];

  const lastKnownPx = new Map<string, number>();

  // NIFTYBEES Benchmarks
  const niftyIdxMap = barIndexBySymbol.get('NIFTYBEES');
  const getNiftyPx = (date: string): number => {
    const idx = niftyIdxMap?.get(date);
    if (idx !== undefined && niftyBars[idx]?.close > 0) return niftyBars[idx].close;
    return lastKnownPx.get('NIFTYBEES') ?? 0;
  };
  const firstNiftyPx = getNiftyPx(simDates[0]);
  const niftyLumpUnits = firstNiftyPx > 0 ? initialCapital / firstNiftyPx : 0;
  let niftyDcaUnits = 0;
  let niftyDcaCash = initialCapital;
  let niftyDcaEntries = 0;

  let peakPortfolioVal = initialCapital;
  let maxPortfolioDrawdownPct = 0;
  let peakDeployedCapital = 0;
  let sumUtilizationPct = 0;

  for (let dayIdx = 0; dayIdx < simDates.length; dayIdx++) {
    const date = simDates[dayIdx];

    // 1. Update daily prices map
    const todayPrices: Record<string, number> = {};
    for (const symbol of symbols) {
      const idx = barIndexBySymbol.get(symbol)?.get(date);
      const bars = barsBySymbol.get(symbol);
      if (idx !== undefined && bars && bars[idx].close > 0) {
        lastKnownPx.set(symbol, bars[idx].close);
        todayPrices[symbol] = bars[idx].close;
      } else {
        const prev = lastKnownPx.get(symbol);
        if (prev && prev > 0) todayPrices[symbol] = prev;
      }
    }

    // Update NIFTYBEES 25-entry DCA benchmark
    const niftyPx = getNiftyPx(date);
    if (niftyPx > 0 && niftyDcaEntries < params.entryCount && niftyDcaCash >= params.trancheSize) {
      niftyDcaUnits += params.trancheSize / niftyPx;
      niftyDcaCash = r2(niftyDcaCash - params.trancheSize);
      niftyDcaEntries++;
    }

    // 2. Accrue daily LIQUIDBEES yield on uninvested cash
    if (DAILY_LIQUID_RATE > 0 && cashBalance > 0 && dayIdx > 0) {
      const dailyYield = cashBalance * DAILY_LIQUID_RATE;
      cashBalance = r2(cashBalance + dailyYield);
      liquidYieldEarned = r2(liquidYieldEarned + dailyYield);
    }

    // Lazy per-day point-in-time ContextSix ranking cache (shared between stretch exits and entries)
    let dailyRankingCache: ReturnType<typeof rankUniverseContextSixV12> | null = null;
    let dailyScoreBySymbol: Map<string, number> | null = null;
    const getDailyRanking = () => {
      if (!dailyRankingCache) {
        dailyRankingCache = rankUniverseContextSixV12(
          symbols,
          date,
          params,
          metaBySymbol,
          barIndexBySymbol,
          barsBySymbol
        );
        dailyScoreBySymbol = new Map<string, number>();
        for (const r of dailyRankingCache.ranked) {
          dailyScoreBySymbol.set(r.symbol, r.context_score);
        }
      }
      return { ranking: dailyRankingCache, scoreBySymbol: dailyScoreBySymbol! };
    };

    // 3. Check independent specific-lot +target% / Context-Aware Elite Profit-Stretch Exits
    const remainingOpen: InternalOpenLot[] = [];
    const capPct =
      stretchMode === 'ELITE_SMA10_CAP10'
        ? 10
        : stretchMode === 'ELITE_SMA10_CAP12'
        ? 12
        : 0;

    for (const lot of openLots) {
      const bars = barsBySymbol.get(lot.symbol);
      const idx = barIndexBySymbol.get(lot.symbol)?.get(date);
      const bar = idx !== undefined && bars ? bars[idx] : null;
      const closePx = bar?.close ?? todayPrices[lot.symbol] ?? lot.entryPx;
      const highPx = bar?.high && bar.high > 0 ? Math.max(bar.high, closePx) : closePx;
      const lowPx = bar?.low && bar.low > 0 ? Math.min(bar.low, closePx) : closePx;
      if (lowPx < lot.lowestSeenPx) lot.lowestSeenPx = lowPx;
      if (dayIdx > lot.entryDayIdx && closePx > lot.peakClosePx) {
        lot.peakClosePx = closePx;
      }

      let shouldExit = false;
      let fillPx = closePx;
      let exitReason: SimulationExitReason = 'TARGET_6PCT';

      if (dayIdx > lot.entryDayIdx) {
        if (stretchMode === 'FIXED_TARGET') {
          const hitTarget = params.useIntradayLimitFill
            ? highPx >= lot.targetPx
            : closePx >= lot.targetPx;
          if (hitTarget) {
            shouldExit = true;
            fillPx = params.useIntradayLimitFill ? lot.targetPx : closePx;
            exitReason = 'TARGET_6PCT';
          }
        } else {
          // Context-Aware Elite Profit-Stretch
          const needsEvaluation =
            lot.stretched ||
            closePx >= lot.targetPx ||
            (params.useIntradayLimitFill && highPx >= lot.targetPx);

          if (needsEvaluation) {
            const ind = computeLotExitIndicators(
              lot.symbol,
              date,
              metaBySymbol,
              barIndexBySymbol,
              barsBySymbol
            );
            const { scoreBySymbol } = getDailyRanking();
            const rankScore = scoreBySymbol.get(lot.symbol) ?? 0;

            const isEliteTrend = Boolean(
              ind &&
                !ind.macroVeto &&
                !ind.inavVeto &&
                ind.sma10 !== null &&
                ind.sma20 !== null &&
                ind.sma50 !== null &&
                ind.sma200 !== null &&
                closePx > ind.sma10 &&
                ind.sma10 > ind.sma20 &&
                ind.sma20 > ind.sma50 &&
                closePx > ind.sma200 &&
                ind.mfi14 >= 60 &&
                ind.rsi14 <= 76 &&
                rankScore >= 68
            );

            const isContextBroken = Boolean(
              !ind || ind.macroVeto || ind.inavVeto || ind.mfi14 < 45 || ind.rsi14 >= 86
            );

            if (!lot.stretched) {
              if (closePx >= lot.targetPx) {
                if (isEliteTrend) {
                  // Arm Profit-Stretch! Hold past +6% with dynamic floor & SMA-10 trail
                  lot.stretched = true;
                  lot.peakClosePx = Math.max(lot.peakClosePx, closePx);
                } else {
                  shouldExit = true;
                  fillPx = closePx;
                  exitReason = 'TARGET_6PCT';
                }
              } else if (params.useIntradayLimitFill && highPx >= lot.targetPx) {
                if (!isEliteTrend) {
                  // Non-elite ETF touched +6% intraday -> take limit fill
                  shouldExit = true;
                  fillPx = lot.targetPx;
                  exitReason = 'TARGET_6PCT';
                }
                // If elite trend is active, wait for EOD confirmation instead of capping intraday
              }
            } else {
              // Already stretched above +6%
              if (capPct > 0) {
                const capPx = roundToNseTick(lot.entryPx * (1 + capPct / 100));
                const hitCap = params.useIntradayLimitFill
                  ? highPx >= capPx
                  : closePx >= capPx;
                if (hitCap) {
                  shouldExit = true;
                  fillPx = params.useIntradayLimitFill ? capPx : closePx;
                  exitReason = 'STRETCH_CAP';
                }
              }

              if (!shouldExit) {
                const peakGainPct = ((lot.peakClosePx - lot.entryPx) / lot.entryPx) * 100;
                const closeGainPct = ((closePx - lot.entryPx) / lot.entryPx) * 100;
                const dynFloorPct = peakGainPct >= 7.5 ? 6.0 : 5.5;

                if (closeGainPct <= dynFloorPct) {
                  shouldExit = true;
                  fillPx = closePx;
                  exitReason = 'STRETCH_FLOOR';
                } else if (ind?.sma10 !== null && ind?.sma10 !== undefined && closePx < ind.sma10) {
                  shouldExit = true;
                  fillPx = closePx;
                  exitReason = 'STRETCH_SMA10';
                } else if (isContextBroken) {
                  shouldExit = true;
                  fillPx = closePx;
                  exitReason = 'STRETCH_CONTEXT_BREAK';
                }
              }
            }
          }
        }
      }

      if (shouldExit) {
        const exitVal = r2(lot.units * fillPx);
        const grossPnl = r2(exitVal - lot.investedAmt);
        const turnover = r2(lot.investedAmt + exitVal);
        const frictionCost = r2(turnover * (STT_RATE + OTHER_FEE_RATE));
        const preTaxGain = r2(grossPnl - frictionCost);
        const stcgTax = preTaxGain > 0 ? r2(preTaxGain * STCG_RATE) : 0;
        const netPnl = r2(preTaxGain - stcgTax);

        const calendarDays = Math.max(1, diffCalendarDays(lot.entryDate, date));
        const tradingDays = Math.max(1, dayIdx - lot.entryDayIdx);
        const grossReturnPct = r2((grossPnl / lot.investedAmt) * 100);
        const netReturnPct = r2((netPnl / lot.investedAmt) * 100);
        const maxDrawdownPct = r2(((lot.lowestSeenPx - lot.entryPx) / lot.entryPx) * 100);
        const peakGainPct = r2(
          Math.max(
            grossReturnPct,
            ((Math.max(lot.peakClosePx, fillPx) - lot.entryPx) / lot.entryPx) * 100
          )
        );
        const annualizedPacePct = r2((netReturnPct * 365) / calendarDays);

        cashBalance = r2(cashBalance + lot.investedAmt + netPnl);
        realizedGrossPnl = r2(realizedGrossPnl + grossPnl);
        totalFrictionPaid = r2(totalFrictionPaid + frictionCost);
        totalStcgTaxPaid = r2(totalStcgTaxPaid + stcgTax);
        realizedNetPnl = r2(realizedNetPnl + netPnl);

        closedTrades.push({
          tradeNo: lot.tradeNo,
          symbol: lot.symbol,
          name: lot.name,
          category: lot.category,
          themeCluster: lot.themeCluster,
          trancheNumber: lot.trancheNumber,
          rule: lot.rule,
          entryScore: lot.entryScore,
          entryDate: lot.entryDate,
          entryPx: lot.entryPx,
          units: lot.units,
          investedAmt: lot.investedAmt,
          targetPx: lot.targetPx,
          status: 'CLOSED_TARGET',
          exitReason,
          wasStretched: lot.stretched,
          peakGainPct,
          exitDate: date,
          exitPx: r2(fillPx),
          exitVal,
          calendarDays,
          tradingDays,
          grossPnl,
          grossReturnPct,
          frictionCost,
          stcgTax,
          netPnl,
          netReturnPct,
          maxDrawdownPct,
          annualizedPacePct,
        });
      } else {
        remainingOpen.push(lot);
      }
    }
    openLots.length = 0;
    openLots.push(...remainingOpen);

    // 4. Daily Entry Decision via ContextSix v1.2 + DD3X-PARKING + Theme Cluster Cap + Smart Cash Parking
    const remainingAllowedEntries =
      params.mode === 'FIXED_ENTRIES'
        ? Math.max(0, params.entryCount - totalEntriesExecuted)
        : 999999;

    const canEnterToday =
      remainingAllowedEntries > 0 &&
      (params.mode === 'FIXED_ENTRIES'
        ? cashBalance >= params.trancheSize * 0.5
        : cashBalance >= params.trancheSize);

    if (canEnterToday) {
      const budgetForToday =
        params.mode === 'FIXED_ENTRIES'
          ? Math.min(params.trancheSize, cashBalance)
          : params.trancheSize;

      const {
        ranking: {
          ranked: rankedToday,
          macroVetoCount,
          rsi14OverboughtCount,
          liquidityBlockedCount: liqBlocked,
        },
      } = getDailyRanking();

      macroVetoBlockedCount += macroVetoCount;
      rsi14OverboughtBlockedCount += rsi14OverboughtCount;
      liquidityBlockedCount += liqBlocked;

      // Usable parked reserve cannot exceed cash left after today's primary tranche
      const usableParkedReserve = params.allowParkedMultiDip
        ? Math.max(0, Math.min(parkedReserveBalance, r2(cashBalance - budgetForToday)))
        : 0;

      const decision = evaluateDD3XSignal({
        d_base: budgetForToday,
        cap_multiplier: params.capMultiplier,
        dip_trigger_pct: params.dipTriggerPct,
        target_profit_pct: params.targetProfitPct,
        liquid_symbol: 'LIQUIDBEES',
        min_entry_score: params.minEntryScore,
        min_dip_score: params.minDipScore,
        parked_reserve_inr: usableParkedReserve,
        avoid_peak_revisit: params.allowParkedMultiDip,
        max_etfs_per_theme: maxEtfsPerTheme,
        theme_by_symbol: themeBySymbol,
        ranked_etfs: rankedToday,
        prices: todayPrices,
        open_lots: openLots.map((l) => ({
          position_id: String(l.tradeNo),
          symbol: l.symbol,
          entry_px: l.entryPx,
          cost: l.investedAmt,
          entry_date: l.entryDate,
          createdAtMs: l.createdAtMs,
        })),
      });

      if (decision.theme_cap_blocked && decision.theme_cap_blocked.length > 0) {
        themeCapBlockedCount += decision.theme_cap_blocked.length;
      }

      if (decision.action === 'PARK_LIQUID') {
        // Smart Cash Parking: no ETF passed quality gates today -> accumulate dry powder
        daysParkedCount++;
        const maxParkable = Math.max(0, r2(cashBalance - parkedReserveBalance));
        if (maxParkable > 0) {
          parkedReserveBalance = r2(
            parkedReserveBalance + Math.min(budgetForToday, maxParkable)
          );
        }
      } else if (
        decision.action === 'BUY_ETF' &&
        decision.entry_px &&
        decision.units &&
        decision.units >= 1 &&
        decision.invested_amt > 0 &&
        decision.invested_amt <= cashBalance &&
        (decision.rule === 'P1_DIP_3PCT' ||
          decision.rule === 'P2_TOP5_NEW' ||
          decision.rule === 'P3_TOP5_REVISIT')
      ) {
        const meta = metaBySymbol.get(decision.symbol);
        const rankedEntry = rankedToday.find((r) => r.symbol === decision.symbol);
        const existingSameSymbol = openLots.filter((l) => l.symbol === decision.symbol).length;

        cashBalance = r2(cashBalance - decision.invested_amt);
        if (parkedReserveBalance > cashBalance) parkedReserveBalance = cashBalance;
        totalCapitalTurnedOver = r2(totalCapitalTurnedOver + decision.invested_amt);
        totalEntriesExecuted++;

        openLots.push({
          tradeNo: nextTradeNo++,
          symbol: decision.symbol,
          name: meta?.name ?? decision.symbol,
          category: meta?.category ?? 'Broad',
          themeCluster:
            themeBySymbol[decision.symbol] ??
            getEtfThemeCluster(decision.symbol, meta?.underlyingIndex, meta?.category),
          trancheNumber: existingSameSymbol + 1,
          rule: decision.rule,
          entryScore: rankedEntry?.context_score ?? 0,
          entryDate: date,
          entryDayIdx: dayIdx,
          entryPx: r2(decision.entry_px),
          units: decision.units,
          investedAmt: decision.invested_amt,
          targetPx: roundToNseTick(decision.entry_px * (1 + params.targetProfitPct / 100)),
          lowestSeenPx: r2(decision.entry_px),
          peakClosePx: r2(decision.entry_px),
          stretched: false,
          createdAtMs: dayIdx * 1000 + nextTradeNo,
        });

        // Deploy Parked Reserve into additional simultaneous qualified dips!
        if (
          params.allowParkedMultiDip &&
          Array.isArray(decision.extra_dip_orders) &&
          decision.extra_dip_orders.length > 0
        ) {
          for (const extra of decision.extra_dip_orders) {
            if (
              params.mode === 'FIXED_ENTRIES' &&
              totalEntriesExecuted >= params.entryCount
            ) {
              break;
            }
            if (
              extra.invested_amt > 0 &&
              extra.invested_amt <= cashBalance &&
              extra.invested_amt <= parkedReserveBalance
            ) {
              const exMeta = metaBySymbol.get(extra.symbol);
              const exSameCount = openLots.filter((l) => l.symbol === extra.symbol).length;

              cashBalance = r2(cashBalance - extra.invested_amt);
              parkedReserveBalance = r2(Math.max(0, parkedReserveBalance - extra.invested_amt));
              totalCapitalTurnedOver = r2(totalCapitalTurnedOver + extra.invested_amt);
              totalEntriesExecuted++;
              parkedMultiDipEntries++;

              openLots.push({
                tradeNo: nextTradeNo++,
                symbol: extra.symbol,
                name: exMeta?.name ?? extra.symbol,
                category: exMeta?.category ?? 'Broad',
                themeCluster:
                  themeBySymbol[extra.symbol] ??
                  getEtfThemeCluster(extra.symbol, exMeta?.underlyingIndex, exMeta?.category),
                trancheNumber: exSameCount + 1,
                rule: 'P1_PARKED_MULTI_DIP',
                entryScore: extra.context_score,
                entryDate: date,
                entryDayIdx: dayIdx,
                entryPx: r2(extra.entry_px),
                units: extra.units,
                investedAmt: extra.invested_amt,
                targetPx: roundToNseTick(extra.entry_px * (1 + params.targetProfitPct / 100)),
                lowestSeenPx: r2(extra.entry_px),
                peakClosePx: r2(extra.entry_px),
                stretched: false,
                createdAtMs: dayIdx * 1000 + nextTradeNo,
              });
            }
          }
        }
      }
    }

    // 5. Daily Portfolio MTM Snapshot
    let openCostVal = 0;
    let openMarketVal = 0;
    for (const lot of openLots) {
      const px = todayPrices[lot.symbol] ?? lot.entryPx;
      openCostVal += lot.investedAmt;
      openMarketVal += lot.units * px;
    }
    openCostVal = r2(openCostVal);
    openMarketVal = r2(openMarketVal);

    const portfolioValue = r2(cashBalance + openMarketVal);
    if (portfolioValue > peakPortfolioVal) peakPortfolioVal = portfolioValue;
    const ddPct =
      peakPortfolioVal > 0 ? ((portfolioValue - peakPortfolioVal) / peakPortfolioVal) * 100 : 0;
    if (ddPct < maxPortfolioDrawdownPct) maxPortfolioDrawdownPct = ddPct;

    if (openCostVal > peakDeployedCapital) peakDeployedCapital = openCostVal;
    const utilPct = portfolioValue > 0 ? (openMarketVal / portfolioValue) * 100 : 0;
    sumUtilizationPct += utilPct;

    const niftyLumpVal =
      firstNiftyPx > 0 && niftyPx > 0 ? r2(niftyLumpUnits * niftyPx) : initialCapital;
    const niftyDcaVal = niftyPx > 0 ? r2(niftyDcaCash + niftyDcaUnits * niftyPx) : initialCapital;

    equityCurve.push({
      date,
      portfolioValue,
      investedCapital: openCostVal,
      cashBalance,
      parkedReserveBalance,
      realizedCumulativePnl: realizedNetPnl,
      openLotsCount: openLots.length,
      niftyBenchmarkValue: niftyLumpVal,
      niftyDcaBenchmarkValue: niftyDcaVal,
    });
  }

  // Final MTM rows for remaining Open Lots
  const finalDate = simDates[simDates.length - 1];
  const finalDayIdx = simDates.length - 1;
  let endingOpenCostVal = 0;
  let endingOpenMarketVal = 0;

  const openTradeRows: SimulatedTrade[] = openLots.map((lot) => {
    const px = lastKnownPx.get(lot.symbol) ?? lot.entryPx;
    const exitVal = r2(lot.units * px);
    const grossPnl = r2(exitVal - lot.investedAmt);
    const calendarDays = Math.max(0, diffCalendarDays(lot.entryDate, finalDate));
    const tradingDays = Math.max(0, finalDayIdx - lot.entryDayIdx);
    const grossReturnPct = r2((grossPnl / lot.investedAmt) * 100);
    const maxDrawdownPct = r2(((lot.lowestSeenPx - lot.entryPx) / lot.entryPx) * 100);
    const annualizedPacePct = calendarDays > 0 ? r2((grossReturnPct * 365) / calendarDays) : 0;

    endingOpenCostVal = r2(endingOpenCostVal + lot.investedAmt);
    endingOpenMarketVal = r2(endingOpenMarketVal + exitVal);

    const peakGainPct = r2(
      Math.max(grossReturnPct, ((Math.max(lot.peakClosePx, px) - lot.entryPx) / lot.entryPx) * 100)
    );

    return {
      tradeNo: lot.tradeNo,
      symbol: lot.symbol,
      name: lot.name,
      category: lot.category,
      themeCluster: lot.themeCluster,
      trancheNumber: lot.trancheNumber,
      rule: lot.rule,
      entryScore: lot.entryScore,
      entryDate: lot.entryDate,
      entryPx: lot.entryPx,
      units: lot.units,
      investedAmt: lot.investedAmt,
      targetPx: lot.targetPx,
      status: 'OPEN_MTM',
      exitReason: 'OPEN_MTM',
      wasStretched: lot.stretched,
      peakGainPct,
      exitDate: null,
      exitPx: r2(px),
      exitVal,
      calendarDays,
      tradingDays,
      grossPnl,
      grossReturnPct,
      frictionCost: 0,
      stcgTax: 0,
      netPnl: grossPnl,
      netReturnPct: grossReturnPct,
      maxDrawdownPct,
      annualizedPacePct,
    };
  });

  const allTrades = [...closedTrades, ...openTradeRows].sort((a, b) => a.tradeNo - b.tradeNo);

  const stretchedClosedTrades = closedTrades.filter((t) => t.wasStretched);
  const stretchedAllTrades = allTrades.filter((t) => t.wasStretched);
  const stretchedTradesCount = stretchedAllTrades.length;
  const avgStretchedReturnPct =
    stretchedClosedTrades.length > 0
      ? r2(
          stretchedClosedTrades.reduce((s, t) => s + t.grossReturnPct, 0) /
            stretchedClosedTrades.length
        )
      : stretchedAllTrades.length > 0
      ? r2(
          stretchedAllTrades.reduce((s, t) => s + t.grossReturnPct, 0) /
            stretchedAllTrades.length
        )
      : 0;
  const maxSingleTradeReturnPct =
    closedTrades.length > 0
      ? r2(Math.max(...closedTrades.map((t) => t.grossReturnPct)))
      : 0;

  const endingPortfolioValue = r2(cashBalance + endingOpenMarketVal);
  const unrealizedMtmPnl = r2(endingOpenMarketVal - endingOpenCostVal);
  const totalNetPnl = r2(endingPortfolioValue - initialCapital);
  const totalReturnPct = initialCapital > 0 ? r2((totalNetPnl / initialCapital) * 100) : 0;

  const actualFirstTradeDate = allTrades[0]?.entryDate ?? simDates[0];
  const calendarDaysSpan = Math.max(1, diffCalendarDays(simDates[0], finalDate));
  const yearsSpan = calendarDaysSpan / 365.25;
  const cagrPct =
    initialCapital > 0 && endingPortfolioValue > 0 && yearsSpan > 0.05
      ? r2((Math.pow(endingPortfolioValue / initialCapital, 1 / yearsSpan) - 1) * 100)
      : totalReturnPct;

  const closedCalDays = closedTrades.map((t) => t.calendarDays).sort((a, b) => a - b);
  const avgCalendarDaysToExit =
    closedTrades.length > 0
      ? r2(closedTrades.reduce((s, t) => s + t.calendarDays, 0) / closedTrades.length)
      : 0;
  const avgTradingDaysToExit =
    closedTrades.length > 0
      ? r2(closedTrades.reduce((s, t) => s + t.tradingDays, 0) / closedTrades.length)
      : 0;
  const medianCalendarDaysToExit =
    closedCalDays.length === 0
      ? 0
      : closedCalDays.length % 2 === 1
      ? closedCalDays[Math.floor(closedCalDays.length / 2)]
      : r2(
          (closedCalDays[closedCalDays.length / 2 - 1] + closedCalDays[closedCalDays.length / 2]) /
            2
        );
  const fastestExitDays = closedCalDays.length > 0 ? closedCalDays[0] : null;
  const slowestExitDays = closedCalDays.length > 0 ? closedCalDays[closedCalDays.length - 1] : null;
  const winRateClosedPct =
    closedTrades.length > 0
      ? r2((closedTrades.filter((t) => t.netPnl > 0).length / closedTrades.length) * 100)
      : 0;

  const lastCurve = equityCurve[equityCurve.length - 1];
  const niftyLumpSumEndValue = lastCurve?.niftyBenchmarkValue ?? initialCapital;
  const niftyLumpSumReturnPct =
    initialCapital > 0 ? r2(((niftyLumpSumEndValue - initialCapital) / initialCapital) * 100) : 0;
  const niftyDcaEndValue = lastCurve?.niftyDcaBenchmarkValue ?? initialCapital;
  const niftyDcaReturnPct =
    initialCapital > 0 ? r2(((niftyDcaEndValue - initialCapital) / initialCapital) * 100) : 0;

  const ruleKeys: SimulationTradeRule[] = [
    'P1_DIP_3PCT',
    'P1_PARKED_MULTI_DIP',
    'P2_TOP5_NEW',
    'P3_TOP5_REVISIT',
  ];
  const ruleBreakdown: RuleBreakdownStat[] = ruleKeys.map((rule) => {
    const group = allTrades.filter((t) => t.rule === rule);
    const closed = group.filter((t) => t.status === 'CLOSED_TARGET');
    return {
      rule,
      totalTrades: group.length,
      closedTrades: closed.length,
      openTrades: group.length - closed.length,
      avgCalendarDays:
        closed.length > 0
          ? r2(closed.reduce((s, t) => s + t.calendarDays, 0) / closed.length)
          : 0,
      avgTradingDays:
        closed.length > 0
          ? r2(closed.reduce((s, t) => s + t.tradingDays, 0) / closed.length)
          : 0,
      totalNetPnl: r2(group.reduce((s, t) => s + t.netPnl, 0)),
      avgNetReturnPct:
        group.length > 0
          ? r2(group.reduce((s, t) => s + t.netReturnPct, 0) / group.length)
          : 0,
    };
  });

  const etfGroupMap = new Map<string, SimulatedTrade[]>();
  for (const t of allTrades) {
    const arr = etfGroupMap.get(t.symbol) ?? [];
    arr.push(t);
    etfGroupMap.set(t.symbol, arr);
  }
  const etfBreakdown: EtfBreakdownStat[] = Array.from(etfGroupMap.entries())
    .map(([symbol, list]) => {
      const closed = list.filter((t) => t.status === 'CLOSED_TARGET');
      return {
        symbol,
        category: list[0]?.category ?? 'Broad',
        totalTrades: list.length,
        closedTrades: closed.length,
        openTrades: list.length - closed.length,
        avgCalendarDays:
          closed.length > 0
            ? r2(closed.reduce((s, t) => s + t.calendarDays, 0) / closed.length)
            : 0,
        totalInvestedTurnover: r2(list.reduce((s, t) => s + t.investedAmt, 0)),
        totalNetPnl: r2(list.reduce((s, t) => s + t.netPnl, 0)),
        avgNetReturnPct:
          list.length > 0
            ? r2(list.reduce((s, t) => s + t.netReturnPct, 0) / list.length)
            : 0,
      };
    })
    .sort((a, b) => b.totalNetPnl - a.totalNetPnl);

  const bucketDefs: Array<{ label: string; minDays: number; maxDays: number | null }> = [
    { label: '1–7 days', minDays: 1, maxDays: 7 },
    { label: '8–15 days', minDays: 8, maxDays: 15 },
    { label: '16–30 days', minDays: 16, maxDays: 30 },
    { label: '31–60 days', minDays: 31, maxDays: 60 },
    { label: '61–120 days', minDays: 61, maxDays: 120 },
    { label: '121+ days', minDays: 121, maxDays: null },
  ];
  const holdingBuckets: HoldingBucketStat[] = bucketDefs.map((b) => {
    const count = closedTrades.filter(
      (t) => t.calendarDays >= b.minDays && (b.maxDays === null || t.calendarDays <= b.maxDays)
    ).length;
    return {
      ...b,
      count,
      sharePct: closedTrades.length > 0 ? r2((count / closedTrades.length) * 100) : 0,
    };
  });

  return {
    params,
    dataSource: {
      provider: metaInfo.provider,
      loadedEtfsCount: symbols.length,
      requestedEtfsCount: metaInfo.requestedEtfsCount,
      unavailableSymbols: metaInfo.unavailableSymbols,
      historyFrom,
      historyTo,
      cached: metaInfo.cached,
      computeMs: Math.max(1, Date.now() - metaInfo.computeStartMs),
    },
    summary: {
      startDate: params.startDate,
      actualFirstTradeDate,
      actualEndDate: finalDate,
      tradingDaysSimulated: simDates.length,
      calendarDaysSpan,
      initialCapital,
      endingPortfolioValue,
      endingCashBalance: cashBalance,
      endingParkedReserve: parkedReserveBalance,
      endingOpenMarketVal,
      endingOpenCostVal,
      realizedGrossPnl,
      totalFrictionPaid,
      totalStcgTaxPaid,
      realizedNetPnl,
      unrealizedMtmPnl,
      liquidYieldEarned,
      totalNetPnl,
      totalReturnPct,
      cagrPct,
      maxPortfolioDrawdownPct: r2(maxPortfolioDrawdownPct),
      peakDeployedCapital,
      avgCapitalUtilizationPct: r2(sumUtilizationPct / simDates.length),
      totalEntriesExecuted,
      closedTradesCount: closedTrades.length,
      openTradesCount: openTradeRows.length,
      winRateClosedPct,
      avgCalendarDaysToExit,
      medianCalendarDaysToExit,
      avgTradingDaysToExit,
      fastestExitDays,
      slowestExitDays,
      totalCapitalTurnedOver,
      capitalVelocityTurns: initialCapital > 0 ? r2(totalCapitalTurnedOver / initialCapital) : 0,
      daysParkedCount,
      parkedMultiDipEntries,
      macroVetoBlockedCount,
      rsi14OverboughtBlockedCount,
      liquidityBlockedCount,
      themeCapBlockedCount,
      stretchedTradesCount,
      avgStretchedReturnPct,
      maxSingleTradeReturnPct,
      niftyLumpSumEndValue,
      niftyLumpSumReturnPct,
      niftyDcaEndValue,
      niftyDcaReturnPct,
      alphaVsNiftyLumpSumPct: r2(totalReturnPct - niftyLumpSumReturnPct),
      alphaVsNiftyDcaPct: r2(totalReturnPct - niftyDcaReturnPct),
    },
    trades: allTrades,
    equityCurve,
    ruleBreakdown,
    etfBreakdown,
    holdingBuckets,
  };
}
