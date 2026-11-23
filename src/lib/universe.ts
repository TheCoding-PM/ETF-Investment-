export interface SeedEtfDefinition {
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
}

export const LIQUID_PARKING_ETFS = [
  {
    symbol: 'LIQUIDBEES' as const,
    name: 'Nippon India ETF Liquid BeES',
    exchange: 'NSE',
    underlyingIndex: 'Nifty 1D Rate Index',
    note: 'Standard idle cash parking ETF earning overnight 1D rate.',
  },
  {
    symbol: 'LIQUIDCASE' as const,
    name: 'Zerodha Nifty 1D Rate Liquid ETF',
    exchange: 'NSE',
    underlyingIndex: 'Nifty 1D Rate Index',
    note: 'Zero-cost growth-NAV liquid cash ETF option.',
  },
];

const OVERSEAS_SYMBOLS = new Set([
  'MON100',
  'MASPTOP50',
  'MAFANG',
  'MONQ50',
  'MAHKTECH',
  'HNGSNGBEES',
]);

function inferCategory(symbol: string, underlying: string): string {
  if (OVERSEAS_SYMBOLS.has(symbol)) return 'Overseas';
  const u = `${symbol} ${underlying}`.toLowerCase();
  if (
    u.includes('alpha') ||
    u.includes('momentum') ||
    u.includes('quality') ||
    u.includes('value') ||
    u.includes('lowvol') ||
    u.includes('low vol') ||
    u.includes('low-vol') ||
    u.includes('equal weight') ||
    u.includes('eqw') ||
    u.includes('top10') ||
    u.includes('top15') ||
    u.includes('flexi') ||
    u.includes('nv20')
  ) {
    return 'Factor';
  }
  if (
    u.includes('bank') ||
    u.includes('pharma') ||
    u.includes('nifty it') ||
    u.includes('metal') ||
    u.includes('fmcg') ||
    u.includes('oil') ||
    u.includes('realty') ||
    u.includes('financial') ||
    u.includes('auto') ||
    u.includes('health') ||
    u.includes('energy') ||
    u.includes('chemical') ||
    u.includes('hospital') ||
    u.includes('bfsi')
  ) {
    return 'Sector';
  }
  if (
    u.includes('defence') ||
    u.includes('defense') ||
    u.includes('cpse') ||
    u.includes('pse') ||
    u.includes('bharat 22') ||
    u.includes('power') ||
    u.includes('capital market') ||
    u.includes('rail') ||
    u.includes('infra') ||
    u.includes('ev ') ||
    u.includes('consum') ||
    u.includes('manufactur') ||
    u.includes('digital') ||
    u.includes('internet') ||
    u.includes('growwnet')
  ) {
    return 'Thematic';
  }
  return 'Broad';
}

export const THEME_CLUSTER_LABELS: Record<string, string> = {
  GOLD: 'Gold',
  SILVER: 'Silver',
  PSU_BANK: 'PSU Banks',
  PVT_BANK: 'Private Banks',
  BANK_FIN: 'Banking & Fin',
  IT: 'IT & Tech',
  HEALTHCARE: 'Pharma & Health',
  METALS: 'Metals',
  AUTO: 'Auto & EV',
  DEFENCE: 'Defence',
  PSU_CPSE: 'PSU & CPSE',
  INFRA_REALTY: 'Infra & Realty',
  CONSUMPTION: 'Consumption & FMCG',
  ENERGY: 'Energy & Power',
  SMALLCAP: 'Smallcap',
  MIDCAP: 'Midcap',
  NEXT50: 'Nifty Next 50',
  GLOBAL: 'Overseas / Global',
  FACTOR: 'Smart-Beta Factor',
  LARGE_CORE: 'Largecap Core',
};

/**
 * Deterministic theme/sector cluster classifier for the NSE ETF universe.
 * Used to enforce the Theme / Sector Cluster Cap (e.g. Max 1 distinct ETF per theme),
 * preventing duplicate correlated holdings while still allowing dip-adds into the same ETF up to Cap_3x.
 */
export function getEtfThemeCluster(
  symbol: string,
  underlyingIndex = '',
  category = ''
): string {
  const sym = symbol.trim().toUpperCase();
  const s = `${sym} ${underlyingIndex}`.toUpperCase();
  if (s.includes('GOLD')) return 'GOLD';
  if (s.includes('SILVER')) return 'SILVER';
  if (s.includes('PSU BANK') || s.includes('PSUBNK') || s.includes('PSUBANK')) return 'PSU_BANK';
  if (s.includes('PRIVATE BANK') || s.includes('PVTBAN') || s.includes('PVTBNK')) return 'PVT_BANK';
  if (s.includes('BANK') || s.includes('BFSI') || s.includes('FINANCIAL')) return 'BANK_FIN';
  if (
    s.includes('NIFTY IT') ||
    sym === 'ITBEES' ||
    sym === 'ITETF' ||
    sym === 'ITIETF' ||
    sym === 'IT' ||
    s.includes('DIGITAL') ||
    s.includes('INTERNET') ||
    sym === 'GROWWNET'
  ) {
    return 'IT';
  }
  if (s.includes('PHARMA') || s.includes('HEALTH') || s.includes('HOSPITAL')) return 'HEALTHCARE';
  if (s.includes('METAL') || s.includes('COPPER')) return 'METALS';
  if (s.includes('AUTO') || s.includes('EV ')) return 'AUTO';
  if (s.includes('DEFENCE') || s.includes('DEFENSE')) return 'DEFENCE';
  if (s.includes('CPSE') || s.includes('PSE') || s.includes('BHARAT 22')) return 'PSU_CPSE';
  if (s.includes('INFRA') || s.includes('REALTY') || s.includes('RAIL')) return 'INFRA_REALTY';
  if (s.includes('CONSUM') || s.includes('FMCG') || s.includes('TOURISM')) return 'CONSUMPTION';
  if (s.includes('ENERGY') || s.includes('OIL') || s.includes('POWER') || s.includes('CHEMICAL')) {
    return 'ENERGY';
  }
  if (s.includes('SMALL')) return 'SMALLCAP';
  if (s.includes('MID')) return 'MIDCAP';
  if (s.includes('NEXT 50') || s.includes('NEXT50') || s.includes('JUNIOR')) return 'NEXT50';
  if (OVERSEAS_SYMBOLS.has(sym) || category === 'Overseas' || category === 'International' || category === 'Global') {
    return 'GLOBAL';
  }
  if (
    category === 'Factor' ||
    s.includes('ALPHA') ||
    s.includes('MOMENTUM') ||
    s.includes('QUALITY') ||
    s.includes('VALUE') ||
    s.includes('LOWVOL') ||
    s.includes('LOW VOL')
  ) {
    return 'FACTOR';
  }
  return 'LARGE_CORE';
}

export function formatThemeClusterLabel(cluster: string): string {
  return THEME_CLUSTER_LABELS[cluster] ?? cluster;
}

function makeEtf(
  symbol: string,
  underlyingIndex: string,
  ltp: number,
  displayName?: string
): SeedEtfDefinition {
  const isOverseas = OVERSEAS_SYMBOLS.has(symbol);
  const cleanUnderlying = underlyingIndex.trim() || symbol;
  const name = (displayName ?? cleanUnderlying).slice(0, 160);
  const category = inferCategory(symbol, cleanUnderlying);
  return {
    symbol,
    name,
    exchange: 'NSE',
    category,
    underlyingIndex: cleanUnderlying.slice(0, 120),
    isOverseas,
    closePx: ltp,
    inavPx: ltp,
    rsi2: 50,
    sma200: Number((ltp * 0.96).toFixed(2)),
  };
}

/**
 * Complete 75-ETF NSE Universe from MW-ETF-05-Apr-2026 CSV.
 */
export const DEFAULT_NSE_ETF_UNIVERSE: SeedEtfDefinition[] = [
  makeEtf('ITBEES', 'Nifty IT TRI', 33.48, 'Nippon India ETF Nifty IT'),
  makeEtf('NIFTYBEES', 'Nifty 50', 259.29, 'Nippon India ETF Nifty 50 BeES'),
  makeEtf('METALIETF', 'Nifty Metal Index', 11.55, 'ICICI Prudential Nifty Metal ETF'),
  makeEtf('PHARMABEES', 'Nifty Pharma TRI', 22.4, 'Nippon India ETF Nifty Pharma BeES'),
  makeEtf('MIDCAPETF', 'Nifty Midcap 150 TRI', 20.2, 'Mirae Asset Nifty Midcap 150 ETF'),
  makeEtf('PVTBANIETF', 'Nifty Private Bank Index', 24.92, 'ICICI Prudential Nifty Private Bank ETF'),
  makeEtf('MODEFENCE', 'Nifty India Defence Total Return Index', 83.75, 'Motilal Oswal Nifty India Defence ETF'),
  makeEtf('SMALLCAP', 'Nifty Smallcap 250 Momentum Quality 100 TRI', 38.99, 'Mirae Asset Nifty Smallcap 250 Momentum Quality 100 ETF'),
  makeEtf('HDFCSML250', 'Nifty Smallcap 250 TRI', 148.47, 'HDFC NIFTY Smallcap 250 ETF'),
  makeEtf('PSUBNKBEES', 'Nifty PSU Bank', 90.79, 'Nippon India ETF Nifty PSU Bank BeES'),
  makeEtf('ALPHA', 'NIFTY Alpha 50 Index', 43.5, 'Kotak Nifty Alpha 50 ETF'),
  makeEtf('QUAL30IETF', 'Nifty 200 Quality 30 TRI', 19.33, 'ICICI Prudential Nifty 200 Quality 30 ETF'),
  makeEtf('ALPL30IETF', 'Nifty Alpha Low-Volatility 30 Index', 24.9, 'ICICI Prudential Nifty Alpha Low-Volatility 30 ETF'),
  makeEtf('SML100CASE', 'Nifty Smallcap 100 Index', 8.88, 'Zerodha Nifty Smallcap 100 ETF'),
  makeEtf('NEXT50IETF', 'Nifty Next 50', 65.45, 'ICICI Prudential Nifty Next 50 ETF'),
  makeEtf('MONIFTY500', 'Nifty 500 TRI', 21.33, 'Motilal Oswal Nifty 500 ETF'),
  makeEtf('TOP100CASE', 'Nifty 100 TRI', 9.76, 'Zerodha Nifty 100 ETF'),
  makeEtf('MOMENTUM50', 'Nifty 500 Momentum 50 Total Return Index', 46.98, 'Motilal Oswal Nifty 500 Momentum 50 ETF'),
  makeEtf('BANKBEES', 'Nifty Bank', 532.83, 'Nippon India ETF Bank BeES'),
  makeEtf('MOM30IETF', 'Nifty 200 Momentum 30 TRI', 28.16, 'ICICI Prudential Nifty 200 Momentum 30 ETF'),
  makeEtf('FMCGIETF', 'Nifty FMCG Index', 49.6, 'ICICI Prudential Nifty FMCG ETF'),
  makeEtf('CPSEETF', 'Nifty CPSE TRI', 100.76, 'CPSE ETF'),
  makeEtf('OILIETF', 'Nifty Oil & Gas Index', 11.0, 'ICICI Prudential Nifty Oil & Gas ETF'),
  makeEtf('GROWWPOWER', 'BSE Power Index - TRI', 10.12, 'Groww BSE Power ETF'),
  makeEtf('MON100', 'Nasdaq100', 239.0, 'Motilal Oswal Nasdaq 100 ETF'),
  makeEtf('MOM100', 'Nifty Midcap 100', 57.9, 'Motilal Oswal Nifty Midcap 100 ETF'),
  makeEtf('MOREALTY', 'Nifty Realty TRI', 67.17, 'Motilal Oswal Nifty Realty ETF'),
  makeEtf('LOWVOLIETF', 'Nifty 100 Low Volatility 30 Index', 20.33, 'ICICI Prudential Nifty 100 Low Volatility 30 ETF'),
  makeEtf('MIDCAP', 'Nifty Midcap 50 Index', 15.69, 'Kotak Nifty Midcap 50 ETF'),
  makeEtf('FINIETF', 'Nifty Financial Services Ex-Bank TRI', 28.4, 'ICICI Prudential Nifty Financial Services Ex-Bank ETF'),
  makeEtf('AUTOIETF', 'Nifty Auto Index', 24.87, 'ICICI Prudential Nifty Auto ETF'),
  makeEtf('MULTICAP', 'Nifty500 Multicap 50:25:25 Index', 14.61, 'Nifty 500 Multicap 50:25:25 ETF'),
  makeEtf('ALPHAETF', 'Nifty 200 Alpha 30 TRI', 22.55, 'Mirae Asset Nifty 200 Alpha 30 ETF'),
  makeEtf('MIDSMALL', 'Nifty MidSmallcap400 Momentum Quality 100 TRI', 44.15, 'Mirae Asset Nifty MidSmallcap400 Momentum Quality 100 ETF'),
  makeEtf('VAL30IETF', 'Nifty200 Value 30 Index', 14.86, 'ICICI Prudential Nifty200 Value 30 ETF'),
  makeEtf('MOCAPITAL', 'Nifty Capital Market Total Return Index', 44.5, 'Motilal Oswal Nifty Capital Market ETF'),
  makeEtf('TOP10ADD', 'Nifty Top 10 Equal Weight Index', 86.1, 'DSP Nifty Top 10 Equal Weight ETF'),
  makeEtf('ICICIB22', 'S&P BSE BHARAT 22 index', 115.98, 'BHARAT 22 ETF'),
  makeEtf('BSE500IETF', 'S&P BSE 500 index', 35.4, 'ICICI Prudential S&P BSE 500 ETF'),
  makeEtf('HEALTHY', 'Nifty Healthcare TRI', 14.35, 'Aditya Birla Sun Life Nifty Healthcare ETF'),
  makeEtf('GROWWRAIL', 'Nifty India Railways PSU Index', 29.05, 'Groww Nifty India Railways PSU ETF'),
  makeEtf('GROWWNET', 'Nifty India Internet Index', 8.42, 'Groww Nifty India Internet ETF'),
  makeEtf('MOMENTUM30', 'Nifty 200 Momentum 30 Index', 27.5, 'Motilal Oswal Nifty 200 Momentum 30 ETF'),
  makeEtf('AONETOTAL', 'Nifty Total Market Index', 10.62, 'Angel One Nifty Total Market ETF'),
  makeEtf('MASPTOP50', 'S&P 500 Top 50 Total Return Index', 69.51, 'Mirae Asset S&P 500 Top 50 ETF'),
  makeEtf('NIFTY100EW', 'Nifty 100 Equal Weight Index', 30.18, 'Nifty 100 Equal Weight ETF'),
  makeEtf('INFRAIETF', 'Nifty Infrastructure TRI', 89.6, 'ICICI Prudential Nifty Infrastructure ETF'),
  makeEtf('ENERGY', 'Nifty Energy', 35.47, 'Nifty Energy ETF'),
  makeEtf('MIDSELIETF', 'S&P BSE Midcap Select Index', 15.98, 'ICICI Prudential S&P BSE Midcap Select ETF'),
  makeEtf('MAFANG', 'NYSE FANG+ Total Return Index', 154.53, 'Mirae Asset NYSE FANG+ ETF'),
  makeEtf('NV20IETF', 'Nifty50 Value 20', 13.5, 'ICICI Prudential Nifty50 Value 20 ETF'),
  makeEtf('MSCIINDIA', 'MSCI India Index', 27.89, 'Kotak MSCI India ETF'),
  makeEtf('BFSI', 'Nifty Financial Services Index', 24.87, 'Mirae Asset Nifty Financial Services ETF'),
  makeEtf('SBINEQWETF', 'Nifty50 Equal Weight', 31.0, 'SBI Nifty50 Equal Weight ETF'),
  makeEtf('TOP15IETF', 'Nifty Top 15 Equal Weight Index', 9.43, 'ICICI Prudential Nifty Top 15 Equal Weight ETF'),
  makeEtf('CHEMICAL', 'Nifty Chemicals Index (TRI)', 25.99, 'Nifty Chemicals ETF'),
  makeEtf('GROWWEV', 'Nifty EV and New Age Automotive Index', 27.14, 'Groww Nifty EV & New Age Automotive ETF'),
  makeEtf('MONQ50', 'Nasdaq Q-50 Total Return Index', 109.32, 'Motilal Oswal Nasdaq Q 50 ETF'),
  makeEtf('AXISVALUE', 'Nifty500 Value 50 TRI', 31.14, 'Axis Nifty500 Value 50 ETF'),
  makeEtf('HDFCSENSEX', 'SENSEX', 82.78, 'HDFC S&P BSE SENSEX ETF'),
  makeEtf('MAHKTECH', 'Hang Seng TECH Total Return Index', 22.58, 'Mirae Asset Hang Seng TECH ETF'),
  makeEtf('CONSUMER', 'Nifty India New Age Consumption', 9.94, 'Nifty India New Age Consumption ETF'),
  makeEtf('AONETMMQ50', 'Nifty Total Market Momentum Quality 50 TRI', 9.03, 'Angel One Nifty Total Market Momentum Quality 50 ETF'),
  makeEtf('MOMIDMTM', 'Nifty Midcap 150 Momentum 50 Total Return Index', 56.99, 'Motilal Oswal Nifty Midcap 150 Momentum 50 ETF'),
  makeEtf('MOVALUE', 'S&P BSE Enhanced Value TRI', 106.54, 'Motilal Oswal S&P BSE Enhanced Value ETF'),
  makeEtf('GROWWN200', 'Nifty 200 Index - Total Return Index', 10.25, 'Groww Nifty 200 ETF'),
  makeEtf('CONSUMBEES', 'Nifty India Consumption TRI', 117.47, 'Nippon India ETF Nifty India Consumption'),
  makeEtf('GROWWHOSPI', 'BSE Hospitals Index', 44.52, 'Groww BSE Hospitals ETF'),
  makeEtf('ABSLPSE', 'Nifty PSE TRI', 10.05, 'Aditya Birla Sun Life Nifty PSE ETF'),
  makeEtf('HNGSNGBEES', 'Hang Seng Index', 478.0, 'Nippon India ETF Hang Seng BeES'),
  makeEtf('DEFENCE', 'BSE India Defence', 62.32, 'BSE India Defence ETF'),
  makeEtf('MAKEINDIA', 'Nifty India Manufacturing Total Return Index', 144.01, 'Mirae Asset Nifty India Manufacturing ETF'),
  makeEtf('FLEXIADD', 'Nifty500 Flexicap Quality 30 TRI', 9.37, 'DSP Nifty500 Flexicap Quality 30 ETF'),
  makeEtf('TNIDETF', 'Nifty India Digital Index', 79.0, 'Tata Nifty India Digital ETF'),
  makeEtf('ELM250', 'Nifty LargeMidcap 250 TRI', 14.99, 'Edelweiss Nifty LargeMidcap 250 ETF'),
];

/**
 * Parses an NSE Market Watch ETF CSV (including multiline quoted headers and comma numbers).
 */
export function parseNseEtfCsv(csvText: string): SeedEtfDefinition[] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    const next = csvText[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i++;
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }
  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
  }

  if (rows.length < 2) return [];

  const header = rows[0].map((h) => h.replace(/\s+/g, ' ').trim().toUpperCase());
  const symIdx = header.findIndex((h) => h.includes('SYMBOL'));
  const assetIdx = header.findIndex((h) => h.includes('UNDERLYING'));
  const ltpIdx = header.findIndex((h) => h === 'LTP' || h.includes('CLOSE') || h.includes('LTP'));

  if (symIdx < 0 || ltpIdx < 0) return [];

  const seen = new Set<string>();
  const parsed: SeedEtfDefinition[] = [];

  for (let r = 1; r < rows.length; r++) {
    const cols = rows[r];
    const rawSym = (cols[symIdx] ?? '').replace(/[^A-Za-z0-9_-]/g, '').toUpperCase();
    const rawLtp = Number((cols[ltpIdx] ?? '').replace(/,/g, ''));
    if (!rawSym || rawSym.length > 20 || !Number.isFinite(rawLtp) || rawLtp <= 0 || seen.has(rawSym)) {
      continue;
    }
    seen.add(rawSym);
    const underlying = assetIdx >= 0 ? (cols[assetIdx] ?? rawSym) : rawSym;
    parsed.push(makeEtf(rawSym, underlying, Number(rawLtp.toFixed(2))));
    if (parsed.length >= 100) break;
  }

  return parsed;
}

export const DEFAULT_SYSTEM_CONFIG = {
  liquidSymbol: 'LIQUIDBEES' as const,
  dBase: 4000.0,
  capMultiplier: 3.0,
  dipTriggerPct: 3.0,
  targetProfitPct: 6.0,
  deliverySttRate: 0.001,
  otherFrictionRate: 0.0005,
  stcgTaxRate: 0.2,
  monthlyAiCost: 2000.0,
  splitReinvestPct: 0.6,
  splitDividendPct: 0.3,
  splitAiReservePct: 0.1,
  operatorCarryPct: 0.2,
};
