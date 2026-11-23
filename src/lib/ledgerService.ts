import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import {
  calculateAiCostDeduction,
  calculateDividendDistribution,
  calculateExitWaterfall,
  calculatePartnerExit,
  calculatePartnerSubscription,
  getTodayIsoDate,
  r2,
  r4,
} from './math.ts';
import {
  DEFAULT_NSE_ETF_UNIVERSE,
  DEFAULT_SYSTEM_CONFIG,
  type SeedEtfDefinition,
} from './universe.ts';
import type {
  AllocationDecision,
  EtfInstrument,
  FundMetrics,
  FundWorkspace,
  GroundingSource,
  HoldingCommentaryTrigger,
  HoldingVerdict,
  LiquidSymbol,
  NewsAuditItem,
  NewsAuditRun,
  NewsRiskStance,
  PartnerAccount,
  PartnerRole,
  PositionNewsGuidance,
  RankedETF,
  SignalAuditReport,
  TranchePosition,
} from '../types/capitalgrid.ts';

function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now()}_${rand}`;
}

/**
 * Bootstraps a brand-new CapitalGrid-ETF workspace for the signed-in operator:
 * - Creates /funds/{fundId} first (so child create rules can verify ownsParentFund)
 * - Batch-creates all 16 NSE ETF instruments, Founders (Suyash & Ankur with ₹1,00,000 / 1,000 units),
 *   and the INITIAL_CAPITAL treasury ledger entry.
 */
export async function initializeFundWorkspace(params: {
  ownerId: string;
  fundName?: string;
  initialCapital?: number;
  dBase?: number;
  liquidSymbol?: LiquidSymbol;
}): Promise<string> {
  const fundId = makeId('fund');
  const today = getTodayIsoDate();
  const initialCapital = r2(params.initialCapital ?? 100000);
  const dBase = r2(params.dBase ?? DEFAULT_SYSTEM_CONFIG.dBase);
  const liquidSymbol = params.liquidSymbol ?? DEFAULT_SYSTEM_CONFIG.liquidSymbol;

  try {
    await setDoc(doc(db, 'funds', fundId), {
      ownerId: params.ownerId,
      name: (params.fundName?.trim() || 'CapitalGrid-ETF Core Fund').slice(0, 100),
      liquidSymbol,
      dBase,
      capMultiplier: DEFAULT_SYSTEM_CONFIG.capMultiplier,
      dipTriggerPct: DEFAULT_SYSTEM_CONFIG.dipTriggerPct,
      targetProfitPct: DEFAULT_SYSTEM_CONFIG.targetProfitPct,
      deliverySttRate: DEFAULT_SYSTEM_CONFIG.deliverySttRate,
      otherFrictionRate: DEFAULT_SYSTEM_CONFIG.otherFrictionRate,
      stcgTaxRate: DEFAULT_SYSTEM_CONFIG.stcgTaxRate,
      monthlyAiCost: DEFAULT_SYSTEM_CONFIG.monthlyAiCost,
      splitReinvestPct: DEFAULT_SYSTEM_CONFIG.splitReinvestPct,
      splitDividendPct: DEFAULT_SYSTEM_CONFIG.splitDividendPct,
      splitAiReservePct: DEFAULT_SYSTEM_CONFIG.splitAiReservePct,
      operatorCarryPct: DEFAULT_SYSTEM_CONFIG.operatorCarryPct,
      liquidBalance: initialCapital,
      cashBalance: 0,
      reinvestPool: 0,
      dividendPool: 0,
      aiReservePool: 0,
      accruedTaxReserve: 0,
      unrecoveredAiCost: 0,
      realizedNetProfit: 0,
      lastRunDate: today,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `funds/${fundId}`);
  }

  try {
    const batch = writeBatch(db);

    for (const etf of DEFAULT_NSE_ETF_UNIVERSE) {
      const instId = `${fundId}_${etf.symbol}`;
      batch.set(doc(db, 'etf_instruments', instId), {
        fundId,
        ownerId: params.ownerId,
        symbol: etf.symbol,
        name: etf.name,
        exchange: etf.exchange,
        category: etf.category,
        underlyingIndex: etf.underlyingIndex,
        isOverseas: etf.isOverseas,
        closePx: etf.closePx,
        inavPx: etf.inavPx,
        rsi2: etf.rsi2,
        sma200: etf.sma200,
        activeFlag: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Seed Founders Suyash (FOUNDER_BRAIN) & Ankur (FOUNDER_CAPITAL) at ₹100.0000 NAV/unit
    const halfCap = r2(initialCapital / 2);
    const halfUnits = r4(halfCap / 100.0);

    batch.set(doc(db, 'partner_accounts', makeId('partner')), {
      fundId,
      ownerId: params.ownerId,
      partnerName: 'Suyash',
      role: 'FOUNDER_BRAIN',
      contributedCapital: halfCap,
      unitsHeld: halfUnits,
      entryNavPerUnit: 100.0,
      cumulativeDividendsPaid: 0,
      activeFlag: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'partner_accounts', makeId('partner')), {
      fundId,
      ownerId: params.ownerId,
      partnerName: 'Ankur',
      role: 'FOUNDER_CAPITAL',
      contributedCapital: r2(initialCapital - halfCap),
      unitsHeld: r4((initialCapital - halfCap) / 100.0),
      entryNavPerUnit: 100.0,
      cumulativeDividendsPaid: 0,
      activeFlag: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'treasury_ledger', makeId('led')), {
      fundId,
      ownerId: params.ownerId,
      entryDate: today,
      eventType: 'INITIAL_CAPITAL',
      referenceId: fundId,
      symbol: liquidSymbol,
      cashDelta: 0,
      liquidEtfDelta: initialCapital,
      reinvestPoolDelta: 0,
      dividendPoolDelta: 0,
      aiReserveDelta: 0,
      unrecoveredAiDelta: 0,
      notes: `Initial founder capital seeded into ${liquidSymbol} (1,000.0000 units @ ₹100.0000 NAV).`,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `funds/${fundId}/bootstrap`);
  }

  return fundId;
}

export async function updateInstrumentQuote(
  instrumentId: string,
  updates: { closePx: number; inavPx: number; rsi2: number; sma200: number; activeFlag?: boolean }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'etf_instruments', instrumentId), {
      closePx: r2(updates.closePx),
      inavPx: r2(updates.inavPx),
      rsi2: r2(updates.rsi2),
      sma200: r2(updates.sma200),
      ...(typeof updates.activeFlag === 'boolean' ? { activeFlag: updates.activeFlag } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `etf_instruments/${instrumentId}`);
  }
}

/**
 * Syncs an ETF universe (default 75-ETF NSE list or uploaded MW-ETF CSV) into an existing fund.
 * Creates missing symbols, updates LTP/iNAV on existing symbols strictly within Firestore update rules,
 * and deactivates any symbols outside the target universe.
 */
export async function syncUniverseToFund(params: {
  fundId: string;
  ownerId: string;
  existingInstruments: EtfInstrument[];
  targetUniverse?: SeedEtfDefinition[];
}): Promise<{ added: number; updated: number; deactivated: number }> {
  const target = params.targetUniverse ?? DEFAULT_NSE_ETF_UNIVERSE;
  const existingBySymbol = new Map(params.existingInstruments.map((i) => [i.symbol, i]));
  const targetSymbols = new Set(target.map((t) => t.symbol));

  let added = 0;
  let updated = 0;
  let deactivated = 0;

  try {
    const batch = writeBatch(db);

    for (const etf of target) {
      const existing = existingBySymbol.get(etf.symbol);
      if (existing) {
        batch.update(doc(db, 'etf_instruments', existing.id), {
          closePx: r2(etf.closePx),
          inavPx: r2(etf.inavPx),
          rsi2: r2(existing.rsi2 || etf.rsi2),
          sma200: r2(existing.sma200 > 0 ? existing.sma200 : etf.sma200),
          activeFlag: true,
          updatedAt: serverTimestamp(),
        });
        updated += 1;
      } else {
        const instId = `${params.fundId}_${etf.symbol}`;
        batch.set(doc(db, 'etf_instruments', instId), {
          fundId: params.fundId,
          ownerId: params.ownerId,
          symbol: etf.symbol,
          name: etf.name,
          exchange: etf.exchange,
          category: etf.category,
          underlyingIndex: etf.underlyingIndex,
          isOverseas: etf.isOverseas,
          closePx: r2(etf.closePx),
          inavPx: r2(etf.inavPx),
          rsi2: r2(etf.rsi2),
          sma200: r2(etf.sma200),
          activeFlag: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        added += 1;
      }
    }

    for (const inst of params.existingInstruments) {
      if (!targetSymbols.has(inst.symbol) && inst.activeFlag) {
        batch.update(doc(db, 'etf_instruments', inst.id), {
          closePx: r2(inst.closePx),
          inavPx: r2(inst.inavPx),
          rsi2: r2(inst.rsi2),
          sma200: r2(inst.sma200),
          activeFlag: false,
          updatedAt: serverTimestamp(),
        });
        deactivated += 1;
      }
    }

    await batch.commit();
    return { added, updated, deactivated };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `funds/${params.fundId}/sync-universe`);
  }
}

/**
 * Updates active etf_instruments with real NSE closing price, 200-SMA, and RSI-2 from the
 * live Yahoo Finance snapshot computed during ContextSix-ETF ranking. Strictly touches only
 * rule-permitted fields ('closePx', 'rsi2', 'sma200', 'updatedAt').
 */
export async function syncLiveTechnicalQuotes(params: {
  fundId: string;
  instruments: EtfInstrument[];
  liveQuotes: Record<string, { close: number; sma200: number; rsi2: number }>;
}): Promise<number> {
  const entries = params.instruments.filter((inst) => {
    const q = params.liveQuotes[inst.symbol];
    return q && Number.isFinite(q.close) && q.close > 0;
  });
  if (entries.length === 0) return 0;

  try {
    const batch = writeBatch(db);
    let updated = 0;
    for (const inst of entries) {
      const q = params.liveQuotes[inst.symbol];
      const nextClose = r2(Math.max(0.01, Math.min(10000000, q.close)));
      const nextSma200 = r2(Math.max(0, Math.min(10000000, Number.isFinite(q.sma200) ? q.sma200 : inst.sma200)));
      const nextRsi2 = r2(Math.max(0, Math.min(100, Number.isFinite(q.rsi2) ? q.rsi2 : inst.rsi2)));
      batch.update(doc(db, 'etf_instruments', inst.id), {
        closePx: nextClose,
        rsi2: nextRsi2,
        sma200: nextSma200,
        updatedAt: serverTimestamp(),
      });
      updated += 1;
    }
    await batch.commit();
    return updated;
  } catch {
    // Non-fatal: ranking save already succeeded; do not interrupt user flow
    return 0;
  }
}

export async function saveSignalRun(params: {
  fundId: string;
  ownerId: string;
  runDate: string;
  macroRegimeHeadline: string;
  geminiModel: string;
  rankedEtfs: RankedETF[];
  groundingSources: GroundingSource[];
  auditReport?: SignalAuditReport;
}): Promise<string> {
  const runId = makeId('run');
  try {
    const batch = writeBatch(db);
    const sanitizedAudit = params.auditReport
      ? {
          requestedDate: String(params.auditReport.requestedDate || params.runDate).slice(0, 20),
          effectiveTradeDate: String(params.auditReport.effectiveTradeDate || params.runDate).slice(0, 20),
          isMarketClosed: Boolean(params.auditReport.isMarketClosed),
          closureReason: String(params.auditReport.closureReason || '').slice(0, 120),
          searchGrounded: Boolean(params.auditReport.searchGrounded),
          passesExecuted: Math.max(1, Math.min(5, Number(params.auditReport.passesExecuted) || 1)),
          submittedCount: Math.max(1, Math.min(100, Number(params.auditReport.submittedCount) || params.rankedEtfs.length)),
          aiScoredCount: Math.max(0, Math.min(100, Number(params.auditReport.aiScoredCount) || 0)),
          backfilledCount: Math.max(0, Math.min(100, Number(params.auditReport.backfilledCount) || 0)),
          backfilledSymbols: (Array.isArray(params.auditReport.backfilledSymbols)
            ? params.auditReport.backfilledSymbols
            : []
          )
            .map((s) => String(s).slice(0, 20))
            .slice(0, 100),
          macroVetoCount: Math.max(0, Math.min(100, Number(params.auditReport.macroVetoCount) || 0)),
          inavVetoCount: Math.max(0, Math.min(100, Number(params.auditReport.inavVetoCount) || 0)),
          eligibleCount: Math.max(0, Math.min(100, Number(params.auditReport.eligibleCount) || 0)),
          uniqueScoreCount: Math.max(0, Math.min(100, Number(params.auditReport.uniqueScoreCount) || 0)),
          scoreMin: Math.max(0, Math.min(100, r2(Number(params.auditReport.scoreMin) || 0))),
          scoreMax: Math.max(0, Math.min(100, r2(Number(params.auditReport.scoreMax) || 0))),
          scoreMedian: Math.max(0, Math.min(100, r2(Number(params.auditReport.scoreMedian) || 0))),
          top5AvgScore: Math.max(0, Math.min(100, r2(Number(params.auditReport.top5AvgScore) || 0))),
          groundedClaimsCount: Math.max(0, Math.min(1000, Number(params.auditReport.groundedClaimsCount) || 0)),
          searchQueries: (Array.isArray(params.auditReport.searchQueries)
            ? params.auditReport.searchQueries
            : []
          )
            .map((q) => String(q).slice(0, 180))
            .slice(0, 30),
          newsCatalysts: (Array.isArray(params.auditReport.newsCatalysts)
            ? params.auditReport.newsCatalysts
            : []
          )
            .map((c) => String(c).slice(0, 200))
            .slice(0, 15),
          top5SelectionThesis: String(params.auditReport.top5SelectionThesis || '').slice(0, 1000),
          categoryBreakdown: (Array.isArray(params.auditReport.categoryBreakdown)
            ? params.auditReport.categoryBreakdown
            : []
          ).slice(0, 15),
          universeHash: String(params.auditReport.universeHash || 'legacy').slice(0, 64),
          latencyMs: Math.max(0, Math.min(600000, Number(params.auditReport.latencyMs) || 0)),
          evaluatedAtIso: String(params.auditReport.evaluatedAtIso || new Date().toISOString()).slice(0, 40),
        }
      : undefined;

    batch.set(doc(db, 'etf_signal_runs', runId), {
      fundId: params.fundId,
      ownerId: params.ownerId,
      runDate: params.runDate.slice(0, 20),
      macroRegimeHeadline: params.macroRegimeHeadline.slice(0, 400),
      geminiModel: params.geminiModel.slice(0, 80),
      rankedEtfs: params.rankedEtfs.slice(0, 100),
      groundingSources: params.groundingSources.slice(0, 30),
      ...(sanitizedAudit ? { auditReport: sanitizedAudit } : {}),
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'funds', params.fundId), {
      lastRunDate: params.runDate.slice(0, 20),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return runId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `etf_signal_runs/${runId}`);
  }
}

/**
 * Buy Recording: creates specific lot in tranche_positions, deducts investedAmt from liquidBalance,
 * and appends BUY_ETF to treasury_ledger.
 */
export async function executeBuyTranche(params: {
  fund: FundWorkspace;
  decision: AllocationDecision;
  existingOpenPositions: TranchePosition[];
  entryDate: string;
}): Promise<string> {
  const { fund, decision, existingOpenPositions, entryDate } = params;
  if (decision.action !== 'BUY_ETF' || !decision.entry_px || !decision.units || !decision.target_6pct_px) {
    throw new Error('Decision is not a valid BUY_ETF order.');
  }
  if (fund.liquidBalance < decision.invested_amt) {
    throw new Error(
      `Insufficient liquid balance (${fund.liquidBalance.toFixed(2)}) for ${decision.symbol} purchase (${decision.invested_amt.toFixed(2)}).`
    );
  }

  const sameSymbolOpenCount = existingOpenPositions.filter(
    (p) => p.status === 'OPEN' && p.symbol === decision.symbol
  ).length;
  const trancheNumber = Math.min(10, sameSymbolOpenCount + 1);
  const positionId = makeId('pos');
  const ledgerId = makeId('led');
  const allocRule =
    decision.rule === 'P1_DIP_3PCT' ||
    decision.rule === 'P2_TOP5_NEW' ||
    decision.rule === 'P3_TOP5_REVISIT'
      ? decision.rule
      : 'MANUAL_BUY';

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'tranche_positions', positionId), {
      fundId: fund.id,
      ownerId: fund.ownerId,
      symbol: decision.symbol,
      trancheNumber,
      allocationRule: allocRule,
      status: 'OPEN',
      entryDate,
      entryPx: r2(decision.entry_px),
      units: Math.floor(decision.units),
      investedAmt: r2(decision.invested_amt),
      target6pctPx: r2(decision.target_6pct_px),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'funds', fund.id), {
      liquidBalance: r2(fund.liquidBalance - decision.invested_amt),
      lastRunDate: entryDate,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'treasury_ledger', ledgerId), {
      fundId: fund.id,
      ownerId: fund.ownerId,
      entryDate,
      eventType: 'BUY_ETF',
      referenceId: positionId,
      symbol: decision.symbol,
      cashDelta: 0,
      liquidEtfDelta: r2(-decision.invested_amt),
      reinvestPoolDelta: 0,
      dividendPoolDelta: 0,
      aiReserveDelta: 0,
      unrecoveredAiDelta: 0,
      notes: `${allocRule}: Bought ${decision.units} units ${decision.symbol} @ ₹${decision.entry_px.toFixed(2)} (Tranche #${trancheNumber}, Target ₹${decision.target_6pct_px.toFixed(2)}).`.slice(
        0,
        500
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return positionId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `tranche_positions/${positionId}`);
  }
}

/**
 * Records a PARK_LIQUID allocation decision in the persistent treasury_ledger.
 */
export async function executeParkLiquid(params: {
  fund: FundWorkspace;
  decision: AllocationDecision;
  entryDate: string;
}): Promise<string> {
  const ledgerId = makeId('led');
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'treasury_ledger', ledgerId), {
      fundId: params.fund.id,
      ownerId: params.fund.ownerId,
      entryDate: params.entryDate,
      eventType: 'PARK_LIQUID',
      referenceId: params.decision.rule,
      symbol: params.fund.liquidSymbol,
      cashDelta: 0,
      liquidEtfDelta: 0,
      reinvestPoolDelta: 0,
      dividendPoolDelta: 0,
      aiReserveDelta: 0,
      unrecoveredAiDelta: 0,
      notes: params.decision.reason.slice(0, 500),
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'funds', params.fund.id), {
      lastRunDate: params.entryDate,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return ledgerId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `treasury_ledger/${ledgerId}`);
  }
}

/**
 * Settles a single specific-lot tranche exit (OPEN -> CLOSED_6PCT),
 * returns principal + net post-tax proceeds to liquidBalance,
 * clears any prior unrecoveredAiCost, and splits distributable net 60/30/10.
 */
export async function settleSingleTrancheExit(params: {
  fund: FundWorkspace;
  position: TranchePosition;
  exitPx: number;
  exitDate: string;
}): Promise<void> {
  const { fund, position, exitPx, exitDate } = params;
  if (position.status !== 'OPEN') {
    throw new Error('Tranche is already closed.');
  }

  const exitVal = r2(position.units * exitPx);
  const wf = calculateExitWaterfall({
    symbol: position.symbol,
    buy_cost: position.investedAmt,
    exit_val: exitVal,
    stt_rate: fund.deliverySttRate,
    other_fee_rate: fund.otherFrictionRate,
    stcg_rate: fund.stcgTaxRate,
    unrecovered_ai_cost: fund.unrecoveredAiCost,
    split_reinvest_pct: fund.splitReinvestPct,
    split_dividend_pct: fund.splitDividendPct,
    split_ai_reserve_pct: fund.splitAiReservePct,
  });

  // Cash returned to LIQUIDBEES = exit_val - tx_friction (STCG tax reserved in accruedTaxReserve)
  const netCashInflow = r2(exitVal - wf.tx_friction);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'tranche_positions', position.id), {
      status: 'CLOSED_6PCT',
      exitDate,
      exitPx: r2(exitPx),
      exitVal: wf.exit_val,
      grossPnl: wf.gross_pnl,
      txFriction: wf.tx_friction,
      estStcgTax: wf.est_stcg_tax,
      netPnlPostTax: wf.net_post_tax,
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'funds', fund.id), {
      liquidBalance: r2(fund.liquidBalance + netCashInflow),
      accruedTaxReserve: r2(fund.accruedTaxReserve + wf.est_stcg_tax),
      realizedNetProfit: r2(fund.realizedNetProfit + wf.net_post_tax),
      unrecoveredAiCost: r2(Math.max(0, fund.unrecoveredAiCost - wf.ai_recovered)),
      reinvestPool: r2(fund.reinvestPool + wf.split_60_reinvest),
      dividendPool: r2(fund.dividendPool + wf.split_30_dividend),
      aiReservePool: r2(fund.aiReservePool + wf.split_10_ai_reserve),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'treasury_ledger', makeId('led')), {
      fundId: fund.id,
      ownerId: fund.ownerId,
      entryDate: exitDate,
      eventType: 'EXIT_6PCT',
      referenceId: position.id,
      symbol: position.symbol,
      cashDelta: 0,
      liquidEtfDelta: netCashInflow,
      reinvestPoolDelta: wf.split_60_reinvest,
      dividendPoolDelta: wf.split_30_dividend,
      aiReserveDelta: wf.split_10_ai_reserve,
      unrecoveredAiDelta: r2(-wf.ai_recovered),
      notes: `Closed ${position.symbol} Tranche #${position.trancheNumber} (${position.units}u @ ₹${exitPx.toFixed(2)}): Gross ₹${wf.gross_pnl.toFixed(2)}, Friction ₹${wf.tx_friction.toFixed(2)}, STCG ₹${wf.est_stcg_tax.toFixed(2)}, Net ₹${wf.net_post_tax.toFixed(2)}${wf.ai_recovered > 0 ? `, AI Recovered ₹${wf.ai_recovered.toFixed(2)}` : ''}.`.slice(
        0,
        500
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `tranche_positions/${position.id}`);
  }
}

/**
 * Sweeps all OPEN tranches where current instrument price >= target6pctPx in one atomic batch.
 */
export async function sweepAllSixPercentExits(params: {
  fund: FundWorkspace;
  instruments: EtfInstrument[];
  openPositions: TranchePosition[];
  exitDate: string;
}): Promise<number> {
  const { fund, instruments, openPositions, exitDate } = params;
  const priceMap = new Map(instruments.map((i) => [i.symbol, i.closePx]));
  const eligible = openPositions.filter((p) => {
    const px = priceMap.get(p.symbol) ?? 0;
    return p.status === 'OPEN' && px >= p.target6pctPx;
  });

  if (eligible.length === 0) return 0;

  let runningLiquid = fund.liquidBalance;
  let runningTax = fund.accruedTaxReserve;
  let runningRealized = fund.realizedNetProfit;
  let runningUnrecoveredAi = fund.unrecoveredAiCost;
  let runningReinvest = fund.reinvestPool;
  let runningDividend = fund.dividendPool;
  let runningAiReserve = fund.aiReservePool;

  try {
    const batch = writeBatch(db);
    for (const pos of eligible) {
      const exitPx = priceMap.get(pos.symbol)!;
      const exitVal = r2(pos.units * exitPx);
      const wf = calculateExitWaterfall({
        symbol: pos.symbol,
        buy_cost: pos.investedAmt,
        exit_val: exitVal,
        stt_rate: fund.deliverySttRate,
        other_fee_rate: fund.otherFrictionRate,
        stcg_rate: fund.stcgTaxRate,
        unrecovered_ai_cost: runningUnrecoveredAi,
        split_reinvest_pct: fund.splitReinvestPct,
        split_dividend_pct: fund.splitDividendPct,
        split_ai_reserve_pct: fund.splitAiReservePct,
      });

      const netCashInflow = r2(exitVal - wf.tx_friction);
      runningLiquid = r2(runningLiquid + netCashInflow);
      runningTax = r2(runningTax + wf.est_stcg_tax);
      runningRealized = r2(runningRealized + wf.net_post_tax);
      runningUnrecoveredAi = r2(Math.max(0, runningUnrecoveredAi - wf.ai_recovered));
      runningReinvest = r2(runningReinvest + wf.split_60_reinvest);
      runningDividend = r2(runningDividend + wf.split_30_dividend);
      runningAiReserve = r2(runningAiReserve + wf.split_10_ai_reserve);

      batch.update(doc(db, 'tranche_positions', pos.id), {
        status: 'CLOSED_6PCT',
        exitDate,
        exitPx: r2(exitPx),
        exitVal: wf.exit_val,
        grossPnl: wf.gross_pnl,
        txFriction: wf.tx_friction,
        estStcgTax: wf.est_stcg_tax,
        netPnlPostTax: wf.net_post_tax,
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'treasury_ledger', makeId('led')), {
        fundId: fund.id,
        ownerId: fund.ownerId,
        entryDate: exitDate,
        eventType: 'EXIT_6PCT',
        referenceId: pos.id,
        symbol: pos.symbol,
        cashDelta: 0,
        liquidEtfDelta: netCashInflow,
        reinvestPoolDelta: wf.split_60_reinvest,
        dividendPoolDelta: wf.split_30_dividend,
        aiReserveDelta: wf.split_10_ai_reserve,
        unrecoveredAiDelta: r2(-wf.ai_recovered),
        notes: `Sweep +6% Exit ${pos.symbol} #${pos.trancheNumber} (${pos.units}u @ ₹${exitPx.toFixed(2)}): Net Post-Tax ₹${wf.net_post_tax.toFixed(2)}.`.slice(
          0,
          500
        ),
        createdAt: serverTimestamp(),
      });
    }

    batch.update(doc(db, 'funds', fund.id), {
      liquidBalance: runningLiquid,
      accruedTaxReserve: runningTax,
      realizedNetProfit: runningRealized,
      unrecoveredAiCost: runningUnrecoveredAi,
      reinvestPool: runningReinvest,
      dividendPool: runningDividend,
      aiReservePool: runningAiReserve,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return eligible.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `funds/${fund.id}/sweep-exits`);
  }
}

/**
 * Deducts the fixed monthly AI subscription cost (₹2,000 default) from profit pools,
 * recording any shortfall into unrecoveredAiCost without eroding principal.
 */
export async function recordMonthlyAiSubscription(params: {
  fund: FundWorkspace;
  entryDate: string;
  customAmount?: number;
}): Promise<void> {
  const { fund, entryDate } = params;
  const cost = r2(params.customAmount ?? fund.monthlyAiCost);
  const res = calculateAiCostDeduction({
    monthly_cost: cost,
    ai_reserve_pool: fund.aiReservePool,
    reinvest_pool: fund.reinvestPool,
    current_unrecovered_ai_cost: fund.unrecoveredAiCost,
  });

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'funds', fund.id), {
      liquidBalance: r2(fund.liquidBalance - res.total_covered),
      aiReservePool: r2(Math.max(0, fund.aiReservePool - res.from_ai_reserve)),
      reinvestPool: r2(Math.max(0, fund.reinvestPool - res.from_reinvest_pool)),
      unrecoveredAiCost: res.new_unrecovered_ai_cost,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'treasury_ledger', makeId('led')), {
      fundId: fund.id,
      ownerId: fund.ownerId,
      entryDate,
      eventType: 'AI_SUBSCRIPTION',
      referenceId: `AI_${entryDate}`,
      symbol: fund.liquidSymbol,
      cashDelta: 0,
      liquidEtfDelta: r2(-res.total_covered),
      reinvestPoolDelta: r2(-res.from_reinvest_pool),
      dividendPoolDelta: 0,
      aiReserveDelta: r2(-res.from_ai_reserve),
      unrecoveredAiDelta: res.unrecovered_ai_delta,
      notes: `Monthly AI cost ₹${cost.toFixed(2)}: Covered ₹${res.total_covered.toFixed(2)} (Reserve ₹${res.from_ai_reserve.toFixed(2)} + Reinvest ₹${res.from_reinvest_pool.toFixed(2)}); Shortfall ₹${res.unrecovered_ai_delta.toFixed(2)} logged to unrecovered AI cost.`.slice(
        0,
        500
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `funds/${fund.id}/ai-cost`);
  }
}

/**
 * Compounds accumulated 60% Reinvestment Pool into D_base (step-up = pool / 25 trading days or user-selected step).
 */
export async function compoundReinvestmentPool(params: {
  fund: FundWorkspace;
  entryDate: string;
  stepUpDivisor?: number;
}): Promise<number> {
  const { fund, entryDate } = params;
  if (fund.reinvestPool <= 0) {
    throw new Error('Reinvestment pool is empty.');
  }
  const divisor = Math.max(1, params.stepUpDivisor ?? 25);
  const dBaseStep = r2(fund.reinvestPool / divisor);
  const newDBase = r2(fund.dBase + dBaseStep);
  const compoundedAmt = fund.reinvestPool;

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'funds', fund.id), {
      dBase: newDBase,
      reinvestPool: 0,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'treasury_ledger', makeId('led')), {
      fundId: fund.id,
      ownerId: fund.ownerId,
      entryDate,
      eventType: 'COMPOUND_REINVEST',
      referenceId: `COMP_${entryDate}`,
      symbol: fund.liquidSymbol,
      cashDelta: 0,
      liquidEtfDelta: 0,
      reinvestPoolDelta: r2(-compoundedAmt),
      dividendPoolDelta: 0,
      aiReserveDelta: 0,
      unrecoveredAiDelta: 0,
      notes: `Compounded ₹${compoundedAmt.toFixed(2)} Reinvestment Pool across ${divisor} slots -> D_base stepped up from ₹${fund.dBase.toFixed(2)} to ₹${newDBase.toFixed(2)} (Cap_3x = ₹${r2(newDBase * fund.capMultiplier).toFixed(2)}).`.slice(
        0,
        500
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return newDBase;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `funds/${fund.id}/compound`);
  }
}

/**
 * Distributes the 30% Dividend Pool strictly out of realized profit to active partners.
 */
export async function distributeDividendPool(params: {
  fund: FundWorkspace;
  partners: PartnerAccount[];
  entryDate: string;
}): Promise<void> {
  const { fund, partners, entryDate } = params;
  if (fund.dividendPool <= 0) {
    throw new Error('Dividend pool has no realized profits available to distribute.');
  }
  if (fund.liquidBalance < fund.dividendPool) {
    throw new Error('Insufficient liquid balance to pay out dividend pool.');
  }

  const lines = calculateDividendDistribution({
    dividendPool: fund.dividendPool,
    operatorCarryPct: fund.operatorCarryPct,
    partners,
  });
  if (lines.length === 0) {
    throw new Error('No active unit holders available for dividend payout.');
  }

  const totalPayout = r2(lines.reduce((s, l) => s + l.totalPayout, 0));

  try {
    const batch = writeBatch(db);
    for (const line of lines) {
      const partner = partners.find((p) => p.id === line.partnerId);
      if (!partner) continue;
      batch.update(doc(db, 'partner_accounts', partner.id), {
        cumulativeDividendsPaid: r2(partner.cumulativeDividendsPaid + line.totalPayout),
        updatedAt: serverTimestamp(),
      });
    }

    batch.update(doc(db, 'funds', fund.id), {
      dividendPool: 0,
      liquidBalance: r2(fund.liquidBalance - totalPayout),
      updatedAt: serverTimestamp(),
    });

    const breakdown = lines
      .map((l) => `${l.partnerName}: ₹${l.totalPayout.toFixed(2)}`)
      .join(', ');

    batch.set(doc(db, 'treasury_ledger', makeId('led')), {
      fundId: fund.id,
      ownerId: fund.ownerId,
      entryDate,
      eventType: 'DIVIDEND_PAYOUT',
      referenceId: `DIV_${entryDate}`,
      symbol: fund.liquidSymbol,
      cashDelta: 0,
      liquidEtfDelta: r2(-totalPayout),
      reinvestPoolDelta: 0,
      dividendPoolDelta: r2(-totalPayout),
      aiReserveDelta: 0,
      unrecoveredAiDelta: 0,
      notes: `Realized profit dividend payout ₹${totalPayout.toFixed(2)} (${breakdown}).`.slice(0, 500),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `funds/${fund.id}/dividends`);
  }
}

/**
 * Onboards a new partner (or adds capital) at current Unitized NAV_per_unit without diluting existing holders.
 */
export async function onboardPartnerSubscription(params: {
  fund: FundWorkspace;
  metrics: FundMetrics;
  partnerName: string;
  role: PartnerRole;
  capitalAdded: number;
  entryDate: string;
}): Promise<string> {
  const { fund, metrics, partnerName, role, capitalAdded, entryDate } = params;
  const sub = calculatePartnerSubscription({
    partner_name: partnerName,
    capital_added: capitalAdded,
    current_fund_nav: metrics.fundNav,
    current_total_units: metrics.totalActiveUnits,
  });

  const partnerId = makeId('partner');

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'partner_accounts', partnerId), {
      fundId: fund.id,
      ownerId: fund.ownerId,
      partnerName: partnerName.trim().slice(0, 100),
      role,
      contributedCapital: r2(capitalAdded),
      unitsHeld: sub.units_issued,
      entryNavPerUnit: sub.nav_per_unit,
      cumulativeDividendsPaid: 0,
      activeFlag: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'funds', fund.id), {
      liquidBalance: r2(fund.liquidBalance + capitalAdded),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'treasury_ledger', makeId('led')), {
      fundId: fund.id,
      ownerId: fund.ownerId,
      entryDate,
      eventType: 'INVESTOR_SUBSCRIPTION',
      referenceId: partnerId,
      symbol: fund.liquidSymbol,
      cashDelta: 0,
      liquidEtfDelta: r2(capitalAdded),
      reinvestPoolDelta: 0,
      dividendPoolDelta: 0,
      aiReserveDelta: 0,
      unrecoveredAiDelta: 0,
      notes: `${partnerName.trim()} (${role}) subscribed ₹${r2(capitalAdded).toFixed(2)} -> issued ${sub.units_issued.toFixed(4)} units @ ₹${sub.nav_per_unit.toFixed(4)} NAV.`.slice(
        0,
        500
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return partnerId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `partner_accounts/${partnerId}`);
  }
}

/**
 * Settles a Partner Exit: settlement = min(contributedCapital, round(unitsHeld * navPerUnit, 2)).
 * Marks partner inactive (terminal lock), zeroes unitsHeld, deducts settlement from liquidBalance,
 * and logs INVESTOR_EXIT in treasury_ledger.
 */
export async function settlePartnerExit(params: {
  fund: FundWorkspace;
  partner: PartnerAccount;
  metrics: FundMetrics;
  exitDate: string;
}): Promise<void> {
  const { fund, partner, metrics, exitDate } = params;
  if (!partner.activeFlag) {
    throw new Error('Partner account is already exited.');
  }

  const exitCalc = calculatePartnerExit({
    partner_name: partner.partnerName,
    contributed_capital: partner.contributedCapital,
    units_held: partner.unitsHeld,
    cumulative_dividends_paid: partner.cumulativeDividendsPaid,
    nav_per_unit: metrics.navPerUnit,
    available_liquid_balance: fund.liquidBalance,
  });

  if (!exitCalc.sufficient_liquidity) {
    throw new Error(
      `Insufficient liquid balance (${fund.liquidBalance.toFixed(2)}) for ${partner.partnerName} exit settlement (${exitCalc.settlement_amount.toFixed(2)}).`
    );
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'partner_accounts', partner.id), {
      activeFlag: false,
      unitsHeld: 0,
      exitedAt: exitDate,
      settlementPaid: exitCalc.settlement_amount,
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'funds', fund.id), {
      liquidBalance: r2(fund.liquidBalance - exitCalc.settlement_amount),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'treasury_ledger', makeId('led')), {
      fundId: fund.id,
      ownerId: fund.ownerId,
      entryDate: exitDate,
      eventType: 'INVESTOR_EXIT',
      referenceId: partner.id,
      symbol: fund.liquidSymbol,
      cashDelta: 0,
      liquidEtfDelta: r2(-exitCalc.settlement_amount),
      reinvestPoolDelta: 0,
      dividendPoolDelta: 0,
      aiReserveDelta: 0,
      unrecoveredAiDelta: 0,
      notes: `Settled exit for ${partner.partnerName}: Redeemed ${exitCalc.units_redeemed.toFixed(4)}u @ ₹${exitCalc.nav_per_unit.toFixed(4)} NAV (MTM ₹${exitCalc.mtm_unit_value.toFixed(2)}, Principal Cap ₹${exitCalc.contributed_capital.toFixed(2)}) -> Paid ₹${exitCalc.settlement_amount.toFixed(2)}. Prior dividends ₹${exitCalc.cumulative_dividends_retained.toFixed(2)} retained.`.slice(
        0,
        500
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `partner_accounts/${partner.id}`);
  }
}

export async function updateFundSystemConfig(
  fundId: string,
  config: {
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
  }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'funds', fundId), {
      name: config.name.trim().slice(0, 100),
      liquidSymbol: config.liquidSymbol,
      dBase: r2(config.dBase),
      capMultiplier: r2(config.capMultiplier),
      dipTriggerPct: r2(config.dipTriggerPct),
      targetProfitPct: r2(config.targetProfitPct),
      deliverySttRate: r4(config.deliverySttRate),
      otherFrictionRate: r4(config.otherFrictionRate),
      stcgTaxRate: r4(config.stcgTaxRate),
      monthlyAiCost: r2(config.monthlyAiCost),
      splitReinvestPct: r2(config.splitReinvestPct),
      splitDividendPct: r2(config.splitDividendPct),
      splitAiReservePct: r2(config.splitAiReservePct),
      operatorCarryPct: r2(config.operatorCarryPct),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `funds/${fundId}`);
  }
}

export async function saveNewsAuditRun(params: {
  fundId: string;
  ownerId: string;
  auditDate: string;
  pickupTimeIst: string;
  triggeredBy: NewsAuditRun['triggeredBy'];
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
}): Promise<string> {
  const auditId = makeId('news');

  const safeItems = params.items.slice(0, 20).map((it, idx) => ({
    id: String(it.id || `item_${idx + 1}`).slice(0, 48),
    headline: String(it.headline || 'Market Update').slice(0, 220),
    sourceTitle: String(it.sourceTitle || 'Verified News Source').slice(0, 140),
    sourceUrl: String(it.sourceUrl || '').slice(0, 500),
    publishedTag: String(it.publishedTag || params.auditDate).slice(0, 60),
    whatWeRead: String(it.whatWeRead || '').slice(0, 500),
    whatWeUnderstood: String(it.whatWeUnderstood || '').slice(0, 500),
    howItHelpsModel: String(it.howItHelpsModel || '').slice(0, 500),
    impactAction: it.impactAction || 'NEUTRAL_WATCH',
    impactedThemes: Array.isArray(it.impactedThemes)
      ? it.impactedThemes.slice(0, 8).map((t) => String(t).slice(0, 50))
      : [],
    impactedSymbols: Array.isArray(it.impactedSymbols)
      ? it.impactedSymbols.slice(0, 10).map((s) => String(s).slice(0, 20))
      : [],
    confidence: it.confidence === 'HIGH' || it.confidence === 'LOW' ? it.confidence : 'MEDIUM',
  }));

  const safeGuidance = params.positionGuidance.slice(0, 40).map((g) => ({
    symbol: String(g.symbol || '').slice(0, 20),
    currentPnlPct: Number.isFinite(Number(g.currentPnlPct)) ? r2(Number(g.currentPnlPct)) : 0,
    newsSentiment:
      g.newsSentiment === 'BULLISH' || g.newsSentiment === 'BEARISH' ? g.newsSentiment : 'NEUTRAL',
    stretchAction: g.stretchAction || 'WAIT_TARGET',
    recommendedUpperTriggerPct:
      typeof g.recommendedUpperTriggerPct === 'number' && Number.isFinite(g.recommendedUpperTriggerPct)
        ? r2(g.recommendedUpperTriggerPct)
        : null,
    protectiveFloorPct:
      typeof g.protectiveFloorPct === 'number' && Number.isFinite(g.protectiveFloorPct)
        ? r2(g.protectiveFloorPct)
        : null,
    antiGreedNote: String(g.antiGreedNote || '').slice(0, 320),
    catalystSummary: String(g.catalystSummary || '').slice(0, 320),
  }));

  const safeQueries = params.searchQueries
    .slice(0, 30)
    .map((q) => String(q).trim().slice(0, 180))
    .filter(Boolean);

  const safeSources = params.groundingSources.slice(0, 30).map((s) => ({
    title: String(s.title || s.uri || 'Source').slice(0, 140),
    uri: String(s.uri || '').slice(0, 500),
  }));

  try {
    await setDoc(doc(db, 'news_audits', auditId), {
      fundId: params.fundId,
      ownerId: params.ownerId,
      auditDate: String(params.auditDate).slice(0, 30),
      pickupTimeIst: String(params.pickupTimeIst || '08:30').slice(0, 16),
      triggeredBy: params.triggeredBy,
      marketWindowLabel: String(params.marketWindowLabel || 'Pre-Market').slice(0, 120),
      marketRegimeHeadline: String(params.marketRegimeHeadline || 'Pre-Market News Audit').slice(0, 400),
      globalCuesSummary: String(params.globalCuesSummary || '').slice(0, 1000),
      indiaMacroSummary: String(params.indiaMacroSummary || '').slice(0, 1000),
      overallRiskStance: params.overallRiskStance,
      antiGreedPolicyNote: String(params.antiGreedPolicyNote || '').slice(0, 600),
      items: safeItems,
      positionGuidance: safeGuidance,
      searchQueries: safeQueries,
      groundingSources: safeSources,
      groundedClaimsCount: Math.max(0, Math.min(1000, Math.round(Number(params.groundedClaimsCount) || 0))),
      geminiModel: String(params.geminiModel || 'gemini-4-hydrogen').slice(0, 80),
      searchGrounded: Boolean(params.searchGrounded),
      evaluatedAtIso: String(params.evaluatedAtIso || new Date().toISOString()).slice(0, 40),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `news_audits/${auditId}`);
  }

  return auditId;
}

export interface SaveHoldingCommentaryItem {
  symbol: string;
  commentDate: string;
  briefingTimeIst: string;
  triggeredBy: HoldingCommentaryTrigger;
  themeLabel: string;
  openLotsCount: number;
  avgEntryPx: number;
  livePx: number;
  pnlPct: number;
  daysHeldMax: number;
  holdingVerdict: HoldingVerdict;
  rolling14dSummary: string;
  priorCommentsCount: number;
  dailyComment: string;
  whyHolding: string;
  expectedSellPlan: string;
  newsImpactNote: string;
  relatedNewsDate: string;
  geminiModel: string;
}

/**
 * Persists daily per-ETF AI holding commentaries into /holding_commentaries/{fundId}_{symbol}_{date}.
 * Updates same-day records in place (preserving createdAt) so each ETF keeps 1 clean record per day.
 */
export async function saveHoldingCommentariesBatch(params: {
  fundId: string;
  ownerId: string;
  items: SaveHoldingCommentaryItem[];
  existingIds: Set<string>;
}): Promise<string[]> {
  if (params.items.length === 0) return [];
  const savedIds: string[] = [];
  const validVerdicts = new Set<HoldingVerdict>([
    'HOLD_WAIT',
    'HOLD_DIP_OPPORTUNITY',
    'READY_INTRADAY_TRIGGER',
    'STRETCH_WITH_FLOOR',
    'SELL_NOW',
  ]);
  const validTriggers = new Set<HoldingCommentaryTrigger>([
    'MORNING_AUTO_0900',
    'MANUAL_BRIEFING',
    'POST_NEWS_CHAIN',
  ]);

  try {
    // Step 1: Canonicalize and deduplicate outgoing items by deterministic (fundId_symbol_YYYY-MM-DD) key
    const normalizedEntries: Array<{
      commentId: string;
      symbol: string;
      commentDate: string;
      safeMutable: Record<string, unknown>;
    }> = [];
    const seenKeys = new Set<string>();

    for (const raw of params.items) {
      const symbol = String(raw.symbol || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '')
        .slice(0, 20);
      const rawDate = String(raw.commentDate || getTodayIsoDate()).trim();
      const commentDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : getTodayIsoDate();
      if (!symbol || !commentDate) continue;

      const commentId = `${params.fundId}_${symbol}_${commentDate}`;
      if (commentId.length > 128 || seenKeys.has(commentId)) continue;
      seenKeys.add(commentId);

      const safeMutable = {
        briefingTimeIst: String(raw.briefingTimeIst || '09:00').trim().slice(0, 16) || '09:00',
        triggeredBy: validTriggers.has(raw.triggeredBy) ? raw.triggeredBy : 'MANUAL_BRIEFING',
        themeLabel: String(raw.themeLabel || 'ETF').trim().slice(0, 60) || 'ETF',
        openLotsCount: Math.max(0, Math.min(50, Math.round(Number(raw.openLotsCount) || 0))),
        avgEntryPx: Math.max(0.01, Math.min(10000000, r2(Number(raw.avgEntryPx) || 1))),
        livePx: Math.max(0.01, Math.min(10000000, r2(Number(raw.livePx) || 1))),
        pnlPct: Math.max(-100, Math.min(10000, r2(Number(raw.pnlPct) || 0))),
        daysHeldMax: Math.max(0, Math.min(5000, Math.round(Number(raw.daysHeldMax) || 0))),
        holdingVerdict: validVerdicts.has(raw.holdingVerdict) ? raw.holdingVerdict : 'HOLD_WAIT',
        rolling14dSummary:
          String(raw.rolling14dSummary || 'Day 1 tracking — baseline context recorded today.')
            .trim()
            .slice(0, 800) || 'Day 1 tracking — baseline context recorded today.',
        priorCommentsCount: Math.max(0, Math.min(14, Math.round(Number(raw.priorCommentsCount) || 0))),
        dailyComment:
          String(raw.dailyComment || 'Position monitored under ContextSix v1.4 target rules.')
            .trim()
            .slice(0, 800) || 'Position monitored under ContextSix v1.4 target rules.',
        whyHolding:
          String(raw.whyHolding || 'Working toward +6.0% target with trend and capital rules intact.')
            .trim()
            .slice(0, 400) || 'Working toward +6.0% target.',
        expectedSellPlan:
          String(raw.expectedSellPlan || 'Target +6.0% limit/GTT exit or protected stretch above +6.0%.')
            .trim()
            .slice(0, 400) || 'Target +6.0% exit.',
        newsImpactNote:
          String(raw.newsImpactNote || 'No adverse ETF-specific news flagged today.')
            .trim()
            .slice(0, 400) || 'No adverse ETF-specific news flagged today.',
        relatedNewsDate: String(raw.relatedNewsDate || '').trim().slice(0, 30),
        geminiModel: String(raw.geminiModel || 'gemini-4-hydrogen').trim().slice(0, 80) || 'gemini-4-hydrogen',
        updatedAt: serverTimestamp(),
      };

      normalizedEntries.push({ commentId, symbol, commentDate, safeMutable });
    }

    if (normalizedEntries.length === 0) return [];

    // Step 2: Live Firestore existence check for any key not already in local cache
    // Prevents multi-tab race conditions or cold-cache overwrites from violating createdAt immutability.
    const existsOnServer = new Set<string>(params.existingIds);
    const toProbe = normalizedEntries.filter((e) => !existsOnServer.has(e.commentId));
    if (toProbe.length > 0) {
      const snaps = await Promise.all(
        toProbe.map((e) => getDoc(doc(db, 'holding_commentaries', e.commentId)))
      );
      snaps.forEach((snap, idx) => {
        if (snap.exists()) {
          existsOnServer.add(toProbe[idx].commentId);
        }
      });
    }

    // Step 3: Atomic batch write (update existing same-day docs in place; create new day docs once)
    const batch = writeBatch(db);
    for (const entry of normalizedEntries) {
      const docRef = doc(db, 'holding_commentaries', entry.commentId);
      if (existsOnServer.has(entry.commentId)) {
        batch.update(docRef, entry.safeMutable);
      } else {
        batch.set(docRef, {
          fundId: params.fundId,
          ownerId: params.ownerId,
          symbol: entry.symbol,
          commentDate: entry.commentDate,
          ...entry.safeMutable,
          createdAt: serverTimestamp(),
        });
      }
      savedIds.push(entry.commentId);
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'holding_commentaries/batch');
  }

  return savedIds;
}
