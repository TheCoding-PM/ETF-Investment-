import 'dotenv/config';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  calculateAiCostDeduction,
  calculateExitWaterfall,
  calculatePartnerExit,
  calculatePartnerSubscription,
  evaluateDD3XSignal,
  r2,
} from './src/lib/math.ts';
import { getIstMarketClockStatus, resolveNseTradeDate } from './src/lib/nseCalendar.ts';
import { DEFAULT_NSE_ETF_UNIVERSE, getEtfThemeCluster } from './src/lib/universe.ts';
import {
  computeTechnicalSnapshotsAsOf,
  runHistoricalSimulation,
  type DailyBar,
  type HistoricalEtfMeta,
  type LiveTechnicalSnapshot,
} from './src/lib/backtestEngine.ts';
import type {
  CategoryAuditStat,
  HoldingVerdict,
  NewsAuditItem,
  NewsImpactAction,
  NewsRiskStance,
  PositionNewsGuidance,
  PositionStretchNewsAction,
  RankedETF,
  SignalAuditReport,
} from './src/types/capitalgrid.ts';
import type { SimulationParams } from './src/types/simulation.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const PRIMARY_GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-4-hydrogen';
const FALLBACK_GEMINI_MODEL = 'gemini-3.1-flash-lite';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number })?.status;
  return status === 429 || msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
}

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number })?.status;
  return (
    status === 503 ||
    status === 500 ||
    status === 502 ||
    status === 504 ||
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    msg.includes('INTERNAL') ||
    msg.includes('fetch failed')
  );
}

function isAuthKeyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number })?.status;
  return (
    status === 403 ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('API_KEY_INVALID') ||
    msg.includes('GEMINI_API_KEY')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

interface RankDailyInputEtf {
  symbol: string;
  name: string;
  category: string;
  is_overseas?: boolean;
  close_px: number;
  inav_px?: number | null;
  rsi_2?: number | null;
  sma_200?: number | null;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'CapitalGrid-ETF Unified 3-Skill API' });
  });

  // --- Shared ContextSix-ETF Helpers ---
  const MACRO_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      macro_regime_headline: { type: Type.STRING },
      news_catalysts_checked: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      sector_stance_brief: { type: Type.STRING },
      macro_veto_sectors: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
    },
    required: [
      'macro_regime_headline',
      'news_catalysts_checked',
      'sector_stance_brief',
      'macro_veto_sectors',
    ],
  };

  const RANKED_ITEM_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      symbol: { type: Type.STRING },
      context_score: { type: Type.NUMBER },
      macro_veto_flag: { type: Type.BOOLEAN },
      inav_veto_flag: { type: Type.BOOLEAN },
      veto_reason: { type: Type.STRING, nullable: true },
      macro_summary: { type: Type.STRING },
      micro_sector_driver: { type: Type.STRING },
      etf_flow_note: { type: Type.STRING },
    },
    required: [
      'symbol',
      'context_score',
      'macro_veto_flag',
      'inav_veto_flag',
      'macro_summary',
      'micro_sector_driver',
      'etf_flow_note',
    ],
  };

  const BATCH_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      ranked_etfs: {
        type: Type.ARRAY,
        items: RANKED_ITEM_SCHEMA,
      },
    },
    required: ['ranked_etfs'],
  };

  const sanitizeEtfsList = (
    etfs: unknown,
    maxCount = 100
  ): { ok: true; data: RankDailyInputEtf[] } | { ok: false; error: string } => {
    if (!Array.isArray(etfs) || etfs.length === 0 || etfs.length > maxCount) {
      return { ok: false, error: `etfs must be a non-empty array (1-${maxCount} ETFs).` };
    }
    const sanitized: RankDailyInputEtf[] = [];
    for (const raw of etfs) {
      const e = raw as RankDailyInputEtf;
      if (
        !e ||
        typeof e.symbol !== 'string' ||
        !/^[A-Z0-9_-]{1,20}$/.test(e.symbol) ||
        typeof e.name !== 'string' ||
        !isFiniteNumber(e.close_px) ||
        e.close_px <= 0
      ) {
        return {
          ok: false,
          error: `Invalid ETF quote payload for symbol: ${String(e?.symbol ?? 'unknown')}`,
        };
      }
      sanitized.push({
        symbol: e.symbol,
        name: e.name.slice(0, 160),
        category: typeof e.category === 'string' ? e.category.slice(0, 40) : 'Broad',
        is_overseas: Boolean(e.is_overseas),
        close_px: e.close_px,
        inav_px: isFiniteNumber(e.inav_px) ? e.inav_px : null,
        rsi_2: isFiniteNumber(e.rsi_2) ? e.rsi_2 : null,
        sma_200: isFiniteNumber(e.sma_200) ? e.sma_200 : null,
      });
    }
    return { ok: true, data: sanitized };
  };

  const formatEtfLines = (
    list: RankDailyInputEtf[],
    techSnapshots?: Map<string, LiveTechnicalSnapshot>
  ) =>
    list
      .map((e) => {
        const snap = techSnapshots?.get(e.symbol);
        const effClose = snap ? snap.close : e.close_px;
        const premPct =
          e.inav_px && e.inav_px > 0 ? r2(((effClose - e.inav_px) / e.inav_px) * 100) : null;
        const theme = getEtfThemeCluster(e.symbol, undefined, e.category);
        if (snap) {
          const sma200Tag = `${snap.aboveSma200 ? 'ABOVE' : 'BELOW'}(${snap.distSma200Pct >= 0 ? '+' : ''}${snap.distSma200Pct.toFixed(1)}%)`;
          return `${e.symbol}|${e.category}|Theme:${theme}|Ov:${e.is_overseas ? 'Y' : 'N'}|Px:${snap.close}|200SMA:${sma200Tag}|50SMA:${snap.aboveSma50 ? 'ABOVE' : 'BELOW'}|RSI14:${snap.rsi14.toFixed(1)}|RSI2:${snap.rsi2.toFixed(1)}|MFI14:${snap.mfi14.toFixed(0)}|ROC21:${snap.ret21 >= 0 ? '+' : ''}${snap.ret21.toFixed(1)}%|Turn20d:Rs${snap.turnover20dCr.toFixed(1)}Cr|Prem:${premPct !== null ? `${premPct}%` : '-'}`;
        }
        const sma200Fallback =
          e.sma_200 && e.sma_200 > 0
            ? `${e.close_px > e.sma_200 ? 'ABOVE' : 'BELOW'}(${r2(((e.close_px - e.sma_200) / e.sma_200) * 100)}%)`
            : '-';
        return `${e.symbol}|${e.category}|Theme:${theme}|Ov:${e.is_overseas ? 'Y' : 'N'}|Px:${e.close_px}|200SMA:${sma200Fallback}|iNAV:${e.inav_px ?? '-'}|Prem:${premPct !== null ? `${premPct}%` : '-'}|RSI2:${e.rsi_2 ?? '-'}`;
      })
      .join('\n');

  const extractJsonFromText = (raw: string): unknown => {
    const trimmed = raw.trim();
    try {
      return JSON.parse(trimmed);
    } catch {
      const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
      if (fenced && fenced[1]) {
        return JSON.parse(fenced[1].trim());
      }
      const start = trimmed.indexOf('{');
      const end = trimmed.lastIndexOf('}');
      if (start !== -1 && end > start) {
        return JSON.parse(trimmed.slice(start, end + 1));
      }
      throw new Error('Could not parse JSON object from Gemini response.');
    }
  };

  const callGeminiWithFallback = async <T,>(
    ai: GoogleGenAI,
    params: {
      contents: string;
      schema: Record<string, unknown>;
      preferSearch: boolean;
    }
  ): Promise<{
    parsed: T;
    model: string;
    searchGrounded: boolean;
    rawResponse: Awaited<ReturnType<typeof ai.models.generateContent>>;
  }> => {
    const baseModels =
      process.env.GEMINI_MODEL || PRIMARY_GEMINI_MODEL === FALLBACK_GEMINI_MODEL
        ? [PRIMARY_GEMINI_MODEL]
        : [PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL];

    const strategies: Array<{ model: string; useSearch: boolean }> = params.preferSearch
      ? [
          ...baseModels.map((model) => ({ model, useSearch: true })),
          ...baseModels.map((model) => ({ model, useSearch: false })),
        ]
      : baseModels.map((model) => ({ model, useSearch: false }));

    let lastErr: unknown = null;
    for (const strategy of strategies) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const isGemini4 = strategy.model.startsWith('gemini-4');
          // Note: Combining tools:[{googleSearch:{}}] with responseMimeType:'application/json'
          // is rejected on some Gemini models; omit responseSchema when search grounding is active
          // and parse the JSON object from resp.text instead.
          const resp = await ai.models.generateContent({
            model: strategy.model,
            contents: strategy.useSearch
              ? `${params.contents}\n\nIMPORTANT: Return ONLY a single valid raw JSON object (no markdown commentary outside the JSON).`
              : params.contents,
            config: {
              ...(strategy.useSearch
                ? { tools: [{ googleSearch: {} }] }
                : {
                    responseMimeType: 'application/json',
                    responseSchema: params.schema,
                  }),
              ...(isGemini4
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
            },
          });
          const txt = (resp.text ?? '').trim();
          if (!txt) throw new Error('Gemini returned an empty response.');
          const parsedJson = (strategy.useSearch
            ? extractJsonFromText(txt)
            : JSON.parse(txt)) as T;
          return {
            parsed: parsedJson,
            model: strategy.model,
            searchGrounded: strategy.useSearch,
            rawResponse: resp,
          };
        } catch (err: unknown) {
          lastErr = err;
          if (isAuthKeyError(err)) throw err;
          if (isQuotaError(err)) {
            await sleep(300);
            break;
          }
          if (isTransientError(err)) {
            await sleep(attempt === 0 ? 500 : 250);
            continue;
          }
          break;
        }
      }
    }
    throw lastErr ?? new Error('Gemini request failed across all fallback models.');
  };

  const extractGroundingMetadata = (
    resp: Awaited<ReturnType<GoogleGenAI['models']['generateContent']>> | null | undefined
  ) => {
    const seenUris = new Set<string>();
    const groundingSources: Array<{ title: string; uri: string }> = [];
    const seenQueries = new Set<string>();
    const searchQueries: string[] = [];
    let groundedClaimsCount = 0;

    const meta = resp?.candidates?.[0]?.groundingMetadata;
    if (meta) {
      const queries = Array.isArray(meta.webSearchQueries) ? meta.webSearchQueries : [];
      for (const q of queries) {
        if (typeof q === 'string' && q.trim() && !seenQueries.has(q.trim())) {
          seenQueries.add(q.trim());
          if (searchQueries.length < 30) {
            searchQueries.push(q.trim().slice(0, 180));
          }
        }
      }
      const supports = Array.isArray(meta.groundingSupports) ? meta.groundingSupports : [];
      groundedClaimsCount = supports.length;

      const chunks = Array.isArray(meta.groundingChunks) ? meta.groundingChunks : [];
      for (const chunk of chunks) {
        const uri = chunk?.web?.uri;
        const title = chunk?.web?.title;
        if (
          typeof uri === 'string' &&
          (uri.startsWith('https://') || uri.startsWith('http://')) &&
          !seenUris.has(uri)
        ) {
          seenUris.add(uri);
          if (groundingSources.length < 30) {
            groundingSources.push({
              title: typeof title === 'string' && title.trim() ? title.slice(0, 140) : uri,
              uri: uri.slice(0, 500),
            });
          }
        }
      }
    }
    return { groundingSources, searchQueries, groundedClaimsCount };
  };

  const buildMacroPrompt = (tradeResolution: ReturnType<typeof resolveNseTradeDate>) => {
    const effectiveTradeDate = tradeResolution.effectiveTradeDate;
    const marketSessionNote = tradeResolution.isMarketClosed
      ? `Requested Date: ${tradeResolution.requestedDate} (${tradeResolution.requestedDayLabel}) — NSE MARKET CLOSED (${tradeResolution.closureReason}).
Effective Last NSE Working Day: ${effectiveTradeDate} (${tradeResolution.effectiveDayLabel}).
IMPORTANT: Because NSE is closed on ${tradeResolution.requestedDate}, evaluate closing prices, macro cues, sector flows, and ETF iNAV spreads strictly as of the LAST NSE WORKING DAY (${effectiveTradeDate}).`
      : `Trade Date: ${effectiveTradeDate} (${tradeResolution.effectiveDayLabel}).`;

    return `You are the ContextSix-ETF v1.2 institutional macro, micro & ETF-structure research desk for Indian NSE/BSE ETFs.
${marketSessionNote}

Use Google Search to check Indian & global market news as of ${effectiveTradeDate}:
- Macroeconomics: Nifty 50 / Sensex / Bank Nifty / Midcap / Smallcap closing action, FII/DII flows, RBI MPC/inflation/liquidity, US Fed rates & 10Y Treasury yields, USD/INR, DXY, Brent crude & gold/silver macro drivers (explicitly check whether rising US yields or USD strength create a structural MACRO_HEADWIND_VETO on non-yielding Gold ETFs like TATAGOLD/GOLDBEES)
- Microeconomics & Sectors: Banking credit growth/NIMs/NPAs, IT deal wins/US CapEx, Defence/Railways/Infra/Power orderbooks, Pharma/Healthcare, Metals/Commodities, Auto/EV/Consumption, China/HK tech stimulus, US Nasdaq/S&P 500
- ETF Structure: iNAV vs market price premium risk (<=1% clean, 1-5% elevated, >5% extreme), RBI overseas ETF creation cap limits, liquidity & fund flows.

Return concise JSON with:
- \`macro_regime_headline\` (1 crisp institutional headline for ${effectiveTradeDate})
- \`news_catalysts_checked\` (5 to 8 specific dated news catalysts verified for ${effectiveTradeDate})
- \`sector_stance_brief\` (compact summary of leading vs lagging NSE sectors, Gold/yield macro stance, and overseas ETF premium risks, under 120 words)
- \`macro_veto_sectors\` (list of 0 to 3 sectors/asset classes facing active structural macro headwinds today, e.g. Gold/Precious Metals if US yields/USD surge, IT if US tech demand contracts).`;
  };

  const buildBatchScoringPrompt = (params: {
    effectiveTradeDate: string;
    effectiveDayLabel: string;
    batchLabel: string;
    macroHeadline: string;
    newsCatalysts: string[];
    sectorBrief: string;
    macroVetoSectors: string[];
    batchEtfs: RankDailyInputEtf[];
    techSnapshots?: Map<string, LiveTechnicalSnapshot>;
    minEntryScore?: number;
    minDipScore?: number;
    minTurnoverCr?: number;
    maxRsi14?: number;
    requireUptrendSma200?: boolean;
    excludeOverseas?: boolean;
    maxEtfsPerTheme?: number;
    profitStretchMode?: string;
    premarketRiskStance?: string;
    premarketSymbolSignals?: Array<{
      symbol: string;
      impact_action: string;
      headline: string;
      understood: string;
    }>;
  }) => {
    const buyFloor = params.minEntryScore ?? 60;
    const dipFloor = params.minDipScore ?? 55;
    const liqCr = params.minTurnoverCr ?? 1.5;
    const maxRsi14 = params.maxRsi14 ?? 70;
    const uptrendFirst = params.requireUptrendSma200 !== false;
    const excludeOv = params.excludeOverseas !== false;
    const themeCap = params.maxEtfsPerTheme ?? 1;

    const batchSymbols = new Set(params.batchEtfs.map((e) => e.symbol.toUpperCase()));
    const matchedSignals = (params.premarketSymbolSignals ?? []).filter((s) =>
      batchSymbols.has(s.symbol.toUpperCase())
    );
    const premarketNewsBlock =
      matchedSignals.length > 0 || params.premarketRiskStance
        ? `\n08:30 IST Verified Pre-Market News Integration (Risk Stance: ${params.premarketRiskStance || 'SELECTIVE'}):${
            matchedSignals.length > 0
              ? '\n' +
                matchedSignals
                  .slice(0, 12)
                  .map(
                    (s) =>
                      `  - ${s.symbol} [${s.impact_action}]: ${s.headline} — ${s.understood}`
                  )
                  .join('\n')
              : ' Apply overall pre-market macro regime and catalysts above.'
          }\n`
        : '';

    return `You are the ContextSix-ETF v1.4 institutional scoring engine for NSE/BSE ETFs.
Effective Session: ${params.effectiveTradeDate} (${params.effectiveDayLabel}) | ${params.batchLabel}
Macro Regime Headline: ${params.macroHeadline}
Verified News Catalysts: ${params.newsCatalysts.join(' | ')}
Sector Stance: ${params.sectorBrief}
Sectors Flagged for MACRO_HEADWIND_VETO: ${params.macroVetoSectors.join(', ') || 'None'}${premarketNewsBlock}
Active v1.4 Guardrails: Buy Floor >= ${buyFloor} | Dip-Add Floor >= ${dipFloor} | Max RSI_14 Peak Brake <= ${maxRsi14 > 0 ? maxRsi14 : 'OFF'} | Uptrend > 200-SMA: ${uptrendFirst ? 'ON' : 'OFF'} | Min 20d Liquidity >= ₹${liqCr} Cr | Theme Cluster Cap: ${themeCap > 0 ? `Max ${themeCap}/theme` : 'OFF'} | RBI Overseas Exclusion: ${excludeOv ? 'ON' : 'OFF'}

Score EVERY SINGLE ONE of these ${params.batchEtfs.length} ETFs (do NOT omit any ticker) on an absolute 0-100 ContextSix scale for a +6.0% profit target cycle (with context-aware Elite SMA-10 stretch when trending) and no stop-loss:
${formatEtfLines(params.batchEtfs, params.techSnapshots)}

ContextSix v1.4 Verified Entry Rules:
1. Uptrend First (Price > 200-SMA): ${uptrendFirst ? `Strictly prioritize ETFs trading ABOVE their 200-SMA with healthy money flow (MFI_14 >= 55); score BELOW-200-SMA ETFs strictly below ${buyFloor}.` : 'Weigh 200-SMA trend alongside money flow.'}
2. Overbought Peak Brake (Do NOT buy above RSI_14 ${maxRsi14 > 0 ? maxRsi14 : 70}): ${maxRsi14 > 0 ? `Strictly penalize overheated ETFs with RSI_14 > ${maxRsi14} (or RSI_2 > 90 / parabolic 3d spikes) BELOW ${buyFloor} — chasing stretched peaks stalls +6.0% targets.` : 'Watch for parabolic 3d spikes.'}
3. Falling-Knife Protection via MACRO_HEADWIND_VETO (NOT rigid RSI < 30): Set \`macro_veto_flag = true\` whenever active macro drivers or 08:30 IST MACRO_VETO_WARNING news structurally oppose the ETF (e.g., Gold ETFs under rising US yields/USD strength, sectors in the veto list, or BELOW 50-SMA with weak flow MFI_14 < 50). Do NOT blindly veto a brief panic dip inside a confirmed 200-SMA uptrend.
4. Red-Day Dip Inside Uptrend + Verified News Catalyst (Best +6% Entry): Reward ETFs where Price > 200-SMA + strong flow (MFI_14 >= 55) + short-term red-day pullback (RSI_2 <= 20) OR verified 08:30 BUY_TAILWIND / HOLD_STRETCH_BOOST catalyst. Calibrate scores honestly: leaders 78-95, fresh buys ${buyFloor}-77, dip-add only ${dipFloor}-${Math.max(dipFloor, buyFloor - 1)}, weak/overheated/park-cash <${dipFloor}.
5. Set \`inav_veto_flag = true\` if an overseas ETF (Ov:Y) ${excludeOv ? 'is subject to RBI overseas creation caps (hard exclusion active) or ' : ''}trades at elevated iNAV premium (>2.5% or >5% extreme).
6. Note real liquidity (Turn20d vs ₹${liqCr} Cr/day), 200-SMA posture, and RSI_14/RSI_2/MFI_14 context in \`etf_flow_note\`. Keep \`macro_summary\`, \`micro_sector_driver\`, and \`etf_flow_note\` crisp (max 12 words each). Output strictly valid JSON.`;
  };

  const sendGeminiErrorResponse = (res: Response, err: unknown, label: string) => {
    if (isQuotaError(err)) {
      return res.status(429).json({
        error:
          'Gemini API quota exceeded (429 RESOURCE_EXHAUSTED). Please wait a moment and retry, or select a billing-enabled API key in Settings > Secrets to increase your quota.',
      });
    }
    if (isAuthKeyError(err)) {
      return res.status(403).json({
        error:
          'Gemini API key is missing or invalid. Please check or select an API key in Settings > Secrets.',
      });
    }
    const msg = err instanceof Error ? err.message : 'Unexpected Gemini selection error.';
    console.error(`${label}:`, msg);
    return res.status(502).json({ error: msg });
  };

  /**
   * Skill 1 (Phase 1): ContextSix-ETF Fast Macro & News Grounding Research
   * POST /api/v1/selection/macro-research
   * When today's 08:30 IST Pre-Market News Audit is supplied, directly grounds ContextSix-ETF
   * in those verified live wire headlines & clickable publisher sources!
   */
  app.post('/api/v1/selection/macro-research', async (req: Request, res: Response) => {
    try {
      const { run_date, premarket_news_audit } = req.body as {
        run_date?: string;
        premarket_news_audit?: {
          audit_date?: string;
          pickup_time_ist?: string;
          overall_risk_stance?: string;
          market_regime_headline?: string;
          global_cues_summary?: string;
          india_macro_summary?: string;
          anti_greed_policy_note?: string;
          items?: Array<{
            headline?: string;
            what_we_understood?: string;
            how_it_helps_model?: string;
            impact_action?: string;
            impacted_symbols?: string[];
          }>;
          search_queries?: string[];
          grounding_sources?: Array<{ title?: string; uri?: string }>;
        };
      };
      if (typeof run_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(run_date)) {
        return res.status(400).json({ error: 'Invalid run_date. Expected YYYY-MM-DD.' });
      }

      const tradeResolution = resolveNseTradeDate(run_date);
      const effectiveTradeDate = tradeResolution.effectiveTradeDate;
      const ai = getGeminiClient();

      const hasPreMarketNews =
        Boolean(premarket_news_audit) &&
        Array.isArray(premarket_news_audit?.items) &&
        premarket_news_audit!.items!.length > 0;

      if (hasPreMarketNews && premarket_news_audit) {
        // Directly integrate verified 08:30 IST Pre-Market News Audit alongside live NSE technical snapshots
        const pmItems = (premarket_news_audit.items ?? []).slice(0, 12);
        const pmDate = String(premarket_news_audit.audit_date || effectiveTradeDate).slice(0, 30);
        const pmTime = String(premarket_news_audit.pickup_time_ist || '08:30').slice(0, 16);
        const pmStance = String(premarket_news_audit.overall_risk_stance || 'SELECTIVE');

        const pmWireLines = pmItems
          .map(
            (it, idx) =>
              `${idx + 1}. [${String(it.impact_action || 'NEUTRAL_WATCH')}] ${String(it.headline || '').slice(0, 180)} | Symbols: ${(it.impacted_symbols ?? []).join(', ') || 'Broad'} | Understood: ${String(it.what_we_understood || '').slice(0, 200)} | Model Action: ${String(it.how_it_helps_model || '').slice(0, 180)}`
          )
          .join('\n');

        const synthesisPrompt = `You are the ContextSix-ETF v1.4 macro & sector synthesis desk for NSE/BSE ETFs.
Effective Session: ${effectiveTradeDate} (${tradeResolution.effectiveDayLabel})
IMPORTANT: You ALREADY have today's verified ${pmTime} IST Pre-Market News Audit (Date: ${pmDate}, Risk Stance: ${pmStance}).
Do NOT contradict or ignore these verified headlines — translate them directly into ContextSix-ETF ranking inputs:

Headline: ${String(premarket_news_audit.market_regime_headline || '').slice(0, 320)}
Global Cues: ${String(premarket_news_audit.global_cues_summary || '').slice(0, 500)}
India Macro: ${String(premarket_news_audit.india_macro_summary || '').slice(0, 500)}
Verified Audited News Stories:
${pmWireLines}

Return concise JSON with:
- \`macro_regime_headline\` (1 crisp headline grounded in the ${pmTime} IST pre-market audit, starting with "[${pmTime} News · ${pmStance}]")
- \`news_catalysts_checked\` (5 to 8 concise catalyst bullets distilled strictly from the verified stories above)
- \`sector_stance_brief\` (under 120 words summarizing leading vs lagging NSE sectors and exact tailwind/caution calls from the ${pmTime} IST audit)
- \`macro_veto_sectors\` (0 to 3 sectors facing active MACRO_VETO_WARNING or structural macro headwinds based on the audit above).`;

        const [macroCall, techSnapshots] = await Promise.all([
          callGeminiWithFallback<{
            macro_regime_headline?: string;
            news_catalysts_checked?: string[];
            sector_stance_brief?: string;
            macro_veto_sectors?: string[];
          }>(ai, {
            contents: synthesisPrompt,
            schema: MACRO_SCHEMA,
            preferSearch: false,
          }),
          getLiveTechnicalSnapshots(effectiveTradeDate),
        ]);

        const pmSources = Array.isArray(premarket_news_audit.grounding_sources)
          ? premarket_news_audit.grounding_sources
              .filter((s) => typeof s?.uri === 'string' && /^https?:\/\//i.test(s.uri))
              .map((s) => ({
                title: String(s.title || s.uri).slice(0, 140),
                uri: String(s.uri).slice(0, 500),
              }))
              .slice(0, 30)
          : [];
        const pmQueries = Array.isArray(premarket_news_audit.search_queries)
          ? premarket_news_audit.search_queries.map((q) => String(q).slice(0, 180)).slice(0, 20)
          : [`Pre-Market Wire Audit (${pmDate} ${pmTime} IST)`];

        const macroHeadline = String(
          macroCall.parsed.macro_regime_headline ||
            `[${pmTime} News · ${pmStance}] ${premarket_news_audit.market_regime_headline || ''}`
        ).slice(0, 400);
        const newsCatalysts = [
          `[08:30 News Audit ${pmDate} · ${pmStance}] ${String(premarket_news_audit.market_regime_headline || '').slice(0, 140)}`,
          ...(Array.isArray(macroCall.parsed.news_catalysts_checked)
            ? macroCall.parsed.news_catalysts_checked
            : pmItems.map((it) => String(it.headline || ''))
          )
            .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
            .map((s) => s.trim().slice(0, 200)),
        ].slice(0, 12);
        const sectorBrief = String(
          macroCall.parsed.sector_stance_brief ||
            `${premarket_news_audit.india_macro_summary || ''} ${premarket_news_audit.global_cues_summary || ''}`
        ).slice(0, 900);
        const macroVetoSectors = Array.isArray(macroCall.parsed.macro_veto_sectors)
          ? macroCall.parsed.macro_veto_sectors.map((s) => String(s)).slice(0, 6)
          : [];

        const liveQuotes: Record<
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
        > = {};
        for (const [sym, snap] of techSnapshots.entries()) {
          liveQuotes[sym] = {
            close: snap.close,
            sma200: snap.sma200 ?? 0,
            rsi2: snap.rsi2,
            rsi14: snap.rsi14,
            mfi14: snap.mfi14,
            turnover20dCr: snap.turnover20dCr,
            asOfDate: snap.asOfDate,
          };
        }

        return res.json({
          requested_date: tradeResolution.requestedDate,
          effective_trade_date: effectiveTradeDate,
          effective_day_label: tradeResolution.effectiveDayLabel,
          is_market_closed: tradeResolution.isMarketClosed,
          closure_reason: tradeResolution.closureReason,
          macro_regime_headline: macroHeadline,
          news_catalysts_checked: newsCatalysts,
          sector_stance_brief: sectorBrief,
          macro_veto_sectors: macroVetoSectors,
          gemini_model: `${macroCall.model} (08:30 News-Integrated)`,
          search_grounded: pmSources.length > 0,
          search_queries: pmQueries,
          grounding_sources: pmSources,
          grounded_claims_count: Math.max(pmItems.length, pmSources.length),
          used_premarket_news_audit_date: pmDate,
          live_quotes: liveQuotes,
          live_technicals_count: techSnapshots.size,
        });
      }

      const [macroCall, techSnapshots] = await Promise.all([
        callGeminiWithFallback<{
          macro_regime_headline?: string;
          news_catalysts_checked?: string[];
          sector_stance_brief?: string;
          macro_veto_sectors?: string[];
        }>(ai, {
          contents: buildMacroPrompt(tradeResolution),
          schema: MACRO_SCHEMA,
          preferSearch: true,
        }),
        getLiveTechnicalSnapshots(effectiveTradeDate),
      ]);

      const { groundingSources, searchQueries, groundedClaimsCount } = extractGroundingMetadata(
        macroCall.rawResponse
      );

      const macroHeadline = String(
        macroCall.parsed.macro_regime_headline ||
          `ContextSix-ETF Daily Regime Assessment (${effectiveTradeDate})`
      ).slice(0, 400);
      const newsCatalysts = (
        Array.isArray(macroCall.parsed.news_catalysts_checked)
          ? macroCall.parsed.news_catalysts_checked
          : []
      )
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim().slice(0, 200))
        .slice(0, 12);
      const sectorBrief = String(macroCall.parsed.sector_stance_brief || '').slice(0, 900);
      const macroVetoSectors = Array.isArray(macroCall.parsed.macro_veto_sectors)
        ? macroCall.parsed.macro_veto_sectors.map((s) => String(s)).slice(0, 6)
        : [];

      const liveQuotes: Record<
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
      > = {};
      for (const [sym, snap] of techSnapshots.entries()) {
        liveQuotes[sym] = {
          close: snap.close,
          sma200: snap.sma200 ?? 0,
          rsi2: snap.rsi2,
          rsi14: snap.rsi14,
          mfi14: snap.mfi14,
          turnover20dCr: snap.turnover20dCr,
          asOfDate: snap.asOfDate,
        };
      }

      return res.json({
        requested_date: tradeResolution.requestedDate,
        effective_trade_date: effectiveTradeDate,
        effective_day_label: tradeResolution.effectiveDayLabel,
        is_market_closed: tradeResolution.isMarketClosed,
        closure_reason: tradeResolution.closureReason,
        macro_regime_headline: macroHeadline,
        news_catalysts_checked: newsCatalysts,
        sector_stance_brief: sectorBrief,
        macro_veto_sectors: macroVetoSectors,
        gemini_model: macroCall.searchGrounded
          ? macroCall.model
          : `${macroCall.model} (no-search fallback)`,
        search_grounded: macroCall.searchGrounded,
        search_queries: searchQueries,
        grounding_sources: groundingSources,
        grounded_claims_count: groundedClaimsCount,
        live_quotes: liveQuotes,
        live_technicals_count: techSnapshots.size,
      });
    } catch (err: unknown) {
      return sendGeminiErrorResponse(res, err, 'ContextSix-ETF macro-research error');
    }
  });

  /**
   * Skill 1 (Phase 2): ContextSix-ETF Fast Batch Scoring (1-30 ETFs per call)
   * POST /api/v1/selection/score-batch
   */
  app.post('/api/v1/selection/score-batch', async (req: Request, res: Response) => {
    try {
      const {
        effective_trade_date,
        effective_day_label,
        macro_regime_headline,
        news_catalysts_checked,
        sector_stance_brief,
        macro_veto_sectors,
        batch_label,
        etfs,
        v12_controls,
        premarket_news_context,
      } = req.body as {
        effective_trade_date?: string;
        effective_day_label?: string;
        macro_regime_headline?: string;
        news_catalysts_checked?: string[];
        sector_stance_brief?: string;
        macro_veto_sectors?: string[];
        batch_label?: string;
        etfs?: RankDailyInputEtf[];
        v12_controls?: {
          minEntryScore?: number;
          minDipScore?: number;
          minTurnoverCr?: number;
          maxRsi14?: number;
          requireUptrendSma200?: boolean;
          excludeOverseas?: boolean;
          maxEtfsPerTheme?: number;
          profitStretchMode?: string;
        };
        premarket_news_context?: {
          audit_date?: string;
          risk_stance?: string;
          symbol_signals?: Array<{
            symbol: string;
            impact_action: string;
            headline: string;
            understood: string;
          }>;
        };
      };

      if (
        typeof effective_trade_date !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(effective_trade_date)
      ) {
        return res.status(400).json({ error: 'Invalid effective_trade_date. Expected YYYY-MM-DD.' });
      }

      const check = sanitizeEtfsList(etfs, 30);
      if (check.ok === false) {
        return res.status(400).json({ error: check.error });
      }
      const batchEtfs = check.data;

      const buyFloor = isFiniteNumber(v12_controls?.minEntryScore)
        ? Math.max(0, Math.min(95, v12_controls!.minEntryScore))
        : 60;
      const dipFloor = isFiniteNumber(v12_controls?.minDipScore)
        ? Math.max(0, Math.min(95, v12_controls!.minDipScore))
        : 55;
      const minTurnoverCr = isFiniteNumber(v12_controls?.minTurnoverCr)
        ? Math.max(0, Math.min(50, v12_controls!.minTurnoverCr))
        : 1.5;
      const maxRsi14 = isFiniteNumber(v12_controls?.maxRsi14)
        ? Math.max(0, Math.min(95, v12_controls!.maxRsi14))
        : 70;
      const requireUptrendSma200 = v12_controls?.requireUptrendSma200 !== false;
      const excludeOverseas = v12_controls?.excludeOverseas !== false;
      const maxEtfsPerTheme = isFiniteNumber(v12_controls?.maxEtfsPerTheme)
        ? Math.max(0, Math.min(5, Math.round(v12_controls!.maxEtfsPerTheme)))
        : 1;

      const premarketSignals = Array.isArray(premarket_news_context?.symbol_signals)
        ? premarket_news_context!.symbol_signals
            .filter((s) => typeof s?.symbol === 'string' && s.symbol.trim().length > 0)
            .map((s) => ({
              symbol: s.symbol.trim().toUpperCase(),
              impact_action: String(s.impact_action || 'NEUTRAL_WATCH').trim().toUpperCase(),
              headline: String(s.headline || '').trim().slice(0, 160),
              understood: String(s.understood || '').trim().slice(0, 180),
            }))
        : [];
      const premarketSignalsBySymbol = new Map<
        string,
        Array<{ symbol: string; impact_action: string; headline: string; understood: string }>
      >();
      for (const sig of premarketSignals) {
        const arr = premarketSignalsBySymbol.get(sig.symbol) ?? [];
        arr.push(sig);
        premarketSignalsBySymbol.set(sig.symbol, arr);
      }

      const techSnapshots = await getLiveTechnicalSnapshots(effective_trade_date);

      const ai = getGeminiClient();
      const batchCall = await callGeminiWithFallback<{ ranked_etfs?: RankedETF[] }>(ai, {
        contents: buildBatchScoringPrompt({
          effectiveTradeDate: effective_trade_date,
          effectiveDayLabel:
            typeof effective_day_label === 'string' && effective_day_label.trim()
              ? effective_day_label.slice(0, 40)
              : effective_trade_date,
          batchLabel:
            typeof batch_label === 'string' && batch_label.trim()
              ? batch_label.slice(0, 40)
              : 'Batch',
          macroHeadline: String(macro_regime_headline || '').slice(0, 400),
          newsCatalysts: Array.isArray(news_catalysts_checked)
            ? news_catalysts_checked.map((s) => String(s).slice(0, 200)).slice(0, 12)
            : [],
          sectorBrief: String(sector_stance_brief || '').slice(0, 900),
          macroVetoSectors: Array.isArray(macro_veto_sectors)
            ? macro_veto_sectors.map((s) => String(s).slice(0, 80)).slice(0, 6)
            : [],
          batchEtfs,
          techSnapshots,
          minEntryScore: buyFloor,
          minDipScore: dipFloor,
          minTurnoverCr,
          maxRsi14,
          requireUptrendSma200,
          excludeOverseas,
          maxEtfsPerTheme,
          profitStretchMode:
            typeof v12_controls?.profitStretchMode === 'string'
              ? v12_controls.profitStretchMode
              : 'ELITE_SMA10_UNCAPPED',
          premarketRiskStance:
            typeof premarket_news_context?.risk_stance === 'string'
              ? premarket_news_context.risk_stance
              : undefined,
          premarketSymbolSignals: premarketSignals,
        }),
        schema: BATCH_SCHEMA,
        preferSearch: false,
      });

      const batchBySymbol = new Map(batchEtfs.map((e) => [e.symbol, e]));
      const seen = new Set<string>();
      const scored: RankedETF[] = [];

      if (Array.isArray(batchCall.parsed.ranked_etfs)) {
        for (const item of batchCall.parsed.ranked_etfs) {
          if (item && typeof item.symbol === 'string') {
            const sym = item.symbol.trim().toUpperCase();
            const meta = batchBySymbol.get(sym);
            if (meta && !seen.has(sym)) {
              seen.add(sym);
              const snap = techSnapshots.get(sym);
              const pmSignalsForSym = premarketSignalsBySymbol.get(sym) ?? [];
              const pmVetoSignal = pmSignalsForSym.find(
                (s) => s.impact_action === 'MACRO_VETO_WARNING'
              );
              const pmTailwindSignal = pmSignalsForSym.find(
                (s) =>
                  s.impact_action === 'BUY_TAILWIND' ||
                  s.impact_action === 'HOLD_STRETCH_BOOST'
              );

              let score = Math.max(0, Math.min(100, r2(Number(item.context_score) || 0)));
              let macroVeto = Boolean(item.macro_veto_flag);
              let inavVeto = Boolean(item.inav_veto_flag);
              let vetoReason = item.veto_reason ? String(item.veto_reason).slice(0, 220) : null;
              const notes: string[] = [];

              if (excludeOverseas && meta.is_overseas) {
                inavVeto = true;
                if (!vetoReason) vetoReason = 'RBI Overseas Cap Exclusion (v1.4)';
              }

              // Enforce verified 08:30 IST Pre-Market News MACRO_VETO_WARNING deterministically
              if (pmVetoSignal) {
                macroVeto = true;
                score = Math.min(score, Math.max(0, dipFloor - 5));
                vetoReason = `08:30 News Veto: ${pmVetoSignal.headline}`.slice(0, 220);
                notes.push('08:30 News Veto');
              }

              if (snap) {
                // Rule 3: Macro / Falling-Knife Veto (below 50-SMA + weak flow MFI < 50 or structural breakdown)
                if (snap.quantMacroVeto) {
                  macroVeto = true;
                  if (!vetoReason) vetoReason = snap.quantMacroVetoReason;
                  score = Math.min(score, Math.max(0, dipFloor - 5));
                }

                // Rule 1: Uptrend First (Price > 200-SMA)
                if (requireUptrendSma200 && !snap.aboveSma200) {
                  score = Math.min(score, Math.max(0, buyFloor - 2));
                  notes.push(`Below 200-SMA (${snap.distSma200Pct.toFixed(1)}%)`);
                }

                // Rule 2: Overbought Peak Brake (RSI_14 > maxRsi14)
                if (maxRsi14 > 0 && snap.rsi14 > maxRsi14) {
                  score = Math.min(score, Math.max(0, buyFloor - 3));
                  notes.push(`RSI14 ${snap.rsi14.toFixed(0)}>${maxRsi14} peak brake`);
                }

                // Liquidity Floor (20d avg turnover)
                if (minTurnoverCr > 0 && snap.turnover20dCr > 0 && snap.turnover20dCr < minTurnoverCr) {
                  score = Math.min(score, Math.max(0, buyFloor - 4));
                  notes.push(`Thin liq ₹${snap.turnover20dCr.toFixed(1)}Cr`);
                }

                // Rule 4: Red-Day Dip Inside Confirmed Uptrend (best +6% swing entry)
                if (
                  !macroVeto &&
                  !inavVeto &&
                  snap.aboveSma200 &&
                  snap.mfi14 >= 55 &&
                  snap.rsi2 <= 20 &&
                  !(maxRsi14 > 0 && snap.rsi14 > maxRsi14) &&
                  (minTurnoverCr <= 0 || snap.turnover20dCr === 0 || snap.turnover20dCr >= minTurnoverCr)
                ) {
                  score = Math.min(96, r2(score + 3.5));
                  notes.push(`Red-dip RSI2 ${snap.rsi2.toFixed(0)} in uptrend`);
                }

                // Verified 08:30 IST Pre-Market News Tailwind (only when all technical guardrails pass)
                if (
                  pmTailwindSignal &&
                  !macroVeto &&
                  !inavVeto &&
                  (!requireUptrendSma200 || snap.aboveSma200) &&
                  !(maxRsi14 > 0 && snap.rsi14 > maxRsi14) &&
                  (minTurnoverCr <= 0 || snap.turnover20dCr === 0 || snap.turnover20dCr >= minTurnoverCr)
                ) {
                  score = Math.min(96, r2(score + 2.5));
                  notes.push(`08:30 News ${pmTailwindSignal.impact_action === 'BUY_TAILWIND' ? 'Tailwind' : 'Stretch Boost'}`);
                }

                const baseFlow = String(item.etf_flow_note || '').trim();
                const metricsTag = `RSI14 ${snap.rsi14.toFixed(0)} · RSI2 ${snap.rsi2.toFixed(0)} · MFI ${snap.mfi14.toFixed(0)} · ₹${snap.turnover20dCr.toFixed(1)}Cr/d`;
                const mergedFlow = [...notes, metricsTag, baseFlow].filter(Boolean).join(' | ');

                scored.push({
                  symbol: sym,
                  rank_order: 999,
                  context_score: r2(score),
                  macro_veto_flag: macroVeto,
                  inav_veto_flag: inavVeto,
                  veto_reason: vetoReason ? vetoReason.slice(0, 220) : null,
                  macro_summary: String(item.macro_summary || '').slice(0, 260),
                  micro_sector_driver: String(item.micro_sector_driver || '').slice(0, 260),
                  etf_flow_note: mergedFlow.slice(0, 260),
                  ai_verified: true,
                });
              } else {
                const baseFlow = String(item.etf_flow_note || '').trim();
                const mergedFlow = [...notes, baseFlow].filter(Boolean).join(' | ');
                scored.push({
                  symbol: sym,
                  rank_order: 999,
                  context_score: r2(score),
                  macro_veto_flag: macroVeto,
                  inav_veto_flag: inavVeto,
                  veto_reason: vetoReason ? vetoReason.slice(0, 220) : null,
                  macro_summary: String(item.macro_summary || '').slice(0, 260),
                  micro_sector_driver: String(item.micro_sector_driver || '').slice(0, 260),
                  etf_flow_note: mergedFlow.slice(0, 260),
                  ai_verified: true,
                });
              }
            }
          }
        }
      }

      return res.json({
        gemini_model: batchCall.model,
        requested_count: batchEtfs.length,
        ai_scored_count: scored.length,
        live_technicals_count: techSnapshots.size,
        ranked_etfs: scored,
      });
    } catch (err: unknown) {
      return sendGeminiErrorResponse(res, err, 'ContextSix-ETF score-batch error');
    }
  });

  /**
   * Skill 1 (Combined): ContextSix-ETF Full-Universe Single-Call Endpoint
   * POST /api/v1/selection/rank-daily
   */
  app.post('/api/v1/selection/rank-daily', async (req: Request, res: Response) => {
    try {
      const { run_date, etfs } = req.body as {
        run_date?: string;
        d_base?: number;
        etfs?: RankDailyInputEtf[];
      };

      if (typeof run_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(run_date)) {
        return res.status(400).json({ error: 'Invalid run_date. Expected YYYY-MM-DD.' });
      }
      const check = sanitizeEtfsList(etfs, 100);
      if (check.ok === false) {
        return res.status(400).json({ error: check.error });
      }
      const sanitizedEtfs = check.data;

      const startedAtMs = Date.now();
      const tradeResolution = resolveNseTradeDate(run_date);
      const effectiveTradeDate = tradeResolution.effectiveTradeDate;

      const universeFingerprintSource =
        `${effectiveTradeDate}|` +
        sanitizedEtfs
          .map((e) => `${e.symbol}:${e.close_px}:${e.inav_px ?? '-'}:${e.rsi_2 ?? '-'}`)
          .sort()
          .join(';');
      const universeHash = crypto
        .createHash('sha256')
        .update(universeFingerprintSource)
        .digest('hex')
        .slice(0, 16);

      const ai = getGeminiClient();

      // Phase 1: Dedicated Live News & Macro Research Call
      const macroCall = await callGeminiWithFallback<{
        macro_regime_headline?: string;
        news_catalysts_checked?: string[];
        sector_stance_brief?: string;
        macro_veto_sectors?: string[];
      }>(ai, {
        contents: buildMacroPrompt(tradeResolution),
        schema: MACRO_SCHEMA,
        preferSearch: true,
      });

      const { groundingSources, searchQueries, groundedClaimsCount } = extractGroundingMetadata(
        macroCall.rawResponse
      );
      const usedModel = macroCall.model;
      const searchGrounded = macroCall.searchGrounded;
      const macroHeadline = String(
        macroCall.parsed.macro_regime_headline ||
          `ContextSix-ETF Daily Regime Assessment (${effectiveTradeDate})`
      ).slice(0, 400);
      const newsCatalysts = (
        Array.isArray(macroCall.parsed.news_catalysts_checked)
          ? macroCall.parsed.news_catalysts_checked
          : []
      )
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim().slice(0, 200))
        .slice(0, 12);
      const sectorBrief = String(macroCall.parsed.sector_stance_brief || '').slice(0, 900);
      const macroVetoSectors = Array.isArray(macroCall.parsed.macro_veto_sectors)
        ? macroCall.parsed.macro_veto_sectors.map((s) => String(s)).slice(0, 6)
        : [];

      // Phase 2: Parallel Batched Full-Universe Scoring
      const BATCH_SIZE = 25;
      const batches: RankDailyInputEtf[][] = [];
      for (let i = 0; i < sanitizedEtfs.length; i += BATCH_SIZE) {
        batches.push(sanitizedEtfs.slice(i, i + BATCH_SIZE));
      }

      const batchResults = await Promise.all(
        batches.map((batchEtfs, idx) =>
          callGeminiWithFallback<{ ranked_etfs?: RankedETF[] }>(ai, {
            contents: buildBatchScoringPrompt({
              effectiveTradeDate,
              effectiveDayLabel: tradeResolution.effectiveDayLabel,
              batchLabel: `Batch ${idx + 1}/${batches.length}`,
              macroHeadline,
              newsCatalysts,
              sectorBrief,
              macroVetoSectors,
              batchEtfs,
            }),
            schema: BATCH_SCHEMA,
            preferSearch: false,
          })
        )
      );

      const premiumMap = new Map<string, number>();
      const etfBySymbol = new Map<string, RankDailyInputEtf>();
      for (const e of sanitizedEtfs) {
        const prem = e.inav_px && e.inav_px > 0 ? ((e.close_px - e.inav_px) / e.inav_px) * 100 : 0;
        premiumMap.set(e.symbol, prem);
        etfBySymbol.set(e.symbol, e);
      }

      const bySymbol = new Map<string, RankedETF>();
      const ingestRankedItems = (items: RankedETF[]) => {
        for (const item of items) {
          if (item && typeof item.symbol === 'string') {
            const sym = item.symbol.trim().toUpperCase();
            if (premiumMap.has(sym) && !bySymbol.has(sym)) {
              bySymbol.set(sym, {
                symbol: sym,
                rank_order: Number(item.rank_order) || 999,
                context_score: Math.max(0, Math.min(100, r2(Number(item.context_score) || 0))),
                macro_veto_flag: Boolean(item.macro_veto_flag),
                inav_veto_flag: Boolean(item.inav_veto_flag),
                veto_reason: item.veto_reason ? String(item.veto_reason).slice(0, 220) : null,
                macro_summary: String(item.macro_summary || '').slice(0, 260),
                micro_sector_driver: String(item.micro_sector_driver || '').slice(0, 260),
                etf_flow_note: String(item.etf_flow_note || '').slice(0, 260),
                ai_verified: true,
              });
            }
          }
        }
      };

      for (const resObj of batchResults) {
        if (Array.isArray(resObj.parsed.ranked_etfs)) {
          ingestRankedItems(resObj.parsed.ranked_etfs);
        }
      }

      let passesExecuted = 1;
      const missingAfterBatches = sanitizedEtfs.filter((e) => !bySymbol.has(e.symbol));
      if (missingAfterBatches.length > 0 && missingAfterBatches.length < sanitizedEtfs.length) {
        try {
          passesExecuted = 2;
          const completionCall = await callGeminiWithFallback<{ ranked_etfs?: RankedETF[] }>(ai, {
            contents: buildBatchScoringPrompt({
              effectiveTradeDate,
              effectiveDayLabel: tradeResolution.effectiveDayLabel,
              batchLabel: 'Completion Pass',
              macroHeadline,
              newsCatalysts,
              sectorBrief,
              macroVetoSectors,
              batchEtfs: missingAfterBatches,
            }),
            schema: BATCH_SCHEMA,
            preferSearch: false,
          });
          if (Array.isArray(completionCall.parsed.ranked_etfs)) {
            ingestRankedItems(completionCall.parsed.ranked_etfs);
          }
        } catch {
          // Remaining omitted tickers are transparently flagged ai_verified: false below
        }
      }

      const aiScoredCount = bySymbol.size;
      const backfilledSymbols: string[] = [];

      for (const e of sanitizedEtfs) {
        if (!bySymbol.has(e.symbol)) {
          backfilledSymbols.push(e.symbol);
          const prem = premiumMap.get(e.symbol) ?? 0;
          const autoInavVeto = Boolean(e.is_overseas && prem > 2.5);
          bySymbol.set(e.symbol, {
            symbol: e.symbol,
            rank_order: sanitizedEtfs.length,
            context_score: 50,
            macro_veto_flag: false,
            inav_veto_flag: autoInavVeto,
            veto_reason: autoInavVeto
              ? `Elevated overseas iNAV premium (${prem.toFixed(2)}%)`
              : null,
            macro_summary: 'Not returned by AI pass; neutral baseline applied.',
            micro_sector_driver: `${e.category} tracking ${e.name}.`,
            etf_flow_note: `Observed iNAV spread ${prem.toFixed(2)}%.`,
            ai_verified: false,
          });
        }
      }

      const sorted = Array.from(bySymbol.values()).sort((a, b) => {
        if (b.context_score !== a.context_score) return b.context_score - a.context_score;
        const aVeto = a.macro_veto_flag || a.inav_veto_flag ? 1 : 0;
        const bVeto = b.macro_veto_flag || b.inav_veto_flag ? 1 : 0;
        if (aVeto !== bVeto) return aVeto - bVeto;
        const aPrem = Math.abs(premiumMap.get(a.symbol) ?? 0);
        const bPrem = Math.abs(premiumMap.get(b.symbol) ?? 0);
        if (aPrem !== bPrem) return aPrem - bPrem;
        return a.symbol.localeCompare(b.symbol);
      });

      const finalRanked: RankedETF[] = sorted.map((item, idx) => ({
        ...item,
        rank_order: idx + 1,
      }));

      const scoresAsc = finalRanked.map((r) => r.context_score).sort((a, b) => a - b);
      const scoreMin = scoresAsc[0] ?? 0;
      const scoreMax = scoresAsc[scoresAsc.length - 1] ?? 0;
      const mid = Math.floor(scoresAsc.length / 2);
      const scoreMedian =
        scoresAsc.length === 0
          ? 0
          : scoresAsc.length % 2 === 1
          ? scoresAsc[mid]
          : r2((scoresAsc[mid - 1] + scoresAsc[mid]) / 2);
      const uniqueScoreCount = new Set(finalRanked.map((r) => r.context_score)).size;

      const macroVetoCount = finalRanked.filter((r) => r.macro_veto_flag).length;
      const inavVetoCount = finalRanked.filter((r) => r.inav_veto_flag).length;
      const eligibleList = finalRanked.filter((r) => !r.macro_veto_flag && !r.inav_veto_flag);
      const top5Eligible = eligibleList.slice(0, 5);
      const top5AvgScore =
        top5Eligible.length > 0
          ? r2(top5Eligible.reduce((s, x) => s + x.context_score, 0) / top5Eligible.length)
          : 0;

      const catGroups = new Map<string, RankedETF[]>();
      for (const item of finalRanked) {
        const cat = etfBySymbol.get(item.symbol)?.category || 'Broad';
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
      const top5SelectionThesis = `Top 5 eligible picks averaged ${top5AvgScore.toFixed(1)} (+${r2(top5AvgScore - scoreMedian).toFixed(1)} pts above universe median ${scoreMedian.toFixed(1)}) after filtering ${macroVetoCount} macro vetoes and ${inavVetoCount} overseas iNAV vetoes. Leaders: ${top5SummaryLines}`.slice(
        0,
        1000
      );

      const latencyMs = Math.max(0, Math.min(600000, Date.now() - startedAtMs));

      const auditReport: SignalAuditReport = {
        requestedDate: tradeResolution.requestedDate,
        effectiveTradeDate,
        isMarketClosed: tradeResolution.isMarketClosed,
        closureReason: (tradeResolution.closureReason ?? '').slice(0, 120),
        searchGrounded,
        passesExecuted,
        submittedCount: sanitizedEtfs.length,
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
        groundedClaimsCount: Math.min(1000, groundedClaimsCount),
        searchQueries,
        newsCatalysts,
        top5SelectionThesis,
        categoryBreakdown,
        universeHash,
        latencyMs,
        evaluatedAtIso: new Date().toISOString(),
      };

      return res.json({
        run_date: effectiveTradeDate,
        requested_date: tradeResolution.requestedDate,
        effective_trade_date: effectiveTradeDate,
        is_market_closed: tradeResolution.isMarketClosed,
        closure_reason: tradeResolution.closureReason,
        macro_regime_headline: macroHeadline,
        gemini_model: searchGrounded ? usedModel : `${usedModel} (no-search fallback)`,
        search_grounded: searchGrounded,
        ranked_etfs: finalRanked,
        grounding_sources: groundingSources,
        audit_report: auditReport,
      });
    } catch (err: unknown) {
      return sendGeminiErrorResponse(res, err, 'ContextSix-ETF rank-daily error');
    }
  });

  /**
   * Skill 2: DD3X-PARKING (Allocation)
   * POST /api/v1/allocation/decide-daily
   */
  app.post('/api/v1/allocation/decide-daily', (req: Request, res: Response) => {
    try {
      const {
        d_base = 4000,
        cap_multiplier = 3.0,
        dip_trigger_pct = 3.0,
        target_profit_pct = 6.0,
        liquid_symbol = 'LIQUIDBEES',
        min_entry_score = 60,
        min_dip_score = 55,
        parked_reserve_inr = 0,
        avoid_peak_revisit = true,
        max_etfs_per_theme = 1,
        theme_by_symbol,
        ranked_etfs,
        prices,
        open_lots = [],
      } = req.body;

      if (!isFiniteNumber(d_base) || d_base <= 0) {
        return res.status(400).json({ error: 'd_base must be a positive number.' });
      }
      if (!isFiniteNumber(cap_multiplier) || cap_multiplier < 1) {
        return res.status(400).json({ error: 'cap_multiplier must be >= 1.' });
      }
      if (!isFiniteNumber(dip_trigger_pct) || dip_trigger_pct <= 0) {
        return res.status(400).json({ error: 'dip_trigger_pct must be > 0.' });
      }
      if (!Array.isArray(ranked_etfs)) {
        return res.status(400).json({ error: 'ranked_etfs must be an array.' });
      }
      if (!prices || typeof prices !== 'object') {
        return res.status(400).json({ error: 'prices map is required.' });
      }
      if (!Array.isArray(open_lots)) {
        return res.status(400).json({ error: 'open_lots must be an array.' });
      }

      const decision = evaluateDD3XSignal({
        d_base,
        cap_multiplier,
        dip_trigger_pct,
        target_profit_pct,
        liquid_symbol: liquid_symbol === 'LIQUIDCASE' ? 'LIQUIDCASE' : 'LIQUIDBEES',
        min_entry_score: isFiniteNumber(min_entry_score) ? min_entry_score : 60,
        min_dip_score: isFiniteNumber(min_dip_score) ? min_dip_score : 55,
        parked_reserve_inr: isFiniteNumber(parked_reserve_inr) ? Math.max(0, parked_reserve_inr) : 0,
        avoid_peak_revisit: avoid_peak_revisit !== false,
        max_etfs_per_theme: isFiniteNumber(max_etfs_per_theme)
          ? Math.max(0, Math.min(5, Math.round(max_etfs_per_theme)))
          : 1,
        theme_by_symbol:
          theme_by_symbol && typeof theme_by_symbol === 'object'
            ? (theme_by_symbol as Record<string, string>)
            : undefined,
        ranked_etfs,
        prices,
        open_lots,
      });

      return res.json(decision);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Allocation calculation failed.';
      return res.status(500).json({ error: msg });
    }
  });

  /**
   * Skill 3: CapitalGrid-ETF Ledger — Exit Proceeds & 60/30/10 Waterfall
   * POST /api/v1/ledger/settle-exit-6pct
   */
  app.post('/api/v1/ledger/settle-exit-6pct', (req: Request, res: Response) => {
    try {
      const {
        symbol,
        buy_cost,
        exit_val,
        stt_rate = 0.001,
        other_fee_rate = 0.0005,
        stcg_rate = 0.2,
        unrecovered_ai_cost = 0,
        split_reinvest_pct = 0.6,
        split_dividend_pct = 0.3,
        split_ai_reserve_pct = 0.1,
      } = req.body;

      if (typeof symbol !== 'string' || !symbol.trim()) {
        return res.status(400).json({ error: 'symbol is required.' });
      }
      if (!isFiniteNumber(buy_cost) || buy_cost <= 0 || !isFiniteNumber(exit_val) || exit_val <= 0) {
        return res.status(400).json({ error: 'buy_cost and exit_val must be positive numbers.' });
      }

      const result = calculateExitWaterfall({
        symbol: symbol.trim().toUpperCase(),
        buy_cost,
        exit_val,
        stt_rate,
        other_fee_rate,
        stcg_rate,
        unrecovered_ai_cost,
        split_reinvest_pct,
        split_dividend_pct,
        split_ai_reserve_pct,
      });

      return res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Exit settlement calculation failed.';
      return res.status(500).json({ error: msg });
    }
  });

  /**
   * Skill 3: CapitalGrid-ETF Ledger — Monthly AI Cost Deduction
   * POST /api/v1/ledger/ai-cost
   */
  app.post('/api/v1/ledger/ai-cost', (req: Request, res: Response) => {
    try {
      const {
        monthly_cost = 2000,
        ai_reserve_pool = 0,
        reinvest_pool = 0,
        current_unrecovered_ai_cost = 0,
      } = req.body;

      if (!isFiniteNumber(monthly_cost) || monthly_cost < 0) {
        return res.status(400).json({ error: 'monthly_cost must be >= 0.' });
      }

      const result = calculateAiCostDeduction({
        monthly_cost,
        ai_reserve_pool: isFiniteNumber(ai_reserve_pool) ? ai_reserve_pool : 0,
        reinvest_pool: isFiniteNumber(reinvest_pool) ? reinvest_pool : 0,
        current_unrecovered_ai_cost: isFiniteNumber(current_unrecovered_ai_cost)
          ? current_unrecovered_ai_cost
          : 0,
      });
      return res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'AI cost calculation failed.';
      return res.status(500).json({ error: msg });
    }
  });

  /**
   * Skill 3: CapitalGrid-ETF Ledger — Partner Unitized NAV Subscription
   * POST /api/v1/ledger/partners/subscribe
   */
  app.post('/api/v1/ledger/partners/subscribe', (req: Request, res: Response) => {
    try {
      const { partner_name, capital_added, current_fund_nav, current_total_units } = req.body;
      if (typeof partner_name !== 'string' || !partner_name.trim()) {
        return res.status(400).json({ error: 'partner_name is required.' });
      }
      if (!isFiniteNumber(capital_added) || capital_added <= 0) {
        return res.status(400).json({ error: 'capital_added must be positive.' });
      }
      if (!isFiniteNumber(current_fund_nav) || !isFiniteNumber(current_total_units)) {
        return res.status(400).json({ error: 'current_fund_nav and current_total_units must be numbers.' });
      }

      const result = calculatePartnerSubscription({
        partner_name: partner_name.trim().slice(0, 100),
        capital_added,
        current_fund_nav,
        current_total_units,
      });

      return res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Subscription calculation failed.';
      return res.status(500).json({ error: msg });
    }
  });

  /**
   * Skill 3: CapitalGrid-ETF Ledger — Partner Exit / Unit Redemption
   * POST /api/v1/ledger/partners/exit
   */
  app.post('/api/v1/ledger/partners/exit', (req: Request, res: Response) => {
    try {
      const {
        partner_name,
        contributed_capital,
        units_held,
        cumulative_dividends_paid = 0,
        nav_per_unit,
        available_liquid_balance = 0,
      } = req.body;

      if (typeof partner_name !== 'string' || !partner_name.trim()) {
        return res.status(400).json({ error: 'partner_name is required.' });
      }
      if (
        !isFiniteNumber(contributed_capital) ||
        !isFiniteNumber(units_held) ||
        !isFiniteNumber(nav_per_unit) ||
        nav_per_unit <= 0
      ) {
        return res.status(400).json({ error: 'Valid contributed_capital, units_held, and nav_per_unit are required.' });
      }

      const result = calculatePartnerExit({
        partner_name: partner_name.trim().slice(0, 100),
        contributed_capital,
        units_held,
        cumulative_dividends_paid: isFiniteNumber(cumulative_dividends_paid)
          ? cumulative_dividends_paid
          : 0,
        nav_per_unit,
        available_liquid_balance: isFiniteNumber(available_liquid_balance)
          ? available_liquid_balance
          : 0,
      });

      return res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Partner exit calculation failed.';
      return res.status(500).json({ error: msg });
    }
  });

  /**
   * Skill 4: Historical Model Backtest & Simulation (Real NSE Daily Historical Prices)
   * POST /api/v1/simulation/run
   */
  let historicalCache: {
    fetchedAtMs: number;
    warmupFromDate: string;
    barsBySymbol: Map<string, DailyBar[]>;
    metaBySymbol: Map<string, HistoricalEtfMeta>;
    unavailableSymbols: string[];
    requestedCount: number;
  } | null = null;

  const fetchYahooSeries = async (
    ticker: string,
    period1Sec: number,
    period2Sec: number
  ): Promise<DailyBar[] | null> => {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?period1=${period1Sec}&period2=${period2Sec}&interval=1d`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CapitalGridETF/1.0)' },
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      chart?: {
        result?: Array<{
          timestamp?: number[];
          indicators?: {
            quote?: Array<{
              close?: Array<number | null>;
              high?: Array<number | null>;
              low?: Array<number | null>;
              volume?: Array<number | null>;
            }>;
          };
        }>;
      };
    };
    const res = json?.chart?.result?.[0];
    const timestamps = res?.timestamp ?? [];
    const quote = res?.indicators?.quote?.[0];
    const closes = quote?.close ?? [];
    const highs = quote?.high ?? [];
    const lows = quote?.low ?? [];
    const volumes = quote?.volume ?? [];
    if (timestamps.length === 0 || closes.length === 0) return null;

    const byDate = new Map<string, DailyBar>();
    for (let i = 0; i < timestamps.length; i++) {
      const c = closes[i];
      if (typeof c !== 'number' || !Number.isFinite(c) || c <= 0) continue;
      // Convert epoch seconds to IST trading date (UTC+5:30)
      const istMs = timestamps[i] * 1000 + 330 * 60 * 1000;
      const dateStr = new Date(istMs).toISOString().slice(0, 10);
      const h = typeof highs[i] === 'number' && Number.isFinite(highs[i]) && highs[i]! > 0 ? highs[i]! : c;
      const l = typeof lows[i] === 'number' && Number.isFinite(lows[i]) && lows[i]! > 0 ? lows[i]! : c;
      const v = typeof volumes[i] === 'number' && Number.isFinite(volumes[i]) && volumes[i]! >= 0 ? volumes[i]! : 0;
      byDate.set(dateStr, {
        date: dateStr,
        close: c,
        high: Math.max(h, c),
        low: Math.min(l, c),
        volume: v,
      });
    }
    const bars = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
    return bars.length >= 20 ? bars : null;
  };

  const loadHistoricalUniverse = async (warmupFromDate: string) => {
    const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
    if (
      historicalCache &&
      Date.now() - historicalCache.fetchedAtMs < CACHE_TTL_MS &&
      historicalCache.warmupFromDate <= warmupFromDate
    ) {
      return { ...historicalCache, cached: true };
    }

    const period1Sec = Math.floor(Date.parse(`${warmupFromDate}T00:00:00Z`) / 1000);
    const period2Sec = Math.floor(Date.now() / 1000) + 86400;

    const barsBySymbol = new Map<string, DailyBar[]>();
    const metaBySymbol = new Map<string, HistoricalEtfMeta>();
    const unavailableSymbols: string[] = [];

    const universe = DEFAULT_NSE_ETF_UNIVERSE;
    const CONCURRENCY = 12;

    for (let i = 0; i < universe.length; i += CONCURRENCY) {
      const chunk = universe.slice(i, i + CONCURRENCY);
      await Promise.all(
        chunk.map(async (etf) => {
          try {
            let bars = await fetchYahooSeries(`${etf.symbol}.NS`, period1Sec, period2Sec);
            if (!bars) {
              bars = await fetchYahooSeries(`${etf.symbol}.BO`, period1Sec, period2Sec);
            }
            if (bars && bars.length >= 20) {
              barsBySymbol.set(etf.symbol, bars);
              metaBySymbol.set(etf.symbol, {
                symbol: etf.symbol,
                name: etf.name,
                category: etf.category,
                underlyingIndex: etf.underlyingIndex,
                isOverseas: etf.isOverseas,
              });
            } else {
              unavailableSymbols.push(etf.symbol);
            }
          } catch {
            unavailableSymbols.push(etf.symbol);
          }
        })
      );
    }

    if (barsBySymbol.size < 10) {
      throw new Error('Unable to load sufficient NSE historical ETF price data.');
    }

    historicalCache = {
      fetchedAtMs: Date.now(),
      warmupFromDate,
      barsBySymbol,
      metaBySymbol,
      unavailableSymbols,
      requestedCount: universe.length,
    };

    return { ...historicalCache, cached: false };
  };

  let liveTechInFlight: Promise<Map<string, LiveTechnicalSnapshot>> | null = null;
  let liveTechCache: {
    asOfDate: string;
    fetchedAtMs: number;
    snapshots: Map<string, LiveTechnicalSnapshot>;
  } | null = null;

  async function getLiveTechnicalSnapshots(
    effectiveTradeDate: string
  ): Promise<Map<string, LiveTechnicalSnapshot>> {
    const TTL_MS = 30 * 60 * 1000;
    if (
      liveTechCache &&
      liveTechCache.asOfDate === effectiveTradeDate &&
      Date.now() - liveTechCache.fetchedAtMs < TTL_MS
    ) {
      return liveTechCache.snapshots;
    }
    if (liveTechInFlight) {
      return liveTechInFlight;
    }
    liveTechInFlight = (async () => {
      try {
        const dt = new Date(`${effectiveTradeDate}T00:00:00Z`);
        dt.setUTCMonth(dt.getUTCMonth() - 12);
        const warmupFromDate = dt.toISOString().slice(0, 10);
        const loaded = await loadHistoricalUniverse(warmupFromDate);
        const snapshots = computeTechnicalSnapshotsAsOf(effectiveTradeDate, loaded.barsBySymbol);
        liveTechCache = {
          asOfDate: effectiveTradeDate,
          fetchedAtMs: Date.now(),
          snapshots,
        };
        return snapshots;
      } catch (err) {
        console.warn(
          'Live technical snapshot enrichment unavailable (continuing with workspace quotes):',
          err instanceof Error ? err.message : String(err)
        );
        return new Map<string, LiveTechnicalSnapshot>();
      } finally {
        liveTechInFlight = null;
      }
    })();
    return liveTechInFlight;
  }

  app.post('/api/v1/simulation/run', async (req: Request, res: Response) => {
    try {
      const computeStartMs = Date.now();
      const body = req.body as Partial<SimulationParams>;
      const startDate =
        typeof body.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.startDate)
          ? body.startDate
          : '2025-01-01';
      const defaultEnd = resolveNseTradeDate(new Date().toISOString().slice(0, 10)).effectiveTradeDate;
      const endDate =
        typeof body.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.endDate)
          ? body.endDate
          : defaultEnd;

      if (startDate >= endDate) {
        return res.status(400).json({ error: 'startDate must be earlier than endDate.' });
      }

      const entryCount = isFiniteNumber(body.entryCount)
        ? Math.max(1, Math.min(200, Math.round(body.entryCount)))
        : 25;
      const trancheSize = isFiniteNumber(body.trancheSize)
        ? Math.max(500, Math.min(500000, r2(body.trancheSize)))
        : 4000;
      const targetProfitPct = isFiniteNumber(body.targetProfitPct)
        ? Math.max(1, Math.min(50, r2(body.targetProfitPct)))
        : 6.0;
      const dipTriggerPct = isFiniteNumber(body.dipTriggerPct)
        ? Math.max(0.5, Math.min(25, r2(body.dipTriggerPct)))
        : 5.0;
      const capMultiplier = isFiniteNumber(body.capMultiplier)
        ? Math.max(1, Math.min(10, r2(body.capMultiplier)))
        : 3.0;
      const minEntryScore = isFiniteNumber(body.minEntryScore)
        ? Math.max(0, Math.min(95, r2(body.minEntryScore)))
        : 60;
      const minDipScore = isFiniteNumber(body.minDipScore)
        ? Math.max(0, Math.min(95, r2(body.minDipScore)))
        : 55;
      const minTurnoverCr = isFiniteNumber(body.minTurnoverCr)
        ? Math.max(0, Math.min(50, r2(body.minTurnoverCr)))
        : 1.5;
      const maxRsi14 = isFiniteNumber(body.maxRsi14)
        ? Math.max(0, Math.min(95, Math.round(body.maxRsi14)))
        : 70;
      const validStretchModes = new Set([
        'FIXED_TARGET',
        'ELITE_SMA10_UNCAPPED',
        'ELITE_SMA10_CAP10',
        'ELITE_SMA10_CAP12',
      ]);
      const profitStretchMode =
        typeof body.profitStretchMode === 'string' &&
        validStretchModes.has(body.profitStretchMode)
          ? (body.profitStretchMode as SimulationParams['profitStretchMode'])
          : 'ELITE_SMA10_UNCAPPED';
      const maxEtfsPerTheme = isFiniteNumber(body.maxEtfsPerTheme)
        ? Math.max(0, Math.min(5, Math.round(body.maxEtfsPerTheme)))
        : 1;

      const params: SimulationParams = {
        startDate,
        endDate,
        entryCount,
        trancheSize,
        mode: body.mode === 'FIXED_ENTRIES' ? 'FIXED_ENTRIES' : 'RECYCLE_POOL',
        targetProfitPct,
        dipTriggerPct,
        capMultiplier,
        minEntryScore,
        minDipScore,
        minTurnoverCr,
        maxRsi14,
        profitStretchMode,
        maxEtfsPerTheme,
        excludeOverseas: body.excludeOverseas !== false,
        useIntradayLimitFill: body.useIntradayLimitFill !== false,
        allowParkedMultiDip: body.allowParkedMultiDip !== false,
        includeFriction: body.includeFriction !== false,
        includeStcgTax: Boolean(body.includeStcgTax),
        includeLiquidYield: body.includeLiquidYield !== false,
      };

      // Warm up 200-SMA by loading ~11 months before startDate
      const startDateObj = new Date(`${startDate}T00:00:00Z`);
      startDateObj.setUTCMonth(startDateObj.getUTCMonth() - 11);
      const warmupFromDate = startDateObj.toISOString().slice(0, 10);

      const loaded = await loadHistoricalUniverse(warmupFromDate);

      const report = runHistoricalSimulation(
        params,
        {
          metaBySymbol: loaded.metaBySymbol,
          barsBySymbol: loaded.barsBySymbol,
        },
        {
          provider: 'NSE Daily OHLCV Feed (Yahoo Finance .NS)',
          requestedEtfsCount: loaded.requestedCount,
          unavailableSymbols: loaded.unavailableSymbols,
          cached: loaded.cached,
          computeStartMs,
        }
      );

      return res.json(report);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Historical simulation failed.';
      console.error('Simulation run error:', msg);
      return res.status(502).json({ error: msg });
    }
  });

  // =========================================================================
  // PRE-MARKET STRICT NEWS INTELLIGENCE & AUDIT ENGINE
  // Layer 1: Live Indian & Global Pre-Market Wire Reader (ET Markets, Livemint,
  //          Business Standard, ET Commodities/Economy, Google News India RSS)
  // Layer 2: Gemini Structured Synthesis -> What We Read / What We Understood /
  //          How It Helps Our Model + Anti-Greed Hold/Stretch Guidance
  // =========================================================================
  interface LiveWireArticle {
    id: string;
    source: string;
    title: string;
    summary: string;
    url: string;
    publishedAt: string;
    publishedMs: number;
    feedCategory: string;
  }

  const decodeXmlText = (raw: string): string => {
    return raw
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
      .replace(/\s+/g, ' ')
      .trim();
  };

  const extractXmlTag = (block: string, tag: string): string => {
    const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
    return m ? decodeXmlText(m[1]) : '';
  };

  const parseRssItems = (
    xml: string,
    defaultSource: string,
    feedCategory: string
  ): Omit<LiveWireArticle, 'id'>[] => {
    const items: Omit<LiveWireArticle, 'id'>[] = [];
    const blocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
    for (const block of blocks.slice(0, 20)) {
      const title = extractXmlTag(block, 'title');
      const link = extractXmlTag(block, 'link');
      const pubDate = extractXmlTag(block, 'pubDate');
      const desc = extractXmlTag(block, 'description');
      const explicitSource = extractXmlTag(block, 'source');
      if (!title || !link || !/^https?:\/\//i.test(link)) continue;
      const parsedMs = pubDate ? Date.parse(pubDate) : NaN;
      const publishedMs = Number.isFinite(parsedMs) ? parsedMs : Date.now();
      items.push({
        source: (explicitSource || defaultSource).slice(0, 80),
        title: title.slice(0, 220),
        summary: desc.slice(0, 320),
        url: link.slice(0, 500),
        publishedAt: pubDate || new Date(publishedMs).toUTCString(),
        publishedMs,
        feedCategory,
      });
    }
    return items;
  };

  const fetchLivePreMarketWire = async (
    focusThemes: string[]
  ): Promise<{ articles: LiveWireArticle[]; queriesUsed: string[] }> => {
    const staticFeeds: Array<{ name: string; category: string; url: string }> = [
      {
        name: 'Economic Times Markets',
        category: 'Markets & Global Cues',
        url: 'https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms',
      },
      {
        name: 'Livemint Markets',
        category: 'India & Global Markets',
        url: 'https://www.livemint.com/rss/markets',
      },
      {
        name: 'Business Standard Markets',
        category: 'FII/DII & NSE Equities',
        url: 'https://www.business-standard.com/rss/markets-106.rss',
      },
      {
        name: 'Economic Times Commodities',
        category: 'Gold, Silver, Crude & Metals',
        url: 'https://economictimes.indiatimes.com/markets/commodities/rssfeeds/1808152121.cms',
      },
      {
        name: 'Economic Times Economy',
        category: 'India Macro & RBI',
        url: 'https://economictimes.indiatimes.com/news/economy/rssfeeds/1373380680.cms',
      },
    ];

    // Add targeted Google News India queries for held/focus ETF themes
    const cleanThemes = focusThemes
      .map((t) => t.replace(/_/g, ' ').trim())
      .filter((t) => t.length >= 2 && t.toLowerCase() !== 'etf')
      .slice(0, 3);
    const dynamicFeeds = cleanThemes.map((theme) => {
      const q = `${theme} India NSE stock market`;
      return {
        name: `Google News India (${theme})`,
        category: `Sector: ${theme}`,
        queryLabel: q,
        url: `https://news.google.com/rss/search?q=${encodeURIComponent(q + ' when:3d')}&hl=en-IN&gl=IN&ceid=IN:en`,
      };
    });

    const queriesUsed = [
      ...staticFeeds.map((f) => `${f.name} (${f.category})`),
      ...dynamicFeeds.map((f) => `Google News India: ${f.queryLabel}`),
    ];

    const allFeeds = [
      ...staticFeeds.map((f) => ({ name: f.name, category: f.category, url: f.url })),
      ...dynamicFeeds.map((f) => ({ name: f.name, category: f.category, url: f.url })),
    ];

    const fetched = await Promise.all(
      allFeeds.map(async (feed) => {
        try {
          const resp = await fetch(feed.url, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (compatible; CapitalGridNewsBot/1.0)',
              Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
            },
            signal: AbortSignal.timeout(4500),
          });
          if (!resp.ok) return [] as Omit<LiveWireArticle, 'id'>[];
          const xml = await resp.text();
          return parseRssItems(xml, feed.name, feed.category);
        } catch {
          return [] as Omit<LiveWireArticle, 'id'>[];
        }
      })
    );

    const nowMs = Date.now();
    const maxAgeMs = 96 * 60 * 60 * 1000; // last 4 days (covers Monday pre-market after weekend)
    const seenTitleKeys = new Set<string>();
    const rawCombined: Omit<LiveWireArticle, 'id'>[] = [];

    for (const batch of fetched) {
      for (const item of batch) {
        if (nowMs - item.publishedMs > maxAgeMs) continue;
        // Skip generic trivia/penny stock clickbait that adds noise
        if (/penny stock|horoscope|quiz|crossword|ipo allotment/i.test(item.title)) continue;
        const key = item.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 48);
        if (!key || seenTitleKeys.has(key)) continue;
        seenTitleKeys.add(key);
        rawCombined.push(item);
      }
    }

    // Sort newest-first and keep a balanced multi-wire set of up to 28 live articles
    rawCombined.sort((a, b) => b.publishedMs - a.publishedMs);
    const selected: LiveWireArticle[] = [];
    const perSourceCount = new Map<string, number>();

    for (const item of rawCombined) {
      const cnt = perSourceCount.get(item.source) ?? 0;
      if (cnt >= 7 && selected.length >= 16) continue;
      perSourceCount.set(item.source, cnt + 1);
      selected.push({
        ...item,
        id: `A${selected.length + 1}`,
      });
      if (selected.length >= 28) break;
    }

    return { articles: selected, queriesUsed };
  };

  const PREMARKET_NEWS_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      market_regime_headline: { type: Type.STRING },
      global_cues_summary: { type: Type.STRING },
      india_macro_summary: { type: Type.STRING },
      overall_risk_stance: { type: Type.STRING },
      anti_greed_policy_note: { type: Type.STRING },
      news_items: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            article_id: { type: Type.STRING, nullable: true },
            headline: { type: Type.STRING },
            source_title: { type: Type.STRING },
            published_tag: { type: Type.STRING },
            what_we_read: { type: Type.STRING },
            what_we_understood: { type: Type.STRING },
            how_it_helps_model: { type: Type.STRING },
            impact_action: { type: Type.STRING },
            impacted_themes: { type: Type.ARRAY, items: { type: Type.STRING } },
            impacted_symbols: { type: Type.ARRAY, items: { type: Type.STRING } },
            confidence: { type: Type.STRING },
          },
          required: [
            'headline',
            'source_title',
            'published_tag',
            'what_we_read',
            'what_we_understood',
            'how_it_helps_model',
            'impact_action',
            'impacted_themes',
            'impacted_symbols',
            'confidence',
          ],
        },
      },
      position_guidance: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            symbol: { type: Type.STRING },
            news_sentiment: { type: Type.STRING },
            stretch_action: { type: Type.STRING },
            recommended_upper_trigger_pct: { type: Type.NUMBER, nullable: true },
            protective_floor_pct: { type: Type.NUMBER, nullable: true },
            anti_greed_note: { type: Type.STRING },
            catalyst_summary: { type: Type.STRING },
          },
          required: [
            'symbol',
            'news_sentiment',
            'stretch_action',
            'anti_greed_note',
            'catalyst_summary',
          ],
        },
      },
    },
    required: [
      'market_regime_headline',
      'global_cues_summary',
      'india_macro_summary',
      'overall_risk_stance',
      'anti_greed_policy_note',
      'news_items',
      'position_guidance',
    ],
  };

  app.post('/api/v1/news/premarket-audit', async (req: Request, res: Response) => {
    try {
      const body = req.body ?? {};
      const pickupTimeIst =
        typeof body.pickup_time_ist === 'string' && /^\d{1,2}:\d{2}$/.test(body.pickup_time_ist.trim())
          ? body.pickup_time_ist.trim()
          : '08:30';
      const triggeredBy: 'PREMARKET_AUTO' | 'MANUAL_PREMARKET' | 'INTRADAY_REFRESH' =
        body.triggered_by === 'PREMARKET_AUTO' || body.triggered_by === 'INTRADAY_REFRESH'
          ? body.triggered_by
          : 'MANUAL_PREMARKET';

      const clock = getIstMarketClockStatus(pickupTimeIst);
      const auditDate =
        typeof body.audit_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.audit_date.trim())
          ? body.audit_date.trim()
          : clock.istDate;

      interface InputOpenPos {
        symbol: string;
        name?: string;
        category?: string;
        theme?: string;
        entry_px: number;
        live_px: number;
        pnl_pct: number;
        target_px: number;
      }
      interface InputCandidate {
        symbol: string;
        category?: string;
        theme?: string;
        score?: number;
      }

      const rawOpen: InputOpenPos[] = Array.isArray(body.open_positions)
        ? body.open_positions.slice(0, 30)
        : [];
      const rawCandidates: InputCandidate[] = Array.isArray(body.top_candidates)
        ? body.top_candidates.slice(0, 10)
        : [];

      const openLines =
        rawOpen.length > 0
          ? rawOpen
              .map(
                (p) =>
                  `- ${String(p.symbol).toUpperCase()} (${p.theme || p.category || 'ETF'}): Entry Rs.${Number(p.entry_px || 0).toFixed(2)}, Live Rs.${Number(p.live_px || 0).toFixed(2)}, P&L ${Number(p.pnl_pct || 0) >= 0 ? '+' : ''}${Number(p.pnl_pct || 0).toFixed(2)}%, +6% Target Rs.${Number(p.target_px || 0).toFixed(2)}`
              )
              .join('\n')
          : '- No open ETF lots currently held (100% parked in LIQUIDBEES).';

      const candidateLines =
        rawCandidates.length > 0
          ? rawCandidates
              .map(
                (c) =>
                  `- ${String(c.symbol).toUpperCase()} (${c.theme || c.category || 'ETF'}): ContextSix Score ${Number(c.score || 0).toFixed(1)}`
              )
              .join('\n')
          : '- NIFTYBEES, BANKBEES, GOLDBEES, ITBEES, PHARMABEES, METALIETF, AUTOIETF, MODEFENCE';

      const focusThemes = Array.from(
        new Set([
          ...rawOpen.map((p) => String(p.theme || p.category || '').trim()).filter(Boolean),
          ...rawCandidates.map((c) => String(c.theme || c.category || '').trim()).filter(Boolean),
        ])
      ).slice(0, 12);

      // Layer 1: Fetch real live pre-market news wire articles right now
      const { articles: wireArticles, queriesUsed: wireQueries } =
        await fetchLivePreMarketWire(focusThemes);

      const wireById = new Map<string, LiveWireArticle>();
      for (const art of wireArticles) wireById.set(art.id, art);

      const wireDigestBlock =
        wireArticles.length > 0
          ? wireArticles
              .map(
                (a) =>
                  `[${a.id}] (${a.source} | ${a.feedCategory} | ${a.publishedAt})\nHeadline: ${a.title}${a.summary ? `\nSnippet: ${a.summary}` : ''}`
              )
              .join('\n\n')
          : 'No live RSS wire articles fetched; use Google Search to read live Indian & global pre-market news.';

      const prompt = `You are the CapitalGrid-ETF Strict Pre-Market News Research & Audit Desk for Indian NSE ETF swing trading (ContextSix v1.4).

Current IST Date & Session: ${auditDate} | Clock: ${clock.istTimeHHMM} IST | Pick-up Schedule: ${clock.pickupTimeIst} IST (Pre-Market before NSE 09:15 IST open)
Window: ${clock.windowLabel}

USER'S CURRENT OPEN PORTFOLIO LOTS (Need Hold-vs-Stretch & Intraday Sell Trigger Decisions):
${openLines}

TOP RANKED BUY CANDIDATES / WATCHLIST:
${candidateLines}

FOCUS THEMES: ${focusThemes.join(', ') || 'Nifty 50, Bank Nifty, Gold/Silver, IT, Pharma, Metals, Auto, Defence, PSU, Power'}

LIVE PRE-MARKET FINANCIAL NEWS WIRE READ TODAY (${wireArticles.length} VERIFIED ARTICLES FETCHED IN REAL TIME):
${wireDigestBlock}

STRICT PRE-MARKET AUDIT PROTOCOL:
1. Base your entire audit STRICTLY on the live verified articles above (cite their exact \`article_id\` like "A1", "A4", etc.). NEVER invent fake stories or fabricate numbers not present in the wire articles.
2. Select the 6 to 9 HIGHEST-SIGNAL stories for Indian NSE ETF swing trading (covering overnight global cues, US yields/equities/Asia, FII/DII flows, crude/gold/commodities, RBI/India macro, and sector catalysts affecting our held ETFs & watchlist).
3. ANTI-GREED MODEL RULE (CRITICAL):
   - Anything above +6.0% profit is ALREADY a win. We NEVER get greedy and let a +6% winner turn red.
   - Use today's verified news to decide for EACH open lot (or top watchlist ETF if no open lots):
     * STRETCH_HIGHER (ONLY when verified news strongly supports continuation AND trend is intact — set \`recommended_upper_trigger_pct\` between 8.5 and 12.0, and \`protective_floor_pct\` at 6.0)
     * HOLD_TIGHT_FLOOR (mixed/cautious news on a lot >= +6% — tighten \`protective_floor_pct\` to 6.0 and modest \`recommended_upper_trigger_pct\` 7.5 to 8.5)
     * BOOK_6PCT_NOW (negative/risk-off/selloff/headwind news hits a lot >= +6% — override stretch and lock profit immediately at +6%+)
     * WAIT_TARGET (ETF still below +6% — explain whether today's news gives a tailwind toward hitting +6% intraday or warns of caution)

OUTPUT STRICTLY VALID JSON matching the schema:
- "market_regime_headline": Crisp 1-sentence pre-market headline summarizing today's verified wire cues for ${auditDate}.
- "global_cues_summary": 2-3 factual sentences summarizing overnight Wall Street, US Treasury yields, Asia, crude, gold cues from the live wire articles.
- "india_macro_summary": 2-3 factual sentences summarizing India/NSE outlook, FPI/FII flows, RBI/INR, and sector rotation from the live wire articles.
- "overall_risk_stance": Strictly one of "RISK_ON", "SELECTIVE", or "DEFENSIVE".
- "anti_greed_policy_note": 1-2 crisp sentences explaining today's exact profit-booking vs profit-stretch discipline based on today's news volatility.
- "news_items": Array of 6 to 9 items from the live wire above. For EACH item provide:
  * "article_id": Exact ID from the live wire above (e.g., "A1", "A3")
  * "headline": Concise headline faithfully matching the article
  * "source_title": Exact publisher name from the wire (e.g., Economic Times Markets, Livemint Markets, Business Standard Markets)
  * "published_tag": Exact date/time tag from the article (e.g., "Mon, 23 Nov · 06:53 IST")
  * "what_we_read": 1-2 strictly factual sentences stating the exact news event read from the article
  * "what_we_understood": 1-2 plain-English sentences interpreting what this means for Indian NSE ETF sectors, yields, and institutional flows
  * "how_it_helps_model": 1-2 concrete sentences explaining how this helps ContextSix v1.4 decide whether to Buy, Park Cash, Stretch above +6%, or Book at +6%
  * "impact_action": Strictly one of "HOLD_STRETCH_BOOST", "BOOK_AT_6PCT_CAUTION", "BUY_TAILWIND", "MACRO_VETO_WARNING", or "NEUTRAL_WATCH"
  * "impacted_themes": Array of 1-3 theme labels (e.g., ["Global Risk", "IT", "Gold"])
  * "impacted_symbols": Array of 1-4 relevant NSE ETF symbols from our universe (e.g., ["NIFTYBEES", "GOLDBEES", "METALIETF"])
  * "confidence": Strictly one of "HIGH", "MEDIUM", or "LOW"
- "position_guidance": Array covering EVERY open held symbol above (and if no open lots, cover the top 5 watchlist candidates). For each symbol provide:
  * "symbol": Uppercase NSE ETF symbol
  * "news_sentiment": Strictly "BULLISH", "NEUTRAL", or "BEARISH"
  * "stretch_action": Strictly "STRETCH_HIGHER", "HOLD_TIGHT_FLOOR", "BOOK_6PCT_NOW", or "WAIT_TARGET"
  * "recommended_upper_trigger_pct": Number (e.g. 9.5 or 11.0 if STRETCH_HIGHER, 7.5 if HOLD_TIGHT_FLOOR, 6.0 if BOOK_6PCT_NOW) or null
  * "protective_floor_pct": Number (e.g. 6.0 or 5.5 if above +6%) or null
  * "anti_greed_note": 1 crisp sentence applying the "anything above +6% is a win" discipline to this specific ETF using today's news
  * "catalyst_summary": 1 crisp factual sentence citing the specific live wire catalyst affecting this ETF today.`;

      const ai = getGeminiClient();
      const { parsed, model, searchGrounded: geminiSearchGrounded, rawResponse } =
        await callGeminiWithFallback<{
          market_regime_headline?: string;
          global_cues_summary?: string;
          india_macro_summary?: string;
          overall_risk_stance?: string;
          anti_greed_policy_note?: string;
          news_items?: Array<{
            article_id?: string | null;
            headline?: string;
            source_title?: string;
            published_tag?: string;
            what_we_read?: string;
            what_we_understood?: string;
            how_it_helps_model?: string;
            impact_action?: string;
            impacted_themes?: string[];
            impacted_symbols?: string[];
            confidence?: string;
          }>;
          position_guidance?: Array<{
            symbol?: string;
            news_sentiment?: string;
            stretch_action?: string;
            recommended_upper_trigger_pct?: number | null;
            protective_floor_pct?: number | null;
            anti_greed_note?: string;
            catalyst_summary?: string;
          }>;
        }>(ai, {
          contents: prompt,
          schema: PREMARKET_NEWS_SCHEMA,
          // When we already ingested >= 6 real live wire articles, use strict schema JSON mode for
          // fast, 100% structured synthesis bound to authentic publisher URLs; otherwise enable search grounding.
          preferSearch: wireArticles.length < 6,
        });

      const meta = extractGroundingMetadata(rawResponse);

      const validActions = new Set<NewsImpactAction>([
        'HOLD_STRETCH_BOOST',
        'BOOK_AT_6PCT_CAUTION',
        'BUY_TAILWIND',
        'MACRO_VETO_WARNING',
        'NEUTRAL_WATCH',
      ]);
      const validStances = new Set<NewsRiskStance>(['RISK_ON', 'SELECTIVE', 'DEFENSIVE']);
      const validStretchActions = new Set<PositionStretchNewsAction>([
        'STRETCH_HIGHER',
        'HOLD_TIGHT_FLOOR',
        'BOOK_6PCT_NOW',
        'WAIT_TARGET',
      ]);

      const matchWireOrSearchSource = (
        articleId: string | null | undefined,
        sourceTitle: string,
        headline: string,
        idx: number
      ): { title: string; url: string; publishedTagFallback: string } => {
        const cleanId = String(articleId || '')
          .trim()
          .toUpperCase()
          .replace(/^\[|\]$/g, '');
        const exactWire = cleanId ? wireById.get(cleanId) : undefined;
        if (exactWire) {
          return {
            title: exactWire.source,
            url: exactWire.url,
            publishedTagFallback: exactWire.publishedAt,
          };
        }

        // Fallback fuzzy match against live wire articles
        if (wireArticles.length > 0) {
          const needle = `${sourceTitle} ${headline}`.toLowerCase();
          const tokens = needle
            .split(/[^a-z0-9]+/)
            .filter((t) => t.length >= 4)
            .slice(0, 8);
          let best = wireArticles[idx % wireArticles.length];
          let bestScore = -1;
          for (const art of wireArticles) {
            const hay = `${art.source} ${art.title} ${art.summary}`.toLowerCase();
            let score = 0;
            for (const tk of tokens) {
              if (hay.includes(tk)) score += 1;
            }
            if (score > bestScore) {
              bestScore = score;
              best = art;
            }
          }
          return {
            title: sourceTitle || best.source,
            url: best.url,
            publishedTagFallback: best.publishedAt,
          };
        }

        if (meta.groundingSources.length > 0) {
          const src = meta.groundingSources[idx % meta.groundingSources.length];
          return {
            title: sourceTitle || src.title,
            url: src.uri,
            publishedTagFallback: auditDate,
          };
        }

        return {
          title: sourceTitle || 'Pre-Market Desk',
          url: '',
          publishedTagFallback: auditDate,
        };
      };

      const rawItems = Array.isArray(parsed.news_items) ? parsed.news_items : [];
      const items: NewsAuditItem[] = rawItems.slice(0, 15).map((raw, idx) => {
        const headline = String(raw?.headline || `Pre-Market Item #${idx + 1}`).trim().slice(0, 220);
        const srcTitle = String(raw?.source_title || '').trim();
        const matched = matchWireOrSearchSource(raw?.article_id, srcTitle, headline, idx);
        const actionRaw = String(raw?.impact_action || 'NEUTRAL_WATCH').trim().toUpperCase() as NewsImpactAction;
        const confRaw = String(raw?.confidence || 'MEDIUM').trim().toUpperCase();
        return {
          id: `news_${idx + 1}`,
          headline,
          sourceTitle: matched.title.slice(0, 140),
          sourceUrl: matched.url.slice(0, 500),
          publishedTag: String(raw?.published_tag || matched.publishedTagFallback || auditDate)
            .trim()
            .slice(0, 60),
          whatWeRead: String(raw?.what_we_read || '').trim().slice(0, 500),
          whatWeUnderstood: String(raw?.what_we_understood || '').trim().slice(0, 500),
          howItHelpsModel: String(raw?.how_it_helps_model || '').trim().slice(0, 500),
          impactAction: validActions.has(actionRaw) ? actionRaw : 'NEUTRAL_WATCH',
          impactedThemes: Array.isArray(raw?.impacted_themes)
            ? raw.impacted_themes.slice(0, 6).map((t) => String(t).trim().slice(0, 50)).filter(Boolean)
            : [],
          impactedSymbols: Array.isArray(raw?.impacted_symbols)
            ? raw.impacted_symbols
                .slice(0, 8)
                .map((s) => String(s).trim().toUpperCase().slice(0, 20))
                .filter(Boolean)
            : [],
          confidence: confRaw === 'HIGH' || confRaw === 'LOW' ? confRaw : 'MEDIUM',
        };
      });

      // Combine verified wire URLs (prioritizing cited ones first) + any Gemini Search URLs
      const seenSourceUrls = new Set<string>();
      const combinedSources: Array<{ title: string; uri: string }> = [];
      const pushSource = (title: string, uri: string) => {
        if (!uri || !/^https?:\/\//i.test(uri) || seenSourceUrls.has(uri)) return;
        seenSourceUrls.add(uri);
        if (combinedSources.length < 30) {
          combinedSources.push({
            title: title.slice(0, 140),
            uri: uri.slice(0, 500),
          });
        }
      };

      for (const it of items) {
        if (it.sourceUrl) pushSource(`${it.sourceTitle} — ${it.headline}`, it.sourceUrl);
      }
      for (const src of meta.groundingSources) {
        pushSource(src.title, src.uri);
      }
      for (const art of wireArticles) {
        pushSource(`${art.source} — ${art.title}`, art.url);
      }

      const combinedQueries = Array.from(new Set([...wireQueries, ...meta.searchQueries])).slice(0, 30);
      const isLiveGrounded = wireArticles.length > 0 || (geminiSearchGrounded && meta.groundingSources.length > 0);

      const pnlBySymbol = new Map<string, number>();
      for (const p of rawOpen) {
        const sym = String(p.symbol || '').trim().toUpperCase();
        if (sym) pnlBySymbol.set(sym, r2(Number(p.pnl_pct || 0)));
      }

      const rawGuidance = Array.isArray(parsed.position_guidance) ? parsed.position_guidance : [];
      const positionGuidance: PositionNewsGuidance[] = rawGuidance
        .slice(0, 35)
        .map((g) => {
          const sym = String(g?.symbol || '').trim().toUpperCase().slice(0, 20);
          const sentRaw = String(g?.news_sentiment || 'NEUTRAL').trim().toUpperCase();
          const stretchRaw = String(g?.stretch_action || 'WAIT_TARGET')
            .trim()
            .toUpperCase() as PositionStretchNewsAction;
          return {
            symbol: sym,
            currentPnlPct: pnlBySymbol.get(sym) ?? 0,
            newsSentiment:
              sentRaw === 'BULLISH'
                ? ('BULLISH' as const)
                : sentRaw === 'BEARISH'
                ? ('BEARISH' as const)
                : ('NEUTRAL' as const),
            stretchAction: validStretchActions.has(stretchRaw) ? stretchRaw : 'WAIT_TARGET',
            recommendedUpperTriggerPct: isFiniteNumber(g?.recommended_upper_trigger_pct)
              ? r2(Math.max(6.0, Math.min(15.0, g.recommended_upper_trigger_pct)))
              : null,
            protectiveFloorPct: isFiniteNumber(g?.protective_floor_pct)
              ? r2(Math.max(5.5, Math.min(12.0, g.protective_floor_pct)))
              : null,
            antiGreedNote: String(
              g?.anti_greed_note || 'Anything above +6.0% is already a win — lock profits on weakness.'
            )
              .trim()
              .slice(0, 320),
            catalystSummary: String(
              g?.catalyst_summary || 'No adverse sector-specific catalyst flagged.'
            )
              .trim()
              .slice(0, 320),
          };
        })
        .filter((g) => Boolean(g.symbol));

      const riskRaw = String(parsed.overall_risk_stance || 'SELECTIVE').trim().toUpperCase() as NewsRiskStance;

      return res.json({
        audit_date: auditDate,
        pickup_time_ist: clock.pickupTimeIst,
        triggered_by: triggeredBy,
        market_window_label: clock.windowLabel,
        market_regime_headline: String(
          parsed.market_regime_headline || `Pre-Market News Audit for ${auditDate}`
        )
          .trim()
          .slice(0, 400),
        global_cues_summary: String(parsed.global_cues_summary || '').trim().slice(0, 1000),
        india_macro_summary: String(parsed.india_macro_summary || '').trim().slice(0, 1000),
        overall_risk_stance: validStances.has(riskRaw) ? riskRaw : 'SELECTIVE',
        anti_greed_policy_note: String(
          parsed.anti_greed_policy_note ||
            'Anything above +6.0% is already a win. Hold beyond +6% only when verified pre-market news and trend agree, with a hard protective floor.'
        )
          .trim()
          .slice(0, 600),
        items,
        position_guidance: positionGuidance,
        search_queries: combinedQueries,
        grounding_sources: combinedSources,
        grounded_claims_count: Math.max(meta.groundedClaimsCount, items.length),
        gemini_model: model,
        search_grounded: isLiveGrounded,
        evaluated_at_iso: new Date().toISOString(),
      });
    } catch (err: unknown) {
      return sendGeminiErrorResponse(res, err, 'Pre-market news audit');
    }
  });

  // =========================================================================
  // 09:00 IST DAILY PURCHASED-ETF AI COMMENTARY & 14-DAY ROLLING MEMORY ENGINE
  // Generates for EVERY held ETF symbol:
  //   1) rolling_14d_summary: distilled directly from actual prior 14-day saved comments
  //   2) daily_comment: today's fresh note (why holding, expected sell, related news)
  // =========================================================================
  const HOLDING_BRIEFING_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      commentaries: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            symbol: { type: Type.STRING },
            holding_verdict: { type: Type.STRING },
            rolling_14d_summary: { type: Type.STRING },
            daily_comment: { type: Type.STRING },
            why_holding: { type: Type.STRING },
            expected_sell_plan: { type: Type.STRING },
            news_impact_note: { type: Type.STRING },
          },
          required: [
            'symbol',
            'holding_verdict',
            'rolling_14d_summary',
            'daily_comment',
            'why_holding',
            'expected_sell_plan',
            'news_impact_note',
          ],
        },
      },
    },
    required: ['commentaries'],
  };

  app.post('/api/v1/holdings/daily-briefing', async (req: Request, res: Response) => {
    try {
      const body = req.body ?? {};
      const briefingTimeIst =
        typeof body.briefing_time_ist === 'string' && /^\d{1,2}:\d{2}$/.test(body.briefing_time_ist.trim())
          ? body.briefing_time_ist.trim()
          : '09:00';
      const clock = getIstMarketClockStatus('08:30', briefingTimeIst);
      const briefingDate =
        typeof body.briefing_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.briefing_date.trim())
          ? body.briefing_date.trim()
          : clock.istDate;

      interface InputPriorComment {
        date: string;
        pnl_pct?: number;
        verdict?: string;
        comment: string;
      }
      interface InputTrancheLot {
        entry_date: string;
        entry_px: number;
        units: number;
        pnl_pct: number;
        target_px: number;
        ready_for_exit?: boolean;
      }
      interface InputHolding {
        symbol: string;
        name?: string;
        theme?: string;
        open_lots_count: number;
        total_units?: number;
        avg_entry_px: number;
        live_px: number;
        pnl_pct: number;
        days_held_max: number;
        closest_target_px?: number;
        trigger_summary?: string;
        sma_200?: number | null;
        rsi_2?: number | null;
        context_score?: number | null;
        tranche_breakdown?: InputTrancheLot[];
        prior_comments_14d?: InputPriorComment[];
      }

      // Server-side raw-history sanitizer: strictly enforces 1..14 calendar days BEFORE briefingDate,
      // deduplicates by canonical YYYY-MM-DD, and never allows same-day/future/stale notes into the window.
      const briefingMs = Date.parse(`${briefingDate}T00:00:00Z`);
      const sanitizePriorComments14d = (rawPriors?: InputPriorComment[]): InputPriorComment[] => {
        if (!Array.isArray(rawPriors) || !Number.isFinite(briefingMs)) return [];
        const byDate = new Map<string, InputPriorComment>();
        for (const p of rawPriors) {
          const d = String(p?.date || '').trim();
          const text = String(p?.comment || '').trim();
          if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !text) continue;
          if (d >= briefingDate) continue;
          const dMs = Date.parse(`${d}T00:00:00Z`);
          if (!Number.isFinite(dMs)) continue;
          const gapDays = Math.round((briefingMs - dMs) / 86_400_000);
          if (gapDays < 1 || gapDays > 14) continue;
          byDate.set(d, {
            date: d,
            pnl_pct: isFiniteNumber(p.pnl_pct) ? r2(p.pnl_pct) : undefined,
            verdict: String(p.verdict || 'HOLD_WAIT').trim().slice(0, 40),
            comment: text.slice(0, 260),
          });
        }
        return Array.from(byDate.values())
          .sort((a, b) => a.date.localeCompare(b.date))
          .slice(-14);
      };

      const rawHoldings: InputHolding[] = Array.isArray(body.holdings)
        ? body.holdings.slice(0, 15)
        : [];
      if (rawHoldings.length === 0) {
        return res.json({
          briefing_date: briefingDate,
          briefing_time_ist: clock.briefingTimeIst,
          commentaries: [],
          gemini_model: PRIMARY_GEMINI_MODEL,
          evaluated_at_iso: new Date().toISOString(),
        });
      }

      // Deduplicate holdings by symbol on server so multi-tranche callers never double-score an ETF
      const dedupedHoldingsMap = new Map<string, { holding: InputHolding; sanitizedPriors: InputPriorComment[] }>();
      for (const h of rawHoldings) {
        const sym = String(h.symbol || '').trim().toUpperCase();
        if (!sym || dedupedHoldingsMap.has(sym)) continue;
        dedupedHoldingsMap.set(sym, {
          holding: h,
          sanitizedPriors: sanitizePriorComments14d(h.prior_comments_14d),
        });
      }
      const uniqueHoldings = Array.from(dedupedHoldingsMap.values());

      const newsCtx = (body.news_context && typeof body.news_context === 'object'
        ? body.news_context
        : {}) as {
        audit_date?: string;
        risk_stance?: string;
        headline?: string;
        global_cues?: string;
        india_macro?: string;
        anti_greed_note?: string;
        key_items?: Array<{
          headline?: string;
          impact_action?: string;
          symbols?: string[];
          understood?: string;
        }>;
      };

      const newsItemsBlock = Array.isArray(newsCtx.key_items) && newsCtx.key_items.length > 0
        ? newsCtx.key_items
            .slice(0, 9)
            .map(
              (n, i) =>
                `  ${i + 1}. [${String(n.impact_action || 'WATCH')}] ${String(n.headline || '').slice(0, 160)}${Array.isArray(n.symbols) && n.symbols.length ? ` (ETFs: ${n.symbols.join(', ')})` : ''} — ${String(n.understood || '').slice(0, 200)}`
            )
            .join('\n')
        : '  No fresh pre-market news audit items supplied for today yet.';

      const holdingsBlock = uniqueHoldings
        .map(({ holding: h, sanitizedPriors }) => {
          const sym = String(h.symbol || '').trim().toUpperCase();
          const priorLines =
            sanitizedPriors.length > 0
              ? sanitizedPriors
                  .map(
                    (p) =>
                      `    - ${p.date} (${typeof p.pnl_pct === 'number' ? `${p.pnl_pct >= 0 ? '+' : ''}${p.pnl_pct.toFixed(2)}%` : 'n/a'}, ${p.verdict || 'HOLD'}): ${p.comment}`
                  )
                  .join('\n')
              : '    - NONE (0 prior daily comments saved in the last 14 days — Day 1 baseline; server enforces exact Day-1 text).';

          const trancheLines =
            Array.isArray(h.tranche_breakdown) && h.tranche_breakdown.length > 1
              ? `\n  Multi-Tranche Breakdown (${h.tranche_breakdown.length} open lots grouped into 1 ETF view):\n` +
                h.tranche_breakdown
                  .slice(0, 6)
                  .map(
                    (lot, idx) =>
                      `    - Lot ${idx + 1} (${String(lot.entry_date || '')}): ${Number(lot.units || 0)}u @ Rs.${Number(lot.entry_px || 0).toFixed(2)} | Live ${Number(lot.pnl_pct || 0) >= 0 ? '+' : ''}${Number(lot.pnl_pct || 0).toFixed(2)}% | Target Rs.${Number(lot.target_px || 0).toFixed(2)}${lot.ready_for_exit ? ' [READY >= +6%]' : ''}`
                  )
                  .join('\n')
              : '';

          const smaNote =
            isFiniteNumber(h.sma_200) && h.sma_200 > 0
              ? `${h.live_px >= h.sma_200 ? 'ABOVE' : 'BELOW'} 200-SMA (Rs.${h.sma_200.toFixed(2)})`
              : '200-SMA n/a';

          return `ETF: ${sym} (${h.name || sym} | Theme: ${h.theme || 'ETF'})
  Position: ${h.open_lots_count} open lot(s), ${h.total_units ?? 0} units, Weighted Entry Rs.${Number(h.avg_entry_px || 0).toFixed(2)}, Live Rs.${Number(h.live_px || 0).toFixed(2)}, P&L ${Number(h.pnl_pct || 0) >= 0 ? '+' : ''}${Number(h.pnl_pct || 0).toFixed(2)}%, Held ${h.days_held_max} day(s)${trancheLines}
  Technicals & Trigger: ${smaNote} | RSI-2: ${isFiniteNumber(h.rsi_2) ? h.rsi_2.toFixed(1) : 'n/a'} | ContextSix Score: ${isFiniteNumber(h.context_score) ? h.context_score.toFixed(1) : 'n/a'} | Closest Target: ${isFiniteNumber(h.closest_target_px) ? `Rs.${h.closest_target_px.toFixed(2)}` : '+6%'} | Plan: ${String(h.trigger_summary || 'Hold toward +6% target')}
  Raw Prior Daily Comments (Last 14 Calendar Days ONLY, ${sanitizedPriors.length} unique dated note(s)):
${priorLines}`;
        })
        .join('\n\n');

      const prompt = `You are the CapitalGrid-ETF 09:00 IST Morning Portfolio Analyst (ContextSix v1.4, NSE India ETF Swing Desk).
Date: ${briefingDate} | Briefing Time: ${clock.briefingTimeIst} IST (15 minutes before NSE 09:15 IST open)

TODAY'S 08:30 IST PRE-MARKET NEWS CONTEXT (Date: ${newsCtx.audit_date || briefingDate}):
- Risk Stance: ${newsCtx.risk_stance || 'SELECTIVE'}
- Headline: ${newsCtx.headline || 'No pre-market news headline loaded yet.'}
- Global Cues: ${newsCtx.global_cues || 'Not provided.'}
- India Macro: ${newsCtx.india_macro || 'Not provided.'}
- Anti-Greed Discipline: ${newsCtx.anti_greed_note || 'Anything above +6.0% is already a win — protect gains, never let a +6% winner turn red.'}
- Key Verified Stories Read Today:
${newsItemsBlock}

CURRENTLY HELD / PURCHASED ETFs NEEDING DAILY COMMENTARY (${uniqueHoldings.length} unique ETFs):
${holdingsBlock}

CRITICAL INSTRUCTIONS:
For EVERY SINGLE ETF listed above (do NOT omit any symbol), produce strict JSON with:
1. "symbol": Exact uppercase ETF symbol.
2. "holding_verdict": Strictly one of:
   - "SELL_NOW" (any open lot is already >= +6% and should book profit today)
   - "STRETCH_WITH_FLOOR" (any open lot >= +6%, strong news/trend, stretch with Dual-GTT +6% floor + upper spike limit)
   - "READY_INTRADAY_TRIGGER" (closest lot is +2% to +5.99%, set intraday limit sell trigger before 09:15 IST)
   - "HOLD_DIP_OPPORTUNITY" (negative / dip zone — explain why we hold patiently with no stop-loss and whether dip-add applies)
   - "HOLD_WAIT" (working steadily toward +6% target)
3. "rolling_14d_summary" (COMMENT #1 shown on Daily Update — 2 concise sentences max):
   - Synthesize DIRECTLY from the raw dated daily comments listed above (never extrapolate beyond those dates). Highlight how price, sentiment, and conviction actually evolved across those exact saved sessions.
   - If there is only 1 prior note, reference that single exact date honestly without claiming a multi-week trend.
   - If 0 prior notes exist, output a brief Day-1 baseline statement (no invented history).
4. "daily_comment" (COMMENT #2 shown on Daily Update — 2 to 3 crisp, plain-English sentences):
   - Directly cover all 3 things the investor checks every morning at 09:00 IST:
     (a) Why we are still holding (or selling/triggering) it today — if multi-lot and a dip-added lot is already >= +6% while an older lot is still waiting, explicitly mention that!
     (b) When and at what exact price/trigger we expect to sell,
     (c) Any relevant news from today's 08:30 IST scan affecting this ETF (or explicitly note if no adverse ETF-specific news hit today).
5. "why_holding": 1 crisp sentence (max 25 words).
6. "expected_sell_plan": 1 crisp sentence with exact target/floor price & realistic timeframe/condition (max 28 words).
7. "news_impact_note": 1 crisp sentence linking today's 08:30 IST news to this ETF (max 25 words).`;

      const ai = getGeminiClient();
      const { parsed, model } = await callGeminiWithFallback<{
        commentaries?: Array<{
          symbol?: string;
          holding_verdict?: string;
          rolling_14d_summary?: string;
          daily_comment?: string;
          why_holding?: string;
          expected_sell_plan?: string;
          news_impact_note?: string;
        }>;
      }>(ai, {
        contents: prompt,
        schema: HOLDING_BRIEFING_SCHEMA,
        preferSearch: false,
      });

      const validVerdicts = new Set<HoldingVerdict>([
        'HOLD_WAIT',
        'HOLD_DIP_OPPORTUNITY',
        'READY_INTRADAY_TRIGGER',
        'STRETCH_WITH_FLOOR',
        'SELL_NOW',
      ]);

      const rawOut = Array.isArray(parsed.commentaries) ? parsed.commentaries : [];
      const outBySymbol = new Map<string, (typeof rawOut)[number]>();
      for (const row of rawOut) {
        const s = String(row?.symbol || '').trim().toUpperCase();
        if (s) outBySymbol.set(s, row);
      }

      const riskStanceLabel = String(newsCtx.risk_stance || 'SELECTIVE');

      const commentaries = uniqueHoldings.map(({ holding: h, sanitizedPriors }) => {
        const sym = String(h.symbol || '').trim().toUpperCase();
        const priorsCount = sanitizedPriors.length;
        const aiRow = outBySymbol.get(sym);
        const verdictRaw = String(aiRow?.holding_verdict || 'HOLD_WAIT')
          .trim()
          .toUpperCase() as HoldingVerdict;

        const avgEntryNum = r2(Number(h.avg_entry_px) || 0);
        const liveNum = r2(Number(h.live_px) || 0);
        const pnlNum = r2(Number(h.pnl_pct) || 0);
        const pnlSigned = `${pnlNum >= 0 ? '+' : ''}${pnlNum.toFixed(2)}%`;

        // ZERO FAKE HISTORY ON DAY 1 (Hard Server-Side Deterministic Enforcement):
        // When 0 raw prior comments exist in the last 14 days, never allow LLM text into rolling_14d_summary.
        const deterministicDay1Summary = `Day 1 of tracking ${sym} — 0 prior saved notes in the last 14 days. Baseline context set today at Rs.${avgEntryNum.toFixed(2)} avg entry (${pnlSigned} live) under ${riskStanceLabel} pre-market cues.`;

        const fallbackMultiDaySummary = `Tracked across ${priorsCount} raw daily note${priorsCount === 1 ? '' : 's'} (${sanitizedPriors[0]?.date}${priorsCount > 1 ? ` to ${sanitizedPriors[priorsCount - 1]?.date}` : ''}); continuing to monitor trend and catalysts toward our +6% target.`;

        const finalRolling14dSummary =
          priorsCount === 0
            ? deterministicDay1Summary
            : String(aiRow?.rolling_14d_summary || fallbackMultiDaySummary)
                .trim()
                .slice(0, 800);

        const defaultDaily = `Holding ${sym} (${pnlSigned} over ${h.days_held_max}d) toward ${isFiniteNumber(h.closest_target_px) ? `Rs.${h.closest_target_px.toFixed(2)}` : '+6% target'}. ${String(h.trigger_summary || 'Maintain disciplined +6% exit plan.')}`;

        return {
          symbol: sym,
          comment_date: briefingDate,
          briefing_time_ist: clock.briefingTimeIst,
          theme_label: String(h.theme || 'ETF').slice(0, 60),
          open_lots_count: Math.max(0, Math.round(Number(h.open_lots_count) || 0)),
          avg_entry_px: avgEntryNum,
          live_px: liveNum,
          pnl_pct: pnlNum,
          days_held_max: Math.max(0, Math.round(Number(h.days_held_max) || 0)),
          holding_verdict: validVerdicts.has(verdictRaw) ? verdictRaw : 'HOLD_WAIT',
          rolling_14d_summary: finalRolling14dSummary,
          prior_comments_count: priorsCount,
          daily_comment: String(aiRow?.daily_comment || defaultDaily)
            .trim()
            .slice(0, 800),
          why_holding: String(aiRow?.why_holding || defaultDaily).trim().slice(0, 400),
          expected_sell_plan: String(
            aiRow?.expected_sell_plan ||
              (isFiniteNumber(h.closest_target_px)
                ? `Target exit at Rs.${h.closest_target_px.toFixed(2)} (+6% base) or protected Dual-GTT stretch.`
                : 'Target +6.0% base exit or protected Dual-GTT stretch.')
          )
            .trim()
            .slice(0, 400),
          news_impact_note: String(
            aiRow?.news_impact_note || 'No adverse ETF-specific news flagged in today’s 08:30 IST scan.'
          )
            .trim()
            .slice(0, 400),
          related_news_date: String(newsCtx.audit_date || briefingDate).slice(0, 30),
          gemini_model: model,
        };
      });

      return res.json({
        briefing_date: briefingDate,
        briefing_time_ist: clock.briefingTimeIst,
        commentaries,
        gemini_model: model,
        evaluated_at_iso: new Date().toISOString(),
      });
    } catch (err: unknown) {
      return sendGeminiErrorResponse(res, err, 'Daily holding commentary briefing');
    }
  });

  // Prevent any unmatched /api/* route from falling through to HTML SPA fallback
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Mount Vite middleware in dev; serve built dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CapitalGrid-ETF server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CapitalGrid-ETF server:', err);
  process.exit(1);
});
