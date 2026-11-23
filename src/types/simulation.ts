import type { ProfitStretchMode } from './capitalgrid.ts';

export type SimulationMode = 'RECYCLE_POOL' | 'FIXED_ENTRIES';

export type SimulationTradeRule =
  | 'P1_DIP_3PCT'
  | 'P1_PARKED_MULTI_DIP'
  | 'P2_TOP5_NEW'
  | 'P3_TOP5_REVISIT';

export type SimulationExitReason =
  | 'TARGET_6PCT'
  | 'STRETCH_SMA10'
  | 'STRETCH_FLOOR'
  | 'STRETCH_CAP'
  | 'STRETCH_CONTEXT_BREAK'
  | 'OPEN_MTM';

export interface SimulationParams {
  startDate: string; // e.g. '2025-01-01'
  endDate: string; // e.g. '2026-11-20'
  entryCount: number; // e.g. 25
  trancheSize: number; // e.g. 4000 (25 * 4000 = 100,000)
  mode: SimulationMode;
  targetProfitPct: number; // default 6.0
  dipTriggerPct: number; // default 5.0 (ContextSix v1.2 Condition C6)
  capMultiplier: number; // default 3.0
  minEntryScore: number; // default 60 (ContextSix v1.2 Condition C6)
  minDipScore: number; // default 55 (ContextSix v1.2 Condition C6)
  minTurnoverCr: number; // default 1.5 (ContextSix v1.2 Condition C3: ₹1.5 Cr 20d avg turnover)
  maxRsi14: number; // default 70 (Overbought peak-chase brake: penalize entries when RSI_14 > 70; 0 disables)
  profitStretchMode: ProfitStretchMode; // default 'ELITE_SMA10_UNCAPPED' (Option A)
  maxEtfsPerTheme: number; // default 1 (Max 1 distinct ETF per theme/sector; dip-adds into same ETF allowed up to Cap_3x)
  excludeOverseas: boolean; // default true (protects against RBI overseas cap premium compression)
  useIntradayLimitFill: boolean; // default true (ContextSix v1.2: high_price >= Target_Price)
  allowParkedMultiDip: boolean; // default true (deploy parked reserve into multiple simultaneous dips)
  includeFriction: boolean; // STT 0.1% + other 0.05%
  includeStcgTax: boolean; // 20% STCG on realized gains
  includeLiquidYield: boolean; // ~6.5% p.a. LIQUIDBEES yield on uninvested cash
}

export interface SimulatedTrade {
  tradeNo: number;
  symbol: string;
  name: string;
  category: string;
  themeCluster: string;
  trancheNumber: number;
  rule: SimulationTradeRule;
  entryScore: number;
  entryDate: string;
  entryPx: number;
  units: number;
  investedAmt: number;
  targetPx: number;
  status: 'CLOSED_TARGET' | 'OPEN_MTM';
  exitReason: SimulationExitReason;
  wasStretched: boolean;
  peakGainPct: number;
  exitDate: string | null;
  exitPx: number; // Realized exit price if CLOSED, or latest MTM price if OPEN
  exitVal: number;
  calendarDays: number;
  tradingDays: number;
  grossPnl: number;
  grossReturnPct: number;
  frictionCost: number;
  stcgTax: number;
  netPnl: number;
  netReturnPct: number;
  maxDrawdownPct: number; // Worst intraday/close dip from entryPx while held
  annualizedPacePct: number;
}

export interface EquityCurvePoint {
  date: string;
  portfolioValue: number; // Cash + Open MTM
  investedCapital: number; // Cost basis currently in open ETFs
  cashBalance: number;
  parkedReserveBalance: number;
  realizedCumulativePnl: number;
  openLotsCount: number;
  niftyBenchmarkValue: number;
  niftyDcaBenchmarkValue: number;
}

export interface RuleBreakdownStat {
  rule: SimulationTradeRule;
  totalTrades: number;
  closedTrades: number;
  openTrades: number;
  avgCalendarDays: number;
  avgTradingDays: number;
  totalNetPnl: number;
  avgNetReturnPct: number;
}

export interface EtfBreakdownStat {
  symbol: string;
  category: string;
  totalTrades: number;
  closedTrades: number;
  openTrades: number;
  avgCalendarDays: number;
  totalInvestedTurnover: number;
  totalNetPnl: number;
  avgNetReturnPct: number;
}

export interface HoldingBucketStat {
  label: string;
  minDays: number;
  maxDays: number | null;
  count: number;
  sharePct: number;
}

export interface SimulationSummary {
  startDate: string;
  actualFirstTradeDate: string;
  actualEndDate: string;
  tradingDaysSimulated: number;
  calendarDaysSpan: number;
  initialCapital: number;
  endingPortfolioValue: number;
  endingCashBalance: number;
  endingParkedReserve: number;
  endingOpenMarketVal: number;
  endingOpenCostVal: number;
  realizedGrossPnl: number;
  totalFrictionPaid: number;
  totalStcgTaxPaid: number;
  realizedNetPnl: number;
  unrealizedMtmPnl: number;
  liquidYieldEarned: number;
  totalNetPnl: number;
  totalReturnPct: number;
  cagrPct: number;
  maxPortfolioDrawdownPct: number;
  peakDeployedCapital: number;
  avgCapitalUtilizationPct: number;
  totalEntriesExecuted: number;
  closedTradesCount: number;
  openTradesCount: number;
  winRateClosedPct: number;
  avgCalendarDaysToExit: number;
  medianCalendarDaysToExit: number;
  avgTradingDaysToExit: number;
  fastestExitDays: number | null;
  slowestExitDays: number | null;
  totalCapitalTurnedOver: number;
  capitalVelocityTurns: number;
  daysParkedCount: number;
  parkedMultiDipEntries: number;
  macroVetoBlockedCount: number;
  rsi14OverboughtBlockedCount: number;
  liquidityBlockedCount: number;
  themeCapBlockedCount: number;
  stretchedTradesCount: number;
  avgStretchedReturnPct: number;
  maxSingleTradeReturnPct: number;
  niftyLumpSumEndValue: number;
  niftyLumpSumReturnPct: number;
  niftyDcaEndValue: number;
  niftyDcaReturnPct: number;
  alphaVsNiftyLumpSumPct: number;
  alphaVsNiftyDcaPct: number;
}

export interface SimulationReport {
  params: SimulationParams;
  dataSource: {
    provider: string;
    loadedEtfsCount: number;
    requestedEtfsCount: number;
    unavailableSymbols: string[];
    historyFrom: string;
    historyTo: string;
    cached: boolean;
    computeMs: number;
  };
  summary: SimulationSummary;
  trades: SimulatedTrade[];
  equityCurve: EquityCurvePoint[];
  ruleBreakdown: RuleBreakdownStat[];
  etfBreakdown: EtfBreakdownStat[];
  holdingBuckets: HoldingBucketStat[];
}
