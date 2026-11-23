/**
 * NSE India Equity Market Trading Calendar & Last-Working-Day Resolver
 * Pure UTC date arithmetic on YYYY-MM-DD strings (timezone-safe on client & server).
 */

export interface TradeDateResolution {
  requestedDate: string;
  effectiveTradeDate: string;
  isMarketClosed: boolean;
  closureReason: string | null;
  requestedDayLabel: string;
  effectiveDayLabel: string;
}

/**
 * Official NSE India Equity Segment Trading Holidays (YYYY-MM-DD -> Holiday Name).
 */
export const NSE_HOLIDAYS: Record<string, string> = {
  // 2025 NSE Equity Holidays
  '2025-02-26': 'Mahashivratri',
  '2025-03-14': 'Holi',
  '2025-03-31': 'Id-Ul-Fitr (Ramadan Eid)',
  '2025-04-10': 'Shri Mahavir Jayanti',
  '2025-04-14': 'Dr. Baba Saheb Ambedkar Jayanti',
  '2025-04-18': 'Good Friday',
  '2025-05-01': 'Maharashtra Day',
  '2025-08-15': 'Independence Day',
  '2025-08-27': 'Ganesh Chaturthi',
  '2025-10-02': 'Mahatma Gandhi Jayanti / Dussehra',
  '2025-10-21': 'Diwali Laxmi Pujan',
  '2025-10-22': 'Diwali-Balipratipada',
  '2025-11-05': 'Prakash Gurpurb Sri Guru Nanak Dev',
  '2025-12-25': 'Christmas',

  // 2026 NSE Equity Holidays (Official NSE Circular)
  '2026-01-15': 'Municipal Corporation Election - Maharashtra',
  '2026-01-26': 'Republic Day',
  '2026-03-03': 'Holi',
  '2026-03-26': 'Shri Ram Navami',
  '2026-03-31': 'Shri Mahavir Jayanti',
  '2026-04-03': 'Good Friday',
  '2026-04-14': 'Dr. Baba Saheb Ambedkar Jayanti',
  '2026-05-01': 'Maharashtra Day / Buddha Pournima',
  '2026-05-28': 'Bakri Id',
  '2026-06-26': 'Muharram',
  '2026-09-14': 'Ganesh Chaturthi',
  '2026-10-02': 'Mahatma Gandhi Jayanti',
  '2026-10-20': 'Dussehra',
  '2026-11-10': 'Diwali-Balipratipada',
  '2026-11-24': 'Prakash Gurpurb Sri Guru Nanak Dev',
  '2026-12-25': 'Christmas',
};

/** Fixed annual Indian national/state exchange holidays for years outside explicit table */
const FIXED_ANNUAL_HOLIDAYS: Record<string, string> = {
  '01-26': 'Republic Day',
  '04-14': 'Dr. Baba Saheb Ambedkar Jayanti',
  '05-01': 'Maharashtra Day',
  '08-15': 'Independence Day',
  '10-02': 'Mahatma Gandhi Jayanti',
  '12-25': 'Christmas',
};

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseIsoDateUtc(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return dt;
}

function toIsoDateUtc(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatTradingDayLabel(iso: string): string {
  const dt = parseIsoDateUtc(iso);
  if (!dt) return iso;
  return `${SHORT_WEEKDAYS[dt.getUTCDay()]}, ${String(dt.getUTCDate()).padStart(2, '0')} ${SHORT_MONTHS[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
}

/**
 * Returns today's date in YYYY-MM-DD using Asia/Kolkata (IST) — NSE market timezone.
 */
export function getTodayIstIsoDate(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback if Intl timezone data is unavailable
  }
  return new Date().toISOString().slice(0, 10);
}

/**
 * Returns the market closure reason if NSE is closed on the given YYYY-MM-DD date,
 * or null if it is a regular NSE trading day.
 */
export function getNseClosureReason(isoDate: string): string | null {
  const dt = parseIsoDateUtc(isoDate);
  if (!dt) return null;

  const dow = dt.getUTCDay();
  const explicitHoliday = NSE_HOLIDAYS[isoDate];
  if (dow === 0 || dow === 6) {
    return explicitHoliday
      ? `Weekend (${WEEKDAY_NAMES[dow]} · ${explicitHoliday})`
      : `Weekend (${WEEKDAY_NAMES[dow]})`;
  }

  if (explicitHoliday) {
    return `NSE Holiday (${explicitHoliday})`;
  }

  const mmdd = isoDate.slice(5);
  const year = dt.getUTCFullYear();
  if (year !== 2025 && year !== 2026 && FIXED_ANNUAL_HOLIDAYS[mmdd]) {
    return `NSE Holiday (${FIXED_ANNUAL_HOLIDAYS[mmdd]})`;
  }

  return null;
}

/**
 * Resolves any requested YYYY-MM-DD date to the most recent open NSE working day.
 * If the requested date is a weekend or NSE market holiday, walks backward until
 * finding the last NSE trading day (handling multi-day holiday + weekend bridges).
 */
export function resolveNseTradeDate(requestedDate: string): TradeDateResolution {
  const baseDt = parseIsoDateUtc(requestedDate);
  if (!baseDt) {
    const fallback = getTodayIstIsoDate();
    return resolveNseTradeDate(fallback);
  }

  const normalizedRequested = toIsoDateUtc(baseDt);
  const initialReason = getNseClosureReason(normalizedRequested);

  if (!initialReason) {
    const label = formatTradingDayLabel(normalizedRequested);
    return {
      requestedDate: normalizedRequested,
      effectiveTradeDate: normalizedRequested,
      isMarketClosed: false,
      closureReason: null,
      requestedDayLabel: label,
      effectiveDayLabel: label,
    };
  }

  const cursor = new Date(baseDt.getTime());
  let guard = 0;
  while (guard < 15) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    const candidateIso = toIsoDateUtc(cursor);
    if (!getNseClosureReason(candidateIso)) {
      return {
        requestedDate: normalizedRequested,
        effectiveTradeDate: candidateIso,
        isMarketClosed: true,
        closureReason: initialReason,
        requestedDayLabel: formatTradingDayLabel(normalizedRequested),
        effectiveDayLabel: formatTradingDayLabel(candidateIso),
      };
    }
    guard += 1;
  }

  const fallbackIso = toIsoDateUtc(cursor);
  return {
    requestedDate: normalizedRequested,
    effectiveTradeDate: fallbackIso,
    isMarketClosed: true,
    closureReason: initialReason,
    requestedDayLabel: formatTradingDayLabel(normalizedRequested),
    effectiveDayLabel: formatTradingDayLabel(fallbackIso),
  };
}

export type MorningWorkflowStage =
  | 'BEFORE_NEWS'
  | 'NEWS_STAGE'
  | 'BRIEFING_STAGE'
  | 'MARKET_LIVE'
  | 'AFTER_HOURS'
  | 'MARKET_CLOSED';

export interface IstMarketClockStatus {
  istDate: string;
  istTimeHHMM: string;
  istMinutes: number;
  pickupTimeIst: string;
  pickupMinutes: number;
  briefingTimeIst: string;
  briefingMinutes: number;
  isMarketClosedToday: boolean;
  closureReason: string | null;
  isPastPickupTime: boolean;
  isPastBriefingTime: boolean;
  isPreMarketWindow: boolean; // between pickupTimeIst and 09:15 IST
  isBriefingWindow: boolean; // between briefingTimeIst (09:00) and 09:15 IST
  isMarketOpen: boolean; // 09:15 to 15:30 IST on working days
  morningStage: MorningWorkflowStage;
  windowLabel: string;
  nextPickupSummary: string;
}

function parseHHMM(hhmm: string, fallbackMinutes = 8 * 60 + 30): { hhmm: string; minutes: number } {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) {
    const h = Math.floor(fallbackMinutes / 60);
    const min = fallbackMinutes % 60;
    return {
      hhmm: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
      minutes: fallbackMinutes,
    };
  }
  const h = Math.max(0, Math.min(23, Number(m[1])));
  const min = Math.max(0, Math.min(59, Number(m[2])));
  return {
    hhmm: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
    minutes: h * 60 + min,
  };
}

/**
 * Computes current NSE/IST clock status for the two-stage morning cadence:
 * Stage 1: Pre-market news scan (default 08:30 IST)
 * Stage 2: Daily action briefing & per-ETF commentary (default 09:00 IST, before 09:15 IST NSE open).
 */
export function getIstMarketClockStatus(
  pickupTimeIst = '08:30',
  briefingTimeIst = '09:00'
): IstMarketClockStatus {
  const now = new Date();
  let istDate = getTodayIstIsoDate();
  let hour = 8;
  let minute = 30;

  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const y = parts.find((p) => p.type === 'year')?.value;
    const mo = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    const h = parts.find((p) => p.type === 'hour')?.value;
    const mi = parts.find((p) => p.type === 'minute')?.value;
    if (y && mo && d) istDate = `${y}-${mo}-${d}`;
    if (h !== undefined && mi !== undefined) {
      hour = Number(h) % 24;
      minute = Number(mi);
    }
  } catch {
    // Fallback to UTC+5:30 offset math
    const istMs = now.getTime() + 330 * 60 * 1000;
    const istDt = new Date(istMs);
    istDate = istDt.toISOString().slice(0, 10);
    hour = istDt.getUTCHours();
    minute = istDt.getUTCMinutes();
  }

  const istMinutes = hour * 60 + minute;
  const istTimeHHMM = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const pickup = parseHHMM(pickupTimeIst, 8 * 60 + 30);
  const briefing = parseHHMM(briefingTimeIst, 9 * 60);
  const closureReason = getNseClosureReason(istDate);
  const isMarketClosedToday = Boolean(closureReason);
  const marketOpenMin = 9 * 60 + 15; // 09:15 IST
  const marketCloseMin = 15 * 60 + 30; // 15:30 IST

  const isPastPickupTime = istMinutes >= pickup.minutes;
  const isPastBriefingTime = istMinutes >= briefing.minutes;
  const isPreMarketWindow = !isMarketClosedToday && istMinutes >= pickup.minutes && istMinutes < marketOpenMin;
  const isBriefingWindow = !isMarketClosedToday && istMinutes >= briefing.minutes && istMinutes < marketOpenMin;
  const isMarketOpen = !isMarketClosedToday && istMinutes >= marketOpenMin && istMinutes <= marketCloseMin;

  let morningStage: MorningWorkflowStage = 'AFTER_HOURS';
  let windowLabel = 'After-Hours / Next-Session Prep';
  if (isMarketClosedToday) {
    morningStage = 'MARKET_CLOSED';
    windowLabel = `Market Closed (${closureReason}) — Pre-Open Prep`;
  } else if (istMinutes < pickup.minutes) {
    morningStage = 'BEFORE_NEWS';
    windowLabel = `Pre-Open Standby (News ${pickup.hhmm} · Plan ${briefing.hhmm} IST)`;
  } else if (istMinutes < briefing.minutes) {
    morningStage = 'NEWS_STAGE';
    windowLabel = `Stage 1 Active: News Read (${pickup.hhmm} IST) · Daily Plan at ${briefing.hhmm} IST`;
  } else if (istMinutes < marketOpenMin) {
    morningStage = 'BRIEFING_STAGE';
    windowLabel = `Stage 2 Active: ${briefing.hhmm} IST Daily Plan Ready (${marketOpenMin - istMinutes}m to NSE Open)`;
  } else if (isMarketOpen) {
    morningStage = 'MARKET_LIVE';
    windowLabel = 'NSE Market Live (09:15–15:30 IST)';
  }

  let nextPickupSummary = `Daily routine: News at ${pickup.hhmm} IST → Action Plan & ETF Notes at ${briefing.hhmm} IST (NSE opens 09:15).`;
  if (!isMarketClosedToday && istMinutes < pickup.minutes) {
    const minsLeft = pickup.minutes - istMinutes;
    const hrs = Math.floor(minsLeft / 60);
    const mins = minsLeft % 60;
    nextPickupSummary = `Stage 1 news read in ${hrs > 0 ? `${hrs}h ` : ''}${mins}m (${pickup.hhmm} IST), then Daily Action Plan at ${briefing.hhmm} IST.`;
  } else if (!isMarketClosedToday && istMinutes >= pickup.minutes && istMinutes < briefing.minutes) {
    const minsLeft = briefing.minutes - istMinutes;
    nextPickupSummary = `News window open · Stage 2 Daily Action & ETF Notes fire in ${minsLeft}m (at ${briefing.hhmm} IST).`;
  } else if (isBriefingWindow) {
    const minsToOpen = marketOpenMin - istMinutes;
    nextPickupSummary = `09:00 Daily Briefing active — ${minsToOpen}m left to place broker triggers before 09:15 IST open.`;
  }

  return {
    istDate,
    istTimeHHMM,
    istMinutes,
    pickupTimeIst: pickup.hhmm,
    pickupMinutes: pickup.minutes,
    briefingTimeIst: briefing.hhmm,
    briefingMinutes: briefing.minutes,
    isMarketClosedToday,
    closureReason,
    isPastPickupTime,
    isPastBriefingTime,
    isPreMarketWindow,
    isBriefingWindow,
    isMarketOpen,
    morningStage,
    windowLabel,
    nextPickupSummary,
  };
}
