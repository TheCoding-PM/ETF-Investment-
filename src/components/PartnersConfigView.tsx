import React, { useEffect, useMemo, useState } from 'react';
import { UserPlus, LogOut, Save } from 'lucide-react';
import {
  calculatePartnerExit,
  calculatePartnerSubscription,
  formatINR,
  formatPct,
  formatUnits,
  r2,
} from '../lib/math.ts';
import type {
  FundMetrics,
  FundWorkspace,
  LiquidSymbol,
  PartnerAccount,
  PartnerRole,
} from '../types/capitalgrid.ts';

interface Props {
  fund: FundWorkspace;
  metrics: FundMetrics;
  partners: PartnerAccount[];
  busyAction: string | null;
  onSubscribePartner: (name: string, role: PartnerRole, capital: number) => Promise<void>;
  onSettlePartnerExit: (partner: PartnerAccount) => Promise<void>;
  onUpdateConfig: (config: {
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
  }) => Promise<void>;
}

export const PartnersConfigView: React.FC<Props> = ({
  fund,
  metrics,
  partners,
  busyAction,
  onSubscribePartner,
  onSettlePartnerExit,
  onUpdateConfig,
}) => {
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<PartnerRole>('CO_INVESTOR');
  const [newCapital, setNewCapital] = useState('200000');
  const [confirmExitPartner, setConfirmExitPartner] = useState<PartnerAccount | null>(null);

  const [cfgName, setCfgName] = useState(fund.name);
  const [cfgLiquid, setCfgLiquid] = useState<LiquidSymbol>(fund.liquidSymbol);
  const [cfgDBase, setCfgDBase] = useState(String(fund.dBase));
  const [cfgCapMult, setCfgCapMult] = useState(String(fund.capMultiplier));
  const [cfgDip, setCfgDip] = useState(String(fund.dipTriggerPct));
  const [cfgTarget, setCfgTarget] = useState(String(fund.targetProfitPct));
  const [cfgAiCost, setCfgAiCost] = useState(String(fund.monthlyAiCost));
  const [cfgCarry, setCfgCarry] = useState(String(Math.round(fund.operatorCarryPct * 100)));

  useEffect(() => {
    setCfgName(fund.name);
    setCfgLiquid(fund.liquidSymbol);
    setCfgDBase(String(fund.dBase));
    setCfgCapMult(String(fund.capMultiplier));
    setCfgDip(String(fund.dipTriggerPct));
    setCfgTarget(String(fund.targetProfitPct));
    setCfgAiCost(String(fund.monthlyAiCost));
    setCfgCarry(String(Math.round(fund.operatorCarryPct * 100)));
  }, [
    fund.name,
    fund.liquidSymbol,
    fund.dBase,
    fund.capMultiplier,
    fund.dipTriggerPct,
    fund.targetProfitPct,
    fund.monthlyAiCost,
    fund.operatorCarryPct,
  ]);

  const subPreview = useMemo(() => {
    const cap = Number(newCapital);
    if (!Number.isFinite(cap) || cap <= 0) return null;
    return calculatePartnerSubscription({
      partner_name: newName || 'New Partner',
      capital_added: cap,
      current_fund_nav: metrics.fundNav,
      current_total_units: metrics.totalActiveUnits,
    });
  }, [newName, newCapital, metrics.fundNav, metrics.totalActiveUnits]);

  const exitPreview = useMemo(() => {
    if (!confirmExitPartner) return null;
    return calculatePartnerExit({
      partner_name: confirmExitPartner.partnerName,
      contributed_capital: confirmExitPartner.contributedCapital,
      units_held: confirmExitPartner.unitsHeld,
      cumulative_dividends_paid: confirmExitPartner.cumulativeDividendsPaid,
      nav_per_unit: metrics.navPerUnit,
      available_liquid_balance: fund.liquidBalance,
    });
  }, [confirmExitPartner, metrics.navPerUnit, fund.liquidBalance]);

  const handleSubscribeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cap = Number(newCapital);
    if (!newName.trim() || !Number.isFinite(cap) || cap <= 0) return;
    await onSubscribePartner(newName.trim(), newRole, cap);
    setNewName('');
    setNewCapital('50000');
  };

  const handleConfigSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpdateConfig({
      name: cfgName.trim() || fund.name,
      liquidSymbol: cfgLiquid,
      dBase: Math.max(100, Number(cfgDBase) || fund.dBase),
      capMultiplier: Math.max(1, Number(cfgCapMult) || fund.capMultiplier),
      dipTriggerPct: Math.max(0.5, Number(cfgDip) || fund.dipTriggerPct),
      targetProfitPct: Math.max(1, Number(cfgTarget) || fund.targetProfitPct),
      deliverySttRate: fund.deliverySttRate,
      otherFrictionRate: fund.otherFrictionRate,
      stcgTaxRate: fund.stcgTaxRate,
      monthlyAiCost: Math.max(0, Number(cfgAiCost) || 0),
      splitReinvestPct: fund.splitReinvestPct,
      splitDividendPct: fund.splitDividendPct,
      splitAiReservePct: fund.splitAiReservePct,
      operatorCarryPct: Math.max(0, Math.min(0.5, (Number(cfgCarry) || 20) / 100)),
    });
  };

  return (
    <div className="space-y-6">
      {/* Unitized NAV Cap Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Partner Unitized NAV Cap Table
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Fund NAV {formatINR(metrics.fundNav)} · {formatUnits(metrics.totalActiveUnits)} Active Units · Current NAV/Unit{' '}
              <span className="font-mono font-medium text-slate-800">{formatINR(metrics.navPerUnit, 4)}</span>
            </p>
          </div>
          <div className="text-xs text-slate-500 font-mono">
            Operator Carry: {(fund.operatorCarryPct * 100).toFixed(0)}% (50-50 Founders when Co-Investors active)
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Partner / Role</th>
                <th className="py-2.5 px-4 text-right">Principal</th>
                <th className="py-2.5 px-4 text-right">Units Held</th>
                <th className="py-2.5 px-4 text-right">Entry NAV</th>
                <th className="py-2.5 px-4 text-right">Ownership</th>
                <th className="py-2.5 px-4 text-right">MTM Value</th>
                <th className="py-2.5 px-4 text-right">Dividends Paid</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {partners.map((p) => {
                const ownershipPct =
                  p.activeFlag && metrics.totalActiveUnits > 0
                    ? (p.unitsHeld / metrics.totalActiveUnits) * 100
                    : 0;
                const mtmVal = p.activeFlag ? r2(p.unitsHeld * metrics.navPerUnit) : 0;

                return (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{p.partnerName}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {p.role} · {p.activeFlag ? 'Active' : `Exited ${p.exitedAt ?? ''}`}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                      {formatINR(p.contributedCapital)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                      {formatUnits(p.unitsHeld)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {formatINR(p.entryNavPerUnit, 4)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                      {p.activeFlag ? formatPct(ownershipPct) : '0.00%'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      {p.activeFlag
                        ? formatINR(mtmVal)
                        : `Settled ${formatINR(p.settlementPaid ?? 0)}`}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 font-medium">
                      {formatINR(p.cumulativeDividendsPaid)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {p.activeFlag ? (
                        <button
                          type="button"
                          onClick={() => setConfirmExitPartner(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-md transition-colors"
                        >
                          <LogOut className="w-3 h-3" />
                          Settle Exit
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">Redeemed</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Partner Exit Settlement Panel (when triggered) */}
      {confirmExitPartner && exitPreview && (
        <div className="bg-white border border-red-200 rounded-lg p-5 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Confirm Partner Exit — {confirmExitPartner.partnerName}
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Settlement formula: <span className="font-mono">min(contributed_capital, round(units_held × NAV_per_unit, 2))</span>. Prior profit-funded dividends remain with the partner.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setConfirmExitPartner(null)}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 pt-3 border-t border-slate-100 text-xs font-mono tabular-nums">
            <div>
              <div className="text-slate-500 font-sans">Original Principal</div>
              <div className="font-semibold text-slate-900 mt-0.5">
                {formatINR(exitPreview.contributed_capital)}
              </div>
            </div>
            <div>
              <div className="text-slate-500 font-sans">MTM Unit Value</div>
              <div className="font-semibold text-slate-900 mt-0.5">
                {formatINR(exitPreview.mtm_unit_value)}
              </div>
            </div>
            <div>
              <div className="text-slate-500 font-sans">Exit Settlement Due</div>
              <div className="font-semibold text-red-700 mt-0.5">
                {formatINR(exitPreview.settlement_amount)}
              </div>
            </div>
            <div>
              <div className="text-slate-500 font-sans">Prior Dividends Kept</div>
              <div className="font-semibold text-emerald-700 mt-0.5">
                {formatINR(exitPreview.cumulative_dividends_retained)}
              </div>
            </div>
            <div>
              <div className="text-slate-500 font-sans">Lifetime Cash Total</div>
              <div className="font-semibold text-slate-900 mt-0.5">
                {formatINR(exitPreview.total_cash_received_lifetime)}
              </div>
            </div>
          </div>

          {!exitPreview.sufficient_liquidity && (
            <p className="text-xs font-medium text-red-700">
              Available liquid balance ({formatINR(fund.liquidBalance)}) is lower than required settlement ({formatINR(exitPreview.settlement_amount)}). Close open tranches or top up liquidity first.
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmExitPartner(null)}
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busyAction !== null || !exitPreview.sufficient_liquidity}
              onClick={async () => {
                await onSettlePartnerExit(confirmExitPartner);
                setConfirmExitPartner(null);
              }}
              className="px-4 py-2 text-xs font-semibold text-white bg-red-700 rounded-md hover:bg-red-800 disabled:opacity-50"
            >
              {busyAction === 'partner-exit'
                ? 'Settling Exit...'
                : `Confirm Exit & Pay ${formatINR(exitPreview.settlement_amount)}`}
            </button>
          </div>
        </div>
      )}

      {/* Bottom 2-Column Split: Onboard Subscription + System Config */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Onboard Partner Subscription */}
        <form
          onSubmit={(e) => void handleSubscribeSubmit(e)}
          className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="pb-3 border-b border-slate-100">
              <h3 className="text-sm font-semibold text-slate-900">
                Onboard Partner Subscription (Non-Dilutive NAV)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Issues new units strictly at current NAV/unit ({formatINR(metrics.navPerUnit, 4)})
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Partner Name
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Rohan Mehta"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Partner Role
                </label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as PartnerRole)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md bg-white"
                >
                  <option value="CO_INVESTOR">CO_INVESTOR</option>
                  <option value="FOUNDER_CAPITAL">FOUNDER_CAPITAL</option>
                  <option value="FOUNDER_BRAIN">FOUNDER_BRAIN</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Capital Added (₹)
              </label>
              <input
                type="number"
                min="1000"
                step="100"
                value={newCapital}
                onChange={(e) => setNewCapital(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
                required
              />
            </div>

            {subPreview && (
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md grid grid-cols-2 gap-3 text-xs font-mono tabular-nums">
                <div>
                  <span className="text-slate-500 font-sans block">New Units Issued</span>
                  <span className="font-semibold text-slate-900">
                    {formatUnits(subPreview.units_issued)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 font-sans block">Post-Entry Ownership</span>
                  <span className="font-semibold text-slate-900">
                    {formatPct(subPreview.new_ownership_pct)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 font-sans block">Post Fund NAV</span>
                  <span className="font-semibold text-slate-900">
                    {formatINR(subPreview.post_fund_nav)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 font-sans block">Post Total Units</span>
                  <span className="font-semibold text-slate-900">
                    {formatUnits(subPreview.post_total_units)}
                  </span>
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={busyAction !== null || !newName.trim()}
            className="mt-5 w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50 transition-colors"
          >
            <UserPlus className="w-3.5 h-3.5" />
            {busyAction === 'subscribe' ? 'Issuing Units...' : 'Record Subscription & Issue Units'}
          </button>
        </form>

        {/* System Config Editor */}
        <form
          onSubmit={(e) => void handleConfigSubmit(e)}
          className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="pb-3 border-b border-slate-100">
              <h3 className="text-sm font-semibold text-slate-900">
                System Parameters (system_config)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Live thresholds governing DD3X-PARKING allocation &amp; CapitalGrid accounting
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Fund Name</label>
                <input
                  type="text"
                  value={cfgName}
                  onChange={(e) => setCfgName(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Liquid Parking ETF
                </label>
                <select
                  value={cfgLiquid}
                  onChange={(e) => setCfgLiquid(e.target.value as LiquidSymbol)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md bg-white"
                >
                  <option value="LIQUIDBEES">LIQUIDBEES (Nippon Liquid)</option>
                  <option value="LIQUIDCASE">LIQUIDCASE (Zero-Cost Growth)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  D_base Daily Budget (₹)
                </label>
                <input
                  type="number"
                  step="100"
                  value={cfgDBase}
                  onChange={(e) => setCfgDBase(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Cap Multiplier (3.0x)
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={cfgCapMult}
                  onChange={(e) => setCfgCapMult(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Dip Trigger (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={cfgDip}
                  onChange={(e) => setCfgDip(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Profit Target (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={cfgTarget}
                  onChange={(e) => setCfgTarget(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Monthly AI Cost (₹)
                </label>
                <input
                  type="number"
                  step="50"
                  value={cfgAiCost}
                  onChange={(e) => setCfgAiCost(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Operator Carry (%)
                </label>
                <input
                  type="number"
                  step="1"
                  value={cfgCarry}
                  onChange={(e) => setCfgCarry(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={busyAction !== null}
            className="mt-5 w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md disabled:opacity-50 transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            {busyAction === 'config' ? 'Saving Config...' : 'Save System Parameters'}
          </button>
        </form>
      </div>
    </div>
  );
};
