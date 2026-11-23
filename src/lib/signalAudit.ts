import { r2 } from './math.ts';
import {
  DEFAULT_CONTEXTSIX_V12_CONTROLS,
  type CategoryAuditStat,
  type ContextSixV12Controls,
  type EtfInstrument,
  type EtfSignalRun,
  type RankedETF,
  type SignalAuditReport,
} from '../types/capitalgrid.ts';

export const CURRENT_MODEL_VERSION = 'v14';

/**
 * Compact deterministic tag encoding the ContextSix-ETF v1.4 model version and active scoring controls.
 * Embedded at the start of `auditReport.universeHash` (total length <= 48 chars, strictly within the
 * 64-char Firestore rule ceiling) so older runs saved before model upgrades are detected automatically.
 */
export function buildModelControlsPrefix(
  controls: ContextSixV12Controls = DEFAULT_CONTEXTSIX_V12_CONTROLS
): string {
  const b = Math.round(controls.minEntryScore);
  const d = Math.round(controls.minDipScore);
  const r = Math.round(controls.maxRsi14);
  const u = controls.requireUptrendSma200 ? 1 : 0;
  const o = controls.excludeOverseas ? 1 : 0;
  const t = Math.round(controls.maxEtfsPerTheme);
  const l = Math.round(controls.minTurnoverCr * 10);
  return `${CURRENT_MODEL_VERSION}_b${b}_d${d}_r${r}_u${u}_o${o}_t${t}_l${l}_`;
}

export function isSignalRunCurrentForModel(
  run: EtfSignalRun | null | undefined,
  controls: ContextSixV12Controls
): boolean {
  const hash = run?.auditReport?.universeHash ?? '';
  if (!hash) return false;
  return hash.startsWith(buildModelControlsPrefix(controls));
}

export function isSignalRunV14(run: EtfSignalRun | null | undefined): boolean {
  const hash = run?.auditReport?.universeHash ?? '';
  return hash.startsWith(`${CURRENT_MODEL_VERSION}_`);
}

async function computeUniverseHashHex(input: string): Promise<string> {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    try {
      const encoded = new TextEncoder().encode(input);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 16);
    } catch {
      // Fall through to deterministic 64-bit FNV-1a hex digest
    }
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export interface FinalizeBatchRankingInput {
  requestedDate: string;
  effectiveTradeDate: string;
  isMarketClosed: boolean;
  closureReason: string | null;
  searchGrounded: boolean;
  passesExecuted: number;
  instruments: EtfInstrument[];
  aiScoredMap: Map<string, RankedETF>;
  searchQueries: string[];
  newsCatalysts: string[];
  groundedClaimsCount: number;
  latencyMs: number;
  v12Controls?: ContextSixV12Controls;
}

export async function finalizeBatchRanking(input: FinalizeBatchRankingInput): Promise<{
  rankedEtfs: RankedETF[];
  auditReport: SignalAuditReport;
}> {
  const {
    requestedDate,
    effectiveTradeDate,
    isMarketClosed,
    closureReason,
    searchGrounded,
    instruments,
    aiScoredMap,
    searchQueries,
    newsCatalysts,
    groundedClaimsCount,
    latencyMs,
  } = input;

  const premiumMap = new Map<string, number>();
  const instBySymbol = new Map<string, EtfInstrument>();
  for (const inst of instruments) {
    const prem = inst.inavPx > 0 ? ((inst.closePx - inst.inavPx) / inst.inavPx) * 100 : 0;
    premiumMap.set(inst.symbol, prem);
    instBySymbol.set(inst.symbol, inst);
  }

  const combined = new Map<string, RankedETF>();
  for (const [sym, item] of aiScoredMap.entries()) {
    if (instBySymbol.has(sym)) {
      combined.set(sym, {
        ...item,
        symbol: sym,
        context_score: Math.max(0, Math.min(100, r2(Number(item.context_score) || 0))),
        ai_verified: true,
      });
    }
  }

  const aiScoredCount = combined.size;
  const backfilledSymbols: string[] = [];

  for (const inst of instruments) {
    if (!combined.has(inst.symbol)) {
      backfilledSymbols.push(inst.symbol);
      const prem = premiumMap.get(inst.symbol) ?? 0;
      const autoInavVeto = Boolean(inst.isOverseas && prem > 2.5);
      combined.set(inst.symbol, {
        symbol: inst.symbol,
        rank_order: instruments.length,
        context_score: 50,
        macro_veto_flag: false,
        inav_veto_flag: autoInavVeto,
        veto_reason: autoInavVeto
          ? `Elevated overseas iNAV premium (${prem.toFixed(2)}%)`
          : null,
        macro_summary: 'Not returned by AI batch pass; neutral baseline applied.',
        micro_sector_driver: `${inst.category} tracking ${inst.name}.`,
        etf_flow_note: `Observed iNAV spread ${prem.toFixed(2)}%.`,
        ai_verified: false,
      });
    }
  }

  // Deterministic tie-breaking:
  // (1) context_score desc, (2) absence of any veto flag, (3) lower |iNAV spread|, (4) alphabetical ticker
  const sorted = Array.from(combined.values()).sort((a, b) => {
    if (b.context_score !== a.context_score) return b.context_score - a.context_score;
    const aVeto = a.macro_veto_flag || a.inav_veto_flag ? 1 : 0;
    const bVeto = b.macro_veto_flag || b.inav_veto_flag ? 1 : 0;
    if (aVeto !== bVeto) return aVeto - bVeto;
    const aPrem = Math.abs(premiumMap.get(a.symbol) ?? 0);
    const bPrem = Math.abs(premiumMap.get(b.symbol) ?? 0);
    if (aPrem !== bPrem) return aPrem - bPrem;
    return a.symbol.localeCompare(b.symbol);
  });

  const rankedEtfs: RankedETF[] = sorted.map((item, idx) => ({
    ...item,
    rank_order: idx + 1,
  }));

  const scoresAsc = rankedEtfs.map((r) => r.context_score).sort((a, b) => a - b);
  const scoreMin = scoresAsc[0] ?? 0;
  const scoreMax = scoresAsc[scoresAsc.length - 1] ?? 0;
  const mid = Math.floor(scoresAsc.length / 2);
  const scoreMedian =
    scoresAsc.length === 0
      ? 0
      : scoresAsc.length % 2 === 1
      ? scoresAsc[mid]
      : r2((scoresAsc[mid - 1] + scoresAsc[mid]) / 2);
  const uniqueScoreCount = new Set(rankedEtfs.map((r) => r.context_score)).size;

  const macroVetoCount = rankedEtfs.filter((r) => r.macro_veto_flag).length;
  const inavVetoCount = rankedEtfs.filter((r) => r.inav_veto_flag).length;
  const eligibleList = rankedEtfs.filter((r) => !r.macro_veto_flag && !r.inav_veto_flag);
  const top5Eligible = eligibleList.slice(0, 5);
  const top5AvgScore =
    top5Eligible.length > 0
      ? r2(top5Eligible.reduce((s, x) => s + x.context_score, 0) / top5Eligible.length)
      : 0;

  const catGroups = new Map<string, RankedETF[]>();
  for (const item of rankedEtfs) {
    const cat = instBySymbol.get(item.symbol)?.category || 'Broad';
    const arr = catGroups.get(cat) ?? [];
    arr.push(item);
    catGroups.set(cat, arr);
  }

  const categoryBreakdown: CategoryAuditStat[] = Array.from(catGroups.entries())
    .map(([category, items]) => {
      const best = items[0];
      const avg =
        items.length > 0
          ? r2(items.reduce((s, x) => s + x.context_score, 0) / items.length)
          : 0;
      return {
        category,
        totalCount: items.length,
        aiScoredCount: items.filter((x) => x.ai_verified !== false).length,
        vetoedCount: items.filter((x) => x.macro_veto_flag || x.inav_veto_flag).length,
        avgScore: avg,
        topSymbol: best?.symbol ?? '',
        topScore: best?.context_score ?? 0,
      };
    })
    .sort((a, b) => b.avgScore - a.avgScore)
    .slice(0, 15);

  const top5SummaryLines = top5Eligible
    .map((x) => `${x.symbol} (${x.context_score.toFixed(1)}: ${x.micro_sector_driver})`)
    .join('; ');
  const top5SelectionThesis =
    `Top 5 eligible picks averaged ${top5AvgScore.toFixed(1)} (+${r2(top5AvgScore - scoreMedian).toFixed(1)} pts above universe median ${scoreMedian.toFixed(1)}) after filtering ${macroVetoCount} macro vetoes and ${inavVetoCount} overseas iNAV vetoes. Leaders: ${top5SummaryLines}`.slice(
      0,
      1000
    );

  const controlsPrefix = buildModelControlsPrefix(input.v12Controls);
  const fingerprintSource =
    `${controlsPrefix}${effectiveTradeDate}|` +
    instruments
      .map((e) => `${e.symbol}:${e.closePx}:${e.inavPx ?? '-'}:${e.rsi2 ?? '-'}`)
      .sort()
      .join(';');
  const rawHash = await computeUniverseHashHex(fingerprintSource);
  const universeHash = `${controlsPrefix}${rawHash}`.slice(0, 64);

  const auditReport: SignalAuditReport = {
    requestedDate,
    effectiveTradeDate,
    isMarketClosed,
    closureReason: (closureReason ?? '').slice(0, 120),
    searchGrounded,
    passesExecuted: Math.max(1, Math.min(5, Math.round(input.passesExecuted))),
    submittedCount: instruments.length,
    aiScoredCount,
    backfilledCount: backfilledSymbols.length,
    backfilledSymbols: backfilledSymbols.slice(0, 100),
    macroVetoCount,
    inavVetoCount,
    eligibleCount: eligibleList.length,
    uniqueScoreCount,
    scoreMin,
    scoreMax,
    scoreMedian,
    top5AvgScore,
    groundedClaimsCount: Math.max(0, Math.min(1000, Math.round(groundedClaimsCount))),
    searchQueries: searchQueries.slice(0, 30).map((q) => q.slice(0, 180)),
    newsCatalysts: newsCatalysts.slice(0, 15).map((c) => c.slice(0, 200)),
    top5SelectionThesis,
    categoryBreakdown,
    universeHash,
    latencyMs: Math.max(0, Math.min(600000, Math.round(latencyMs))),
    evaluatedAtIso: new Date().toISOString(),
  };

  return { rankedEtfs, auditReport };
}
