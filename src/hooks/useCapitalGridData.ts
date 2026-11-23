import { useEffect, useState, useCallback } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  onSnapshot,
  query,
  where,
  type Timestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase.ts';
import type {
  EtfInstrument,
  EtfSignalRun,
  FundWorkspace,
  HoldingCommentary,
  NewsAuditRun,
  PartnerAccount,
  TranchePosition,
  TreasuryLedgerEntry,
} from '../types/capitalgrid.ts';

function tsToMs(ts: unknown): number {
  if (ts && typeof ts === 'object' && 'toMillis' in ts) {
    return (ts as Timestamp).toMillis();
  }
  return 0;
}

export function useCapitalGridData() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [funds, setFunds] = useState<FundWorkspace[]>([]);
  const [selectedFundId, setSelectedFundId] = useState<string | null>(null);
  const [fundsLoaded, setFundsLoaded] = useState(false);

  const [instruments, setInstruments] = useState<EtfInstrument[]>([]);
  const [signalRuns, setSignalRuns] = useState<EtfSignalRun[]>([]);
  const [positions, setPositions] = useState<TranchePosition[]>([]);
  const [ledger, setLedger] = useState<TreasuryLedgerEntry[]>([]);
  const [partners, setPartners] = useState<PartnerAccount[]>([]);
  const [newsAudits, setNewsAudits] = useState<NewsAuditRun[]>([]);
  const [holdingCommentaries, setHoldingCommentaries] = useState<HoldingCommentary[]>([]);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      if (!u) {
        setFunds([]);
        setSelectedFundId(null);
        setFundsLoaded(false);
        setInstruments([]);
        setSignalRuns([]);
        setPositions([]);
        setLedger([]);
        setPartners([]);
        setNewsAudits([]);
        setHoldingCommentaries([]);
      }
    });
    return () => unsub();
  }, []);

  // Subscribe to all 6 collections scoped strictly to ownerId == user.uid
  useEffect(() => {
    if (!authReady || !user) return;
    setFirestoreError(null);

    const uid = user.uid;

    const unsubFunds = onSnapshot(
      query(collection(db, 'funds'), where('ownerId', '==', uid)),
      (snap) => {
        const list: FundWorkspace[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId ?? uid),
            name: String(data.name ?? 'CapitalGrid-ETF Core Fund'),
            liquidSymbol: data.liquidSymbol === 'LIQUIDCASE' ? 'LIQUIDCASE' : 'LIQUIDBEES',
            dBase: Number(data.dBase ?? 4000),
            capMultiplier: Number(data.capMultiplier ?? 3),
            dipTriggerPct: Number(data.dipTriggerPct ?? 3),
            targetProfitPct: Number(data.targetProfitPct ?? 6),
            deliverySttRate: Number(data.deliverySttRate ?? 0.001),
            otherFrictionRate: Number(data.otherFrictionRate ?? 0.0005),
            stcgTaxRate: Number(data.stcgTaxRate ?? 0.2),
            monthlyAiCost: Number(data.monthlyAiCost ?? 2000),
            splitReinvestPct: Number(data.splitReinvestPct ?? 0.6),
            splitDividendPct: Number(data.splitDividendPct ?? 0.3),
            splitAiReservePct: Number(data.splitAiReservePct ?? 0.1),
            operatorCarryPct: Number(data.operatorCarryPct ?? 0.2),
            liquidBalance: Number(data.liquidBalance ?? 0),
            cashBalance: Number(data.cashBalance ?? 0),
            reinvestPool: Number(data.reinvestPool ?? 0),
            dividendPool: Number(data.dividendPool ?? 0),
            aiReservePool: Number(data.aiReservePool ?? 0),
            accruedTaxReserve: Number(data.accruedTaxReserve ?? 0),
            unrecoveredAiCost: Number(data.unrecoveredAiCost ?? 0),
            realizedNetProfit: Number(data.realizedNetProfit ?? 0),
            lastRunDate: String(data.lastRunDate ?? ''),
          };
        });
        setFunds(list);
        setSelectedFundId((prev) => {
          if (prev && list.some((f) => f.id === prev)) return prev;
          return list[0]?.id ?? null;
        });
        setFundsLoaded(true);
      },
      (err) => {
        setFirestoreError(err.message);
        handleFirestoreError(err, OperationType.LIST, 'funds');
      }
    );

    const unsubInstruments = onSnapshot(
      query(collection(db, 'etf_instruments'), where('ownerId', '==', uid)),
      (snap) => {
        const list: EtfInstrument[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              fundId: String(data.fundId ?? ''),
              ownerId: String(data.ownerId ?? uid),
              symbol: String(data.symbol ?? ''),
              name: String(data.name ?? ''),
              exchange: String(data.exchange ?? 'NSE'),
              category: String(data.category ?? 'Broad'),
              underlyingIndex: String(data.underlyingIndex ?? ''),
              isOverseas: Boolean(data.isOverseas),
              closePx: Number(data.closePx ?? 0),
              inavPx: Number(data.inavPx ?? 0),
              rsi2: Number(data.rsi2 ?? 50),
              sma200: Number(data.sma200 ?? 0),
              activeFlag: Boolean(data.activeFlag ?? true),
            };
          })
          .sort((a, b) => a.symbol.localeCompare(b.symbol));
        setInstruments(list);
      },
      (err) => {
        setFirestoreError(err.message);
        handleFirestoreError(err, OperationType.LIST, 'etf_instruments');
      }
    );

    const unsubRuns = onSnapshot(
      query(collection(db, 'etf_signal_runs'), where('ownerId', '==', uid)),
      (snap) => {
        const list: EtfSignalRun[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              fundId: String(data.fundId ?? ''),
              ownerId: String(data.ownerId ?? uid),
              runDate: String(data.runDate ?? ''),
              macroRegimeHeadline: String(data.macroRegimeHeadline ?? ''),
              geminiModel: String(data.geminiModel ?? ''),
              rankedEtfs: Array.isArray(data.rankedEtfs) ? data.rankedEtfs : [],
              groundingSources: Array.isArray(data.groundingSources) ? data.groundingSources : [],
              auditReport:
                data.auditReport && typeof data.auditReport === 'object'
                  ? (data.auditReport as EtfSignalRun['auditReport'])
                  : undefined,
              createdAtMs: tsToMs(data.createdAt),
            };
          })
          .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
        setSignalRuns(list);
      },
      (err) => {
        setFirestoreError(err.message);
        handleFirestoreError(err, OperationType.LIST, 'etf_signal_runs');
      }
    );

    const unsubPositions = onSnapshot(
      query(collection(db, 'tranche_positions'), where('ownerId', '==', uid)),
      (snap) => {
        const list: TranchePosition[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              fundId: String(data.fundId ?? ''),
              ownerId: String(data.ownerId ?? uid),
              symbol: String(data.symbol ?? ''),
              trancheNumber: Number(data.trancheNumber ?? 1),
              allocationRule: data.allocationRule ?? 'P2_TOP5_NEW',
              status: data.status === 'CLOSED_6PCT' ? ('CLOSED_6PCT' as const) : ('OPEN' as const),
              entryDate: String(data.entryDate ?? ''),
              entryPx: Number(data.entryPx ?? 0),
              units: Number(data.units ?? 0),
              investedAmt: Number(data.investedAmt ?? 0),
              target6pctPx: Number(data.target6pctPx ?? 0),
              exitDate: data.exitDate ? String(data.exitDate) : undefined,
              exitPx: typeof data.exitPx === 'number' ? data.exitPx : undefined,
              exitVal: typeof data.exitVal === 'number' ? data.exitVal : undefined,
              grossPnl: typeof data.grossPnl === 'number' ? data.grossPnl : undefined,
              txFriction: typeof data.txFriction === 'number' ? data.txFriction : undefined,
              estStcgTax: typeof data.estStcgTax === 'number' ? data.estStcgTax : undefined,
              netPnlPostTax: typeof data.netPnlPostTax === 'number' ? data.netPnlPostTax : undefined,
              createdAtMs: tsToMs(data.createdAt),
            };
          })
          .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
        setPositions(list);
      },
      (err) => {
        setFirestoreError(err.message);
        handleFirestoreError(err, OperationType.LIST, 'tranche_positions');
      }
    );

    const unsubLedger = onSnapshot(
      query(collection(db, 'treasury_ledger'), where('ownerId', '==', uid)),
      (snap) => {
        const list: TreasuryLedgerEntry[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              fundId: String(data.fundId ?? ''),
              ownerId: String(data.ownerId ?? uid),
              entryDate: String(data.entryDate ?? ''),
              eventType: data.eventType ?? 'INITIAL_CAPITAL',
              referenceId: String(data.referenceId ?? ''),
              symbol: String(data.symbol ?? ''),
              cashDelta: Number(data.cashDelta ?? 0),
              liquidEtfDelta: Number(data.liquidEtfDelta ?? 0),
              reinvestPoolDelta: Number(data.reinvestPoolDelta ?? 0),
              dividendPoolDelta: Number(data.dividendPoolDelta ?? 0),
              aiReserveDelta: Number(data.aiReserveDelta ?? 0),
              unrecoveredAiDelta: Number(data.unrecoveredAiDelta ?? 0),
              notes: String(data.notes ?? ''),
              createdAtMs: tsToMs(data.createdAt),
            };
          })
          .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
        setLedger(list);
      },
      (err) => {
        setFirestoreError(err.message);
        handleFirestoreError(err, OperationType.LIST, 'treasury_ledger');
      }
    );

    const unsubPartners = onSnapshot(
      query(collection(db, 'partner_accounts'), where('ownerId', '==', uid)),
      (snap) => {
        const list: PartnerAccount[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              fundId: String(data.fundId ?? ''),
              ownerId: String(data.ownerId ?? uid),
              partnerName: String(data.partnerName ?? ''),
              role: data.role ?? 'CO_INVESTOR',
              contributedCapital: Number(data.contributedCapital ?? 0),
              unitsHeld: Number(data.unitsHeld ?? 0),
              entryNavPerUnit: Number(data.entryNavPerUnit ?? 100),
              cumulativeDividendsPaid: Number(data.cumulativeDividendsPaid ?? 0),
              activeFlag: Boolean(data.activeFlag ?? true),
              exitedAt: data.exitedAt ? String(data.exitedAt) : undefined,
              settlementPaid: typeof data.settlementPaid === 'number' ? data.settlementPaid : undefined,
            };
          })
          .sort((a, b) => {
            if (a.activeFlag !== b.activeFlag) return a.activeFlag ? -1 : 1;
            return b.unitsHeld - a.unitsHeld;
          });
        setPartners(list);
      },
      (err) => {
        setFirestoreError(err.message);
        handleFirestoreError(err, OperationType.LIST, 'partner_accounts');
      }
    );

    const unsubNewsAudits = onSnapshot(
      query(collection(db, 'news_audits'), where('ownerId', '==', uid)),
      (snap) => {
        const list: NewsAuditRun[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              fundId: String(data.fundId ?? ''),
              ownerId: String(data.ownerId ?? uid),
              auditDate: String(data.auditDate ?? ''),
              pickupTimeIst: String(data.pickupTimeIst ?? '08:30'),
              triggeredBy: data.triggeredBy ?? 'MANUAL_PREMARKET',
              marketWindowLabel: String(data.marketWindowLabel ?? ''),
              marketRegimeHeadline: String(data.marketRegimeHeadline ?? ''),
              globalCuesSummary: String(data.globalCuesSummary ?? ''),
              indiaMacroSummary: String(data.indiaMacroSummary ?? ''),
              overallRiskStance: data.overallRiskStance ?? 'SELECTIVE',
              antiGreedPolicyNote: String(data.antiGreedPolicyNote ?? ''),
              items: Array.isArray(data.items) ? data.items : [],
              positionGuidance: Array.isArray(data.positionGuidance) ? data.positionGuidance : [],
              searchQueries: Array.isArray(data.searchQueries) ? data.searchQueries : [],
              groundingSources: Array.isArray(data.groundingSources) ? data.groundingSources : [],
              groundedClaimsCount: Number(data.groundedClaimsCount ?? 0),
              geminiModel: String(data.geminiModel ?? ''),
              searchGrounded: Boolean(data.searchGrounded),
              evaluatedAtIso: String(data.evaluatedAtIso ?? ''),
              createdAtMs: tsToMs(data.createdAt),
            };
          })
          .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
        setNewsAudits(list);
      },
      (err) => {
        setFirestoreError(err.message);
        handleFirestoreError(err, OperationType.LIST, 'news_audits');
      }
    );

    const unsubCommentaries = onSnapshot(
      query(collection(db, 'holding_commentaries'), where('ownerId', '==', uid)),
      (snap) => {
        const list: HoldingCommentary[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              fundId: String(data.fundId ?? ''),
              ownerId: String(data.ownerId ?? uid),
              symbol: String(data.symbol ?? ''),
              commentDate: String(data.commentDate ?? ''),
              briefingTimeIst: String(data.briefingTimeIst ?? '09:00'),
              triggeredBy: data.triggeredBy ?? 'MANUAL_BRIEFING',
              themeLabel: String(data.themeLabel ?? 'ETF'),
              openLotsCount: Number(data.openLotsCount ?? 1),
              avgEntryPx: Number(data.avgEntryPx ?? 0),
              livePx: Number(data.livePx ?? 0),
              pnlPct: Number(data.pnlPct ?? 0),
              daysHeldMax: Number(data.daysHeldMax ?? 0),
              holdingVerdict: data.holdingVerdict ?? 'HOLD_WAIT',
              rolling14dSummary: String(data.rolling14dSummary ?? ''),
              priorCommentsCount: Number(data.priorCommentsCount ?? 0),
              dailyComment: String(data.dailyComment ?? ''),
              whyHolding: String(data.whyHolding ?? ''),
              expectedSellPlan: String(data.expectedSellPlan ?? ''),
              newsImpactNote: String(data.newsImpactNote ?? ''),
              relatedNewsDate: String(data.relatedNewsDate ?? ''),
              geminiModel: String(data.geminiModel ?? ''),
              createdAtMs: tsToMs(data.createdAt),
              updatedAtMs: tsToMs(data.updatedAt),
            };
          })
          .sort((a, b) => {
            if (b.commentDate !== a.commentDate) return b.commentDate.localeCompare(a.commentDate);
            return (b.updatedAtMs ?? b.createdAtMs ?? 0) - (a.updatedAtMs ?? a.createdAtMs ?? 0);
          });
        setHoldingCommentaries(list);
      },
      (err) => {
        setFirestoreError(err.message);
        handleFirestoreError(err, OperationType.LIST, 'holding_commentaries');
      }
    );

    return () => {
      unsubFunds();
      unsubInstruments();
      unsubRuns();
      unsubPositions();
      unsubLedger();
      unsubPartners();
      unsubNewsAudits();
      unsubCommentaries();
    };
  }, [authReady, user]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    }
  }, []);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
  }, []);

  const activeFund = funds.find((f) => f.id === selectedFundId) ?? funds[0] ?? null;
  const activeFundId = activeFund?.id ?? null;

  return {
    user,
    authReady,
    authError,
    firestoreError,
    fundsLoaded,
    fund: activeFund,
    funds,
    setSelectedFundId,
    instruments: instruments.filter((i) => i.fundId === activeFundId),
    signalRuns: signalRuns.filter((r) => r.fundId === activeFundId),
    positions: positions.filter((p) => p.fundId === activeFundId),
    ledger: ledger.filter((l) => l.fundId === activeFundId),
    partners: partners.filter((p) => p.fundId === activeFundId),
    newsAudits: newsAudits.filter((n) => n.fundId === activeFundId),
    holdingCommentaries: holdingCommentaries.filter((c) => c.fundId === activeFundId),
    signInWithGoogle,
    signOutUser,
  };
}
