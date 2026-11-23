export type LiquidSymbol = 'LIQUIDBEES' | 'LIQUIDCASE';

export type AllocationRule =
  | 'P1_DIP_3PCT'
  | 'P2_TOP5_NEW'
  | 'P3_TOP5_REVISIT'
  | 'MANUAL_BUY'
  | 'PARK_LIQUIDBEES'
  | 'PARK_LIQUIDCASE';

export type TrancheStatus = 'OPEN' | 'CLOSED_6PCT';

export type PartnerRole = 'FOUNDER_BRAIN' | 'FOUNDER_CAPITAL' | 'CO_INVESTOR';

export type LedgerEventType =
  | 'INITIAL_CAPITAL'
  | 'BUY_ETF'
  | 'EXIT_6PCT'
  | 'PARK_LIQUID'
  | 'AI_SUBSCRIPTION'
  | 'WATERFALL_SPLIT'
  | 'COMPOUND_REINVEST'
  | 'DIVIDEND_PAYOUT'
  | 'INVESTOR_SUBSCRIPTION'
  | 'INVESTOR_EXIT';

export interface FundWorkspace {
  id: string;
  ownerId: string;
  name: string;
  liquidSymbol: LiquidSymbol;
  dBase: number;
  capMultiplier: number;
  dipTriggerPct: number;
  targetProfitPct: number;
  deliverySttRate: number;
  otherFrictionRate: number;
  stcgTaxRate: number;
  monthlyAiCost: number;
  splitReinvestPct: number;
  splitDividendPct: number;
  splitAiReservePct: number;
  operatorCarryPct: number;
  liquidBalance: number;
  cashBalance: number;
  reinvestPool: number;
  dividendPool: number;
  aiReservePool: number;
  accruedTaxReserve: number;
  unrecoveredAiCost: number;
  realizedNetProfit: number;
  lastRunDate: string;
}

export interface EtfInstrument {
  id: string;
  fundId: string;
  ownerId: string;
  symbol: string;
  name: string;
  exchange: string;
  category: string;
  underlyingIndex: string;
  isOverseas: boolean;
  closePx: number;
  inavPx: number;
  rsi2: number;
  sma200: number;
  activeFlag: boolean;
}

export interface RankedETF {
  symbol: string;
  rank_order: number;
  context_score: number;
  macro_veto_flag: boolean;
  inav_veto_flag: boolean;
  veto_reason: string | null;
  macro_summary: string;
  micro_sector_driver: string;
  etf_flow_note: string;
  ai_verified?: boolean;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface CategoryAuditStat {
  category: string;
  totalCount: number;
  aiScoredCount: number;
  vetoedCount: number;
  avgScore: number;
  topSymbol: string;
  topScore: number;
}

export type ProfitStretchMode =
  | 'FIXED_TARGET'
  | 'ELITE_SMA10_UNCAPPED'
  | 'ELITE_SMA10_CAP10'
  | 'ELITE_SMA10_CAP12';

export const PROFIT_STRETCH_LABELS: Record<ProfitStretchMode, string> = {
  FIXED_TARGET: 'Fixed +6% Target',
  ELITE_SMA10_UNCAPPED: 'Option A: Elite SMA-10 Stretch (Uncapped)',
  ELITE_SMA10_CAP10: 'Option B: Elite SMA-10 (+10% Cap)',
  ELITE_SMA10_CAP12: 'Elite SMA-10 (+12% Cap)',
};

export interface ContextSixV12Controls {
  minEntryScore: number;
  minDipScore: number;
  minTurnoverCr: number;
  maxRsi14: number;
  requireUptrendSma200: boolean;
  excludeOverseas: boolean;
  useIntradayLimitFill: boolean;
  allowParkedMultiDip: boolean;
  profitStretchMode: ProfitStretchMode;
  maxEtfsPerTheme: number; // 0 = off, 1 = Max 1 distinct ETF/theme (dip-adds into same ETF allowed up to Cap_3x)
}

export const DEFAULT_CONTEXTSIX_V12_CONTROLS: ContextSixV12Controls = {
  minEntryScore: 60,
  minDipScore: 55,
  minTurnoverCr: 1.5,
  maxRsi14: 70,
  requireUptrendSma200: true,
  excludeOverseas: true,
  useIntradayLimitFill: true,
  allowParkedMultiDip: true,
  profitStretchMode: 'ELITE_SMA10_UNCAPPED',
  maxEtfsPerTheme: 1,
};

export interface SignalAuditReport {
  requestedDate: string;
  effectiveTradeDate: string;
  isMarketClosed: boolean;
  closureReason: string;
  searchGrounded: boolean;
  passesExecuted: number;
  submittedCount: number;
  aiScoredCount: number;
  backfilledCount: number;
  backfilledSymbols: string[];
  macroVetoCount: number;
  inavVetoCount: number;
  eligibleCount: number;
  uniqueScoreCount: number;
  scoreMin: number;
  scoreMax: number;
  scoreMedian: number;
  top5AvgScore: number;
  groundedClaimsCount: number;
  searchQueries: string[];
  newsCatalysts: string[];
  top5SelectionThesis: string;
  categoryBreakdown: CategoryAuditStat[];
  universeHash: string;
  latencyMs: number;
  evaluatedAtIso: string;
}

export interface EtfSignalRun {
  id: string;
  fundId: string;
  ownerId: string;
  runDate: string;
  macroRegimeHeadline: string;
  geminiModel: string;
  rankedEtfs: RankedETF[];
  groundingSources: GroundingSource[];
  auditReport?: SignalAuditReport;
  createdAtMs?: number;
}

export interface RankingProgress {
  phase: 'macro' | 'scoring' | 'completing' | 'saving';
  requestedDate: string;
  effectiveTradeDate: string;
  effectiveDayLabel: string;
  isMarketClosed: boolean;
  closureReason: string | null;
  completedCount: number;
  totalCount: number;
  currentBatch: number;
  totalBatches: number;
  activeBatchSymbols: string[];
  macroHeadline: string | null;
  geminiModel: string | null;
  searchGrounded: boolean | null;
  newsSourcesCount: number;
  searchQueriesCount: number;
  scoredPreview: RankedETF[];
}

export interface TranchePosition {
  id: string;
  fundId: string;
  ownerId: string;
  symbol: string;
  trancheNumber: number;
  allocationRule: 'P1_DIP_3PCT' | 'P2_TOP5_NEW' | 'P3_TOP5_REVISIT' | 'MANUAL_BUY';
  status: TrancheStatus;
  entryDate: string;
  entryPx: number;
  units: number;
  investedAmt: number;
  target6pctPx: number;
  exitDate?: string;
  exitPx?: number;
  exitVal?: number;
  grossPnl?: number;
  txFriction?: number;
  estStcgTax?: number;
  netPnlPostTax?: number;
  createdAtMs?: number;
}

export interface TreasuryLedgerEntry {
  id: string;
  fundId: string;
  ownerId: string;
  entryDate: string;
  eventType: LedgerEventType;
  referenceId: string;
  symbol: string;
  cashDelta: number;
  liquidEtfDelta: number;
  reinvestPoolDelta: number;
  dividendPoolDelta: number;
  aiReserveDelta: number;
  unrecoveredAiDelta: number;
  notes: string;
  createdAtMs?: number;
}

export interface PartnerAccount {
  id: string;
  fundId: string;
  ownerId: string;
  partnerName: string;
  role: PartnerRole;
  contributedCapital: number;
  unitsHeld: number;
  entryNavPerUnit: number;
  cumulativeDividendsPaid: number;
  activeFlag: boolean;
  exitedAt?: string;
  settlementPaid?: number;
}

export interface AllocationDecision {
  action: 'BUY_ETF' | 'PARK_LIQUID';
  rule: AllocationRule;
  symbol: string;
  entry_px?: number;
  target_6pct_px?: number;
  units?: number;
  invested_amt: number;
  reason: string;
  cap_3x: number;
  dip_candidates?: Array<{
    symbol: string;
    last_buy_px: number;
    current_px: number;
    chg_pct: number;
    open_invested_amt: number;
    context_score?: number;
  }>;
  extra_dip_orders?: Array<{
    symbol: string;
    entry_px: number;
    target_6pct_px: number;
    units: number;
    invested_amt: number;
    chg_pct: number;
    context_score: number;
  }>;
  top5_symbols?: string[];
  theme_cap_blocked?: Array<{
    symbol: string;
    theme: string;
    held_symbols: string[];
  }>;
}

export interface ExitSettlementResult {
  symbol: string;
  buy_cost: number;
  exit_val: number;
  gross_pnl: number;
  turnover: number;
  stt_cost: number;
  other_fees: number;
  tx_friction: number;
  pre_tax_gain: number;
  est_stcg_tax: number;
  net_post_tax: number;
  ai_recovered: number;
  distributable_net: number;
  split_60_reinvest: number;
  split_30_dividend: number;
  split_10_ai_reserve: number;
}

export interface AiCostDeductionResult {
  monthly_cost: number;
  from_ai_reserve: number;
  from_reinvest_pool: number;
  total_covered: number;
  unrecovered_ai_delta: number;
  new_unrecovered_ai_cost: number;
}

export interface PartnerSubscribeResult {
  partner_name: string;
  nav_per_unit: number;
  units_issued: number;
  post_fund_nav: number;
  post_total_units: number;
  new_ownership_pct: number;
}

export interface PartnerExitResult {
  partner_name: string;
  contributed_capital: number;
  units_redeemed: number;
  nav_per_unit: number;
  mtm_unit_value: number;
  settlement_amount: number;
  cumulative_dividends_retained: number;
  total_cash_received_lifetime: number;
  sufficient_liquidity: boolean;
}

export interface DividendPayoutLine {
  partnerId: string;
  partnerName: string;
  role: PartnerRole;
  carryShare: number;
  proRataShare: number;
  totalPayout: number;
}

export interface FundMetrics {
  openMarketVal: number;
  openCostVal: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
  liquidAndCash: number;
  accruedLiabilities: number;
  fundNav: number;
  totalActiveUnits: number;
  navPerUnit: number;
  cap3x: number;
  openTranchesCount: number;
  closedTranchesCount: number;
  exitReadyPositions: TranchePosition[];
}

export type NewsImpactAction =
  | 'HOLD_STRETCH_BOOST'
  | 'BOOK_AT_6PCT_CAUTION'
  | 'BUY_TAILWIND'
  | 'MACRO_VETO_WARNING'
  | 'NEUTRAL_WATCH';

export type NewsRiskStance = 'RISK_ON' | 'SELECTIVE' | 'DEFENSIVE';

export type PositionStretchNewsAction =
  | 'STRETCH_HIGHER'
  | 'HOLD_TIGHT_FLOOR'
  | 'BOOK_6PCT_NOW'
  | 'WAIT_TARGET';

export interface NewsAuditItem {
  id: string;
  headline: string;
  sourceTitle: string;
  sourceUrl: string;
  publishedTag: string;
  whatWeRead: string;
  whatWeUnderstood: string;
  howItHelpsModel: string;
  impactAction: NewsImpactAction;
  impactedThemes: string[];
  impactedSymbols: string[];
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
}

export interface PositionNewsGuidance {
  symbol: string;
  currentPnlPct: number;
  newsSentiment: 'BULLISH' | 'NEUTRAL' | 'BEARISH';
  stretchAction: PositionStretchNewsAction;
  recommendedUpperTriggerPct: number | null;
  protectiveFloorPct: number | null;
  antiGreedNote: string;
  catalystSummary: string;
}

export interface NewsAuditRun {
  id: string;
  fundId: string;
  ownerId: string;
  auditDate: string;
  pickupTimeIst: string;
  triggeredBy: 'PREMARKET_AUTO' | 'MANUAL_PREMARKET' | 'INTRADAY_REFRESH';
  marketWindowLabel: string;
  marketRegimeHeadline: string;
  globalCuesSummary: string;
  indiaMacroSummary: string;
  overallRiskStance: NewsRiskStance;
  antiGreedPolicyNote: string;
  items: NewsAuditItem[];
  positionGuidance: PositionNewsGuidance[];
  searchQueries: string[];
  groundingSources: GroundingSource[];
  groundedClaimsCount: number;
  geminiModel: string;
  searchGrounded: boolean;
  evaluatedAtIso: string;
  createdAtMs?: number;
}

export type HoldingVerdict =
  | 'HOLD_WAIT'
  | 'HOLD_DIP_OPPORTUNITY'
  | 'READY_INTRADAY_TRIGGER'
  | 'STRETCH_WITH_FLOOR'
  | 'SELL_NOW';

export type HoldingCommentaryTrigger =
  | 'MORNING_AUTO_0900'
  | 'MANUAL_BRIEFING'
  | 'POST_NEWS_CHAIN';

export interface HoldingCommentary {
  id: string;
  fundId: string;
  ownerId: string;
  symbol: string;
  commentDate: string; // YYYY-MM-DD IST
  briefingTimeIst: string; // e.g. '09:00'
  triggeredBy: HoldingCommentaryTrigger;
  themeLabel: string;
  openLotsCount: number;
  avgEntryPx: number;
  livePx: number;
  pnlPct: number;
  daysHeldMax: number;
  holdingVerdict: HoldingVerdict;
  rolling14dSummary: string; // Comment 1 on Daily Update: synthesis of prior 14 days' saved comments
  priorCommentsCount: number;
  dailyComment: string; // Comment 2 on Daily Update: today's fresh concise analysis
  whyHolding: string;
  expectedSellPlan: string;
  newsImpactNote: string;
  relatedNewsDate: string;
  geminiModel: string;
  createdAtMs?: number;
  updatedAtMs?: number;
}
