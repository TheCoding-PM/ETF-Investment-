import React, { useMemo, useState } from 'react';
import { Calculator, Download } from 'lucide-react';
import {
  calculateAiCostDeduction,
  calculateDividendDistribution,
  formatINR,
} from '../lib/math.ts';
import type {
  ExitSettlementResult,
  FundWorkspace,
  LedgerEventType,
  PartnerAccount,
  TreasuryLedgerEntry,
} from '../types/capitalgrid.ts';

interface Props {
  fund: FundWorkspace;
  ledger: TreasuryLedgerEntry[];
  partners: PartnerAccount[];
  busyAction: string | null;
  onDeductAiCost: (customAmount?: number) => Promise<void>;
  onCompoundReinvest: () => Promise<void>;
  onDistributeDividends: () => Promise<void>;
}

const EVENT_FILTERS: Array<{ label: string; value: 'ALL' | LedgerEventType }> = [
  { label: 'All Events', value: 'ALL' },
  { label: 'Buys', value: 'BUY_ETF' },
  { label: 'Exits', value: 'EXIT_6PCT' },
  { label: 'AI Costs', value: 'AI_SUBSCRIPTION' },
  { label: 'Dividends', value: 'DIVIDEND_PAYOUT' },
  { label: 'Subscriptions', value: 'INVESTOR_SUBSCRIPTION' },
  { label: 'Partner Exits', value: 'INVESTOR_EXIT' },
];

export const LedgerView: React.FC<Props> = ({
  fund,
  ledger,
  partners,
  busyAction,
  onDeductAiCost,
  onCompoundReinvest,
  onDistributeDividends,
}) => {
  const [eventFilter, setEventFilter] = useState<'ALL' | LedgerEventType>('ALL');
  const [simBuyCost, setSimBuyCost] = useState<string>('100000');
  const [simExitVal, setSimExitVal] = useState<string>('106000');
  const [simUnrecAi, setSimUnrecAi] = useState<string>('2000');
  const [simResult, setSimResult] = useState<ExitSettlementResult | null>(null);
  const [simLoading, setSimLoading] = useState(false);

  const aiPreview = useMemo(
    () =>
      calculateAiCostDeduction({
        monthly_cost: fund.monthlyAiCost,
        ai_reserve_pool: fund.aiReservePool,
        reinvest_pool: fund.reinvestPool,
        current_unrecovered_ai_cost: fund.unrecoveredAiCost,
      }),
    [fund]
  );

  const dividendLines = useMemo(
    () =>
      calculateDividendDistribution({
        dividendPool: fund.dividendPool,
        operatorCarryPct: fund.operatorCarryPct,
        partners,
      }),
    [fund.dividendPool, fund.operatorCarryPct, partners]
  );

  const filteredLedger = useMemo(() => {
    if (eventFilter === 'ALL') return ledger;
    return ledger.filter((e) => e.eventType === eventFilter);
  }, [ledger, eventFilter]);

  const runWaterfallVerifier = async (e: React.FormEvent) => {
    e.preventDefault();
    setSimLoading(true);
    try {
      const resp = await fetch('/api/v1/ledger/settle-exit-6pct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'SIM_VERIFY',
          buy_cost: Number(simBuyCost),
          exit_val: Number(simExitVal),
          stt_rate: fund.deliverySttRate,
          other_fee_rate: fund.otherFrictionRate,
          stcg_rate: fund.stcgTaxRate,
          unrecovered_ai_cost: Number(simUnrecAi) || 0,
          split_reinvest_pct: fund.splitReinvestPct,
          split_dividend_pct: fund.splitDividendPct,
          split_ai_reserve_pct: fund.splitAiReservePct,
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as ExitSettlementResult;
        setSimResult(data);
      }
    } finally {
      setSimLoading(false);
    }
  };

  const exportCsv = () => {
    const headers = [
      'Date',
      'Event',
      'Symbol',
      'Reference',
      'LiquidDelta',
      'ReinvestDelta',
      'DividendDelta',
      'AiReserveDelta',
      'UnrecoveredAiDelta',
      'Notes',
    ];
    const csvRows = [
      headers.join(','),
      ...filteredLedger.map((r) =>
        [
          r.entryDate,
          r.eventType,
          r.symbol,
          r.referenceId,
          r.liquidEtfDelta,
          r.reinvestPoolDelta,
          r.dividendPoolDelta,
          r.aiReserveDelta,
          r.unrecoveredAiDelta,
          `"${r.notes.replace(/"/g, '""')}"`,
        ].join(',')
      ),
    ];
    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `capitalgrid-ledger-${fund.lastRunDate || 'export'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Treasury Actions Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Monthly AI Cost Deduction */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
          <div>
            <div className="text-xs font-medium text-slate-500">
              AI Research Subscription Cost
            </div>
            <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">
              {formatINR(fund.monthlyAiCost)} / mo
            </div>
            <div className="mt-3 space-y-1 text-xs text-slate-600 font-mono tabular-nums">
              <div>AI Reserve Available: {formatINR(fund.aiReservePool)}</div>
              <div>Unrecovered Shortfall: {formatINR(fund.unrecoveredAiCost)}</div>
              <div className="pt-1 text-slate-500 font-sans">
                Next draw: {formatINR(aiPreview.from_ai_reserve)} reserve +{' '}
                {formatINR(aiPreview.from_reinvest_pool)} reinvest · Shortfall{' '}
                {formatINR(aiPreview.unrecovered_ai_delta)} (never erodes principal).
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void onDeductAiCost()}
            className="mt-4 w-full px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50 transition-colors"
          >
            {busyAction === 'ai-cost'
              ? 'Recording AI Deduction...'
              : `Deduct Monthly AI Cost (${formatINR(fund.monthlyAiCost, 0)})`}
          </button>
        </div>

        {/* 60% Reinvestment Compounding */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
          <div>
            <div className="text-xs font-medium text-slate-500">
              60% Reinvestment / Compounding Pool
            </div>
            <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">
              {formatINR(fund.reinvestPool)}
            </div>
            <div className="mt-3 space-y-1 text-xs text-slate-600 font-mono tabular-nums">
              <div>Current D_base: {formatINR(fund.dBase)}</div>
              <div>
                Projected Step-Up (÷25): +{formatINR(fund.reinvestPool / 25)}
              </div>
              <div className="pt-1 text-slate-500 font-sans">
                Stepping up D_base raises Cap_3x ({fund.capMultiplier.toFixed(1)}×) organically from closed realized gains.
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={busyAction !== null || fund.reinvestPool <= 0}
            onClick={() => void onCompoundReinvest()}
            className="mt-4 w-full px-4 py-2 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md disabled:opacity-50 transition-colors"
          >
            {busyAction === 'compound' ? 'Compounding...' : 'Compound Pool into D_base'}
          </button>
        </div>

        {/* 30% Dividend Distribution */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
          <div>
            <div className="text-xs font-medium text-slate-500">
              30% Partner Cash Dividend Pool
            </div>
            <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-emerald-700">
              {formatINR(fund.dividendPool)}
            </div>
            <div className="mt-3 space-y-1 text-xs text-slate-600">
              {dividendLines.length === 0 ? (
                <p className="text-slate-500">
                  Dividends accrue strictly from closed realized post-tax profits after AI cost recovery.
                </p>
              ) : (
                dividendLines.map((line) => (
                  <div key={line.partnerId} className="flex justify-between font-mono tabular-nums">
                    <span>
                      {line.partnerName}
                      {line.carryShare > 0 ? ' (+carry)' : ''}
                    </span>
                    <span className="font-medium text-slate-900">{formatINR(line.totalPayout)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={busyAction !== null || fund.dividendPool <= 0}
            onClick={() => void onDistributeDividends()}
            className="mt-4 w-full px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md disabled:opacity-50 transition-colors"
          >
            {busyAction === 'dividends' ? 'Distributing...' : 'Distribute Realized Dividends'}
          </button>
        </div>
      </div>

      {/* Interactive +6.0% Exit Waterfall Verifier (API Route /api/v1/ledger/settle-exit-6pct) */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Exit Waterfall &amp; 60/30/10 Calculator
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Verifies exact server math via POST /api/v1/ledger/settle-exit-6pct (pre-filled with ₹1,00,000 → ₹1,06,000 benchmark)
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => void runWaterfallVerifier(e)}
          className="mt-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Buy Cost (₹)</label>
            <input
              type="number"
              step="0.01"
              value={simBuyCost}
              onChange={(e) => setSimBuyCost(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Exit Value (₹)</label>
            <input
              type="number"
              step="0.01"
              value={simExitVal}
              onChange={(e) => setSimExitVal(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">AI Cost Deduction (₹)</label>
            <input
              type="number"
              step="0.01"
              value={simUnrecAi}
              onChange={(e) => setSimUnrecAi(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
            />
          </div>
          <button
            type="submit"
            disabled={simLoading}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50"
          >
            <Calculator className="w-3.5 h-3.5" />
            {simLoading ? 'Calculating...' : 'Run Waterfall Check'}
          </button>
        </form>

        {simResult && (
          <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 text-xs font-mono tabular-nums">
            <div>
              <div className="text-slate-500 font-sans">Gross P&amp;L</div>
              <div className="font-semibold text-slate-900 mt-0.5">{formatINR(simResult.gross_pnl)}</div>
            </div>
            <div>
              <div className="text-slate-500 font-sans">Friction (0.15%)</div>
              <div className="font-semibold text-slate-900 mt-0.5">{formatINR(simResult.tx_friction)}</div>
            </div>
            <div>
              <div className="text-slate-500 font-sans">STCG (20%)</div>
              <div className="font-semibold text-slate-900 mt-0.5">{formatINR(simResult.est_stcg_tax)}</div>
            </div>
            <div>
              <div className="text-slate-500 font-sans">Net Post-Tax</div>
              <div className="font-semibold text-emerald-700 mt-0.5">{formatINR(simResult.net_post_tax)}</div>
            </div>
            <div>
              <div className="text-slate-500 font-sans">Distributable</div>
              <div className="font-semibold text-slate-900 mt-0.5">{formatINR(simResult.distributable_net)}</div>
            </div>
            <div>
              <div className="text-slate-500 font-sans">60% Reinvest</div>
              <div className="font-semibold text-slate-900 mt-0.5">{formatINR(simResult.split_60_reinvest)}</div>
            </div>
            <div>
              <div className="text-slate-500 font-sans">30% Dividend</div>
              <div className="font-semibold text-emerald-700 mt-0.5">{formatINR(simResult.split_30_dividend)}</div>
            </div>
            <div>
              <div className="text-slate-500 font-sans">10% AI Reserve</div>
              <div className="font-semibold text-slate-900 mt-0.5">{formatINR(simResult.split_10_ai_reserve)}</div>
            </div>
          </div>
        )}
      </div>

      {/* Persistent Treasury Ledger Audit Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Persistent Treasury Ledger ({filteredLedger.length} entries)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Append-only accounting log stored in Firestore
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
              {EVENT_FILTERS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => setEventFilter(f.value)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    eventFilter === f.value
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={exportCsv}
              disabled={filteredLedger.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        {filteredLedger.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            No matching ledger records found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Event</th>
                  <th className="py-2.5 px-4">Symbol</th>
                  <th className="py-2.5 px-4 text-right">Liquid Δ</th>
                  <th className="py-2.5 px-4 text-right">Reinvest Δ</th>
                  <th className="py-2.5 px-4 text-right">Dividend Δ</th>
                  <th className="py-2.5 px-4 text-right">AI Res Δ</th>
                  <th className="py-2.5 px-4 text-right">Unrec AI Δ</th>
                  <th className="py-2.5 px-4">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredLedger.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {entry.entryDate}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                      {entry.eventType}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                      {entry.symbol}
                    </td>
                    <td
                      className={`py-2.5 px-4 font-mono tabular-nums text-right whitespace-nowrap ${
                        entry.liquidEtfDelta > 0
                          ? 'text-emerald-700 font-medium'
                          : entry.liquidEtfDelta < 0
                          ? 'text-red-700 font-medium'
                          : 'text-slate-400'
                      }`}
                    >
                      {entry.liquidEtfDelta !== 0
                        ? `${entry.liquidEtfDelta > 0 ? '+' : ''}${formatINR(entry.liquidEtfDelta)}`
                        : '—'}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right whitespace-nowrap text-slate-700">
                      {entry.reinvestPoolDelta !== 0
                        ? `${entry.reinvestPoolDelta > 0 ? '+' : ''}${formatINR(entry.reinvestPoolDelta)}`
                        : '—'}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right whitespace-nowrap text-slate-700">
                      {entry.dividendPoolDelta !== 0
                        ? `${entry.dividendPoolDelta > 0 ? '+' : ''}${formatINR(entry.dividendPoolDelta)}`
                        : '—'}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right whitespace-nowrap text-slate-700">
                      {entry.aiReserveDelta !== 0
                        ? `${entry.aiReserveDelta > 0 ? '+' : ''}${formatINR(entry.aiReserveDelta)}`
                        : '—'}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right whitespace-nowrap text-amber-700">
                      {entry.unrecoveredAiDelta !== 0
                        ? `${entry.unrecoveredAiDelta > 0 ? '+' : ''}${formatINR(entry.unrecoveredAiDelta)}`
                        : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 max-w-sm">
                      {entry.notes}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
