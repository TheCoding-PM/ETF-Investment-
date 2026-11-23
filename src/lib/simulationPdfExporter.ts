import { jsPDF } from 'jspdf';
import { formatThemeClusterLabel } from './universe.ts';
import { PROFIT_STRETCH_LABELS } from '../types/capitalgrid.ts';
import type { SimulationExitReason, SimulationReport, SimulatedTrade } from '../types/simulation.ts';

export interface MonthlyPerformanceRow {
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. Jan 2026
  tradingDays: number;
  buysCount: number;
  capitalDeployed: number;
  exitsCount: number;
  realizedNetPnl: number;
  realizedGrossPnl: number;
  monthEndNav: number;
  monthlyReturnPct: number;
  niftyMonthlyPct: number;
  alphaMonthlyPct: number;
  openLotsAtMonthEnd: number;
}

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  const idx = Number(m) - 1;
  if (idx >= 0 && idx < 12) return `${MONTH_SHORT[idx]} ${y}`;
  return monthKey;
}

export function computeMonthlyBreakdown(report: SimulationReport): MonthlyPerformanceRow[] {
  const months = Array.from(new Set(report.equityCurve.map((p) => p.date.slice(0, 7)))).sort();
  let prevNav = report.summary.initialCapital;
  let prevNifty = report.summary.initialCapital;
  const rows: MonthlyPerformanceRow[] = [];

  for (const monthKey of months) {
    const pts = report.equityCurve.filter((p) => p.date.startsWith(monthKey));
    if (pts.length === 0) continue;
    const endPt = pts[pts.length - 1];
    const buys = report.trades.filter((t) => t.entryDate.startsWith(monthKey));
    const exits = report.trades.filter((t) => t.exitDate && t.exitDate.startsWith(monthKey));
    const capitalDeployed = buys.reduce((s, t) => s + t.investedAmt, 0);
    const realizedNetPnl = exits.reduce((s, t) => s + t.netPnl, 0);
    const realizedGrossPnl = exits.reduce((s, t) => s + t.grossPnl, 0);
    const monthlyReturnPct =
      prevNav > 0 ? ((endPt.portfolioValue - prevNav) / prevNav) * 100 : 0;
    const niftyMonthlyPct =
      prevNifty > 0 ? ((endPt.niftyBenchmarkValue - prevNifty) / prevNifty) * 100 : 0;

    rows.push({
      monthKey,
      monthLabel: formatMonthLabel(monthKey),
      tradingDays: pts.length,
      buysCount: buys.length,
      capitalDeployed,
      exitsCount: exits.length,
      realizedNetPnl,
      realizedGrossPnl,
      monthEndNav: endPt.portfolioValue,
      monthlyReturnPct,
      niftyMonthlyPct,
      alphaMonthlyPct: monthlyReturnPct - niftyMonthlyPct,
      openLotsAtMonthEnd: endPt.openLotsCount,
    });

    prevNav = endPt.portfolioValue;
    prevNifty = endPt.niftyBenchmarkValue;
  }

  return rows;
}

function sanitizePdfText(input: string): string {
  return input
    .replace(/₹/g, 'Rs. ')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/→/g, '->')
    .replace(/×/g, 'x')
    .replace(/−/g, '-')
    .replace(/—/g, ' - ')
    .replace(/–/g, '-')
    .replace(/·/g, ' | ')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'");
}

function fmtRs(val: number, decimals = 0): string {
  const neg = val < 0;
  const abs = Math.abs(val);
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(abs);
  return `${neg ? '-' : ''}Rs. ${formatted}`;
}

function fmtSignedPct(val: number, decimals = 2): string {
  return `${val >= 0 ? '+' : ''}${val.toFixed(decimals)}%`;
}

const RULE_SHORT: Record<SimulatedTrade['rule'], string> = {
  P1_DIP_3PCT: 'P1 Dip',
  P1_PARKED_MULTI_DIP: 'P1 MultiDip',
  P2_TOP5_NEW: 'P2 New',
  P3_TOP5_REVISIT: 'P3 Revisit',
};

const EXIT_SHORT: Record<SimulationExitReason, string> = {
  TARGET_6PCT: '+6% Target',
  STRETCH_SMA10: 'Stretch SMA10',
  STRETCH_FLOOR: 'Stretch Floor',
  STRETCH_CAP: 'Stretch Cap',
  STRETCH_CONTEXT_BREAK: 'Context Exit',
  OPEN_MTM: 'Open MTM',
};

export function buildSimulationReportPdf(report: SimulationReport): {
  doc: jsPDF;
  filename: string;
} {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;
  const topMargin = 16;
  const bottomMargin = 16;
  const maxY = pageHeight - bottomMargin;

  let y = topMargin;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > maxY) {
      doc.addPage();
      y = topMargin + 6;
    }
  };

  const drawSectionHeading = (num: string, title: string, subtitle?: string) => {
    ensureSpace(16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(100, 116, 139);
    doc.text(`SECTION ${num}`, marginX, y);
    y += 4.5;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text(sanitizePdfText(title), marginX, y);
    y += 4.5;

    if (subtitle) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.6);
      doc.setTextColor(71, 85, 105);
      const subLines = doc.splitTextToSize(sanitizePdfText(subtitle), contentWidth) as string[];
      for (const l of subLines) {
        ensureSpace(4.2);
        doc.text(l, marginX, y);
        y += 3.9;
      }
    }

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(marginX, y + 1, pageWidth - marginX, y + 1);
    y += 5.5;
  };

  const drawTable = (
    headers: string[],
    rows: string[][],
    colFractions: number[],
    alignments?: Array<'left' | 'right'>,
    opts?: { fontSize?: number; highlightLastRow?: boolean }
  ) => {
    const fontSize = opts?.fontSize ?? 7.7;
    const lineH = fontSize * 0.44;
    const colWidths = colFractions.map((f) => contentWidth * f);
    const colX: number[] = [];
    let accX = marginX;
    for (const w of colWidths) {
      colX.push(accX);
      accX += w;
    }

    const drawHeaderRow = () => {
      ensureSpace(9);
      doc.setFillColor(15, 23, 42);
      doc.rect(marginX, y - 3.3, contentWidth, 6.4, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(fontSize);
      doc.setTextColor(255, 255, 255);
      headers.forEach((h, i) => {
        const align = alignments?.[i] ?? 'left';
        const tx = align === 'right' ? colX[i] + colWidths[i] - 1.5 : colX[i] + 1.5;
        doc.text(sanitizePdfText(h), tx, y + 0.6, { align });
      });
      y += 5.2;
    };

    drawHeaderRow();

    rows.forEach((row, rowIdx) => {
      const isLast = Boolean(opts?.highlightLastRow && rowIdx === rows.length - 1);
      const wrappedCols = row.map(
        (cell, i) =>
          doc.splitTextToSize(sanitizePdfText(cell), Math.max(8, colWidths[i] - 3)) as string[]
      );
      const maxLines = Math.max(1, ...wrappedCols.map((c) => c.length));
      const rowH = Math.max(5.5, maxLines * lineH + 2.4);

      if (y + rowH > maxY) {
        doc.addPage();
        y = topMargin + 6;
        drawHeaderRow();
      }

      if (isLast) {
        doc.setFillColor(241, 245, 249);
        doc.rect(marginX, y - 3.2, contentWidth, rowH, 'F');
      } else if (rowIdx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX, y - 3.2, contentWidth, rowH, 'F');
      }

      doc.setFont('helvetica', isLast ? 'bold' : 'normal');
      doc.setFontSize(fontSize);
      doc.setTextColor(isLast ? 15 : 51, isLast ? 23 : 65, isLast ? 42 : 85);

      wrappedCols.forEach((lines, i) => {
        const align = alignments?.[i] ?? 'left';
        const tx = align === 'right' ? colX[i] + colWidths[i] - 1.5 : colX[i] + 1.5;
        lines.forEach((ln, lIdx) => {
          doc.text(ln, tx, y + lIdx * lineH, { align });
        });
      });

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.15);
      doc.line(marginX, y + rowH - 3.2, pageWidth - marginX, y + rowH - 3.2);
      y += rowH;
    });

    y += 3.5;
  };

  const s = report.summary;
  const p = report.params;
  const monthlyRows = computeMonthlyBreakdown(report);
  const generatedOn = new Date().toISOString().slice(0, 10);

  // ================= COVER BANNER =================
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 44, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    'CAPITALGRID-ETF  |  CONTEXTSIX-ETF v1.4  |  ZERO-LOOK-AHEAD HISTORICAL AUDIT REPORT',
    marginX,
    13
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(19);
  doc.setTextColor(255, 255, 255);
  doc.text('Verified Real-Market ETF Strategy Simulation', marginX, 23.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    sanitizePdfText(
      `Period: ${s.actualFirstTradeDate} to ${s.actualEndDate} (${s.tradingDaysSimulated} NSE trading days)  |  Plan: ${p.entryCount} slots x ${fmtRs(p.trancheSize)} = ${fmtRs(s.initialCapital)}`
    ),
    marginX,
    31.5
  );

  doc.setFontSize(8.3);
  doc.setTextColor(148, 163, 184);
  doc.text(
    sanitizePdfText(
      `Data Feed: ${report.dataSource.provider} (${report.dataSource.loadedEtfsCount}/${report.dataSource.requestedEtfsCount} NSE ETFs)  |  Tax: ${p.includeStcgTax ? '20% STCG Included' : 'Pre-Tax (Friction Included)'}  |  Generated: ${generatedOn}`
    ),
    marginX,
    38.5
  );

  y = 53;

  // ================= SECTION 01: EXECUTIVE PERFORMANCE SUMMARY =================
  drawSectionHeading(
    '01',
    'Executive Performance Summary',
    `Starting with ${fmtRs(s.initialCapital)} deployed in ${fmtRs(p.trancheSize)} tranches (${p.mode === 'RECYCLE_POOL' ? 'Recycled Capital Pool' : 'Fixed Entries'}) using real NSE daily prices.`
  );

  const kpiCards: Array<{ label: string; value: string; sub: string }> = [
    {
      label: 'Ending Portfolio Value',
      value: fmtRs(s.endingPortfolioValue, 2),
      sub: `From ${fmtRs(s.initialCapital)} seed`,
    },
    {
      label: 'Total Net Profit',
      value: `${s.totalNetPnl >= 0 ? '+' : ''}${fmtRs(s.totalNetPnl, 2)}`,
      sub: `${fmtSignedPct(s.totalReturnPct)} period | ${fmtSignedPct(s.cagrPct)} CAGR`,
    },
    {
      label: 'Realized Profit (Closed Exits)',
      value: `${s.realizedNetPnl >= 0 ? '+' : ''}${fmtRs(s.realizedNetPnl, 2)}`,
      sub: `${s.closedTradesCount} closed wins (${s.winRateClosedPct.toFixed(0)}% win rate)`,
    },
    {
      label: 'Liquid Cash Interest',
      value: `+${fmtRs(s.liquidYieldEarned, 2)}`,
      sub: `Idle cash parked in LIQUIDBEES`,
    },
    {
      label: 'Open Positions (MTM)',
      value: `${s.unrealizedMtmPnl >= 0 ? '+' : ''}${fmtRs(s.unrealizedMtmPnl, 2)}`,
      sub: `${s.openTradesCount} active lots (cost ${fmtRs(s.endingOpenCostVal)})`,
    },
    {
      label: 'Max Portfolio Drawdown',
      value: `${s.maxPortfolioDrawdownPct.toFixed(2)}%`,
      sub: `Peak deployed ${fmtRs(s.peakDeployedCapital)}`,
    },
    {
      label: 'Nifty 50 Benchmark',
      value: fmtSignedPct(s.niftyLumpSumReturnPct),
      sub: `End value ${fmtRs(s.niftyLumpSumEndValue)}`,
    },
    {
      label: 'Net Alpha vs Nifty 50',
      value: fmtSignedPct(s.alphaVsNiftyLumpSumPct),
      sub: `Avg exit speed: ${s.avgCalendarDaysToExit.toFixed(1)} cal days`,
    },
  ];

  const cardCols = 4;
  const cardGap = 3;
  const cardW = (contentWidth - cardGap * (cardCols - 1)) / cardCols;
  const cardH = 19;

  for (let row = 0; row < 2; row++) {
    ensureSpace(cardH + 4);
    for (let col = 0; col < cardCols; col++) {
      const card = kpiCards[row * cardCols + col];
      const cx = marginX + col * (cardW + cardGap);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.rect(cx, y, cardW, cardH, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(100, 116, 139);
      doc.text(sanitizePdfText(card.label.toUpperCase()), cx + 2.5, y + 4.8);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.2);
      doc.setTextColor(15, 23, 42);
      doc.text(sanitizePdfText(card.value), cx + 2.5, y + 11.2);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(71, 85, 105);
      doc.text(sanitizePdfText(card.sub), cx + 2.5, y + 16.2);
    }
    y += cardH + 3.5;
  }

  y += 2;

  // ================= ZERO-LOOK-AHEAD VERIFICATION BOX =================
  const antiCheatBullets = [
    '1. Strict Point-in-Time Indicators (t <= current day): Every SMA-200, SMA-50, SMA-10, RSI-14, RSI-2, MFI-14, ATR-20, and 20-day turnover metric is calculated strictly using historical bars on or before trading day t. Future prices are never visible to the engine.',
    '2. Point-in-Time Cross-Sectional Ranking: Daily 21-day and 63-day momentum percentiles are ranked strictly across ETFs trading on day t with zero look-ahead normalization.',
    '3. Realistic Execution & No Same-Day Exit Cheating: Entries fill at day t closing price; exits are evaluated strictly from day t+1 onward. Profit-Stretch trailing exits settle at EOD close price rather than cherry-picking intraday highs.',
    '4. Full 11-Month Pre-Start Warmup: Historical NSE OHLCV bars are pre-loaded 11+ months prior to start date so 200-SMA and MFI-14 are fully valid from Trading Day 1.',
    `5. Real Indian Costs Applied: Delivery STT (0.10%) + brokerage/stamp friction (0.05%) deducted on every buy & sell (${fmtRs(s.totalFrictionPaid, 2)} total)${p.includeStcgTax ? `, plus 20% STCG tax (${fmtRs(s.totalStcgTaxPaid, 2)}) on realized gains` : ' (20% STCG tax toggle: OFF in this run)'}.`,
  ];

  const wrappedBullets = antiCheatBullets.map(
    (b) => doc.splitTextToSize(sanitizePdfText(b), contentWidth - 8) as string[]
  );
  const bulletLinesCount = wrappedBullets.reduce((acc, arr) => acc + arr.length, 0);
  const boxH = 10 + bulletLinesCount * 3.6 + antiCheatBullets.length * 1.2;

  ensureSpace(boxH + 4);
  doc.setFillColor(240, 253, 244);
  doc.setDrawColor(187, 247, 208);
  doc.setLineWidth(0.35);
  doc.rect(marginX, y, contentWidth, boxH, 'FD');

  let innerY = y + 5.2;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(20, 83, 45);
  doc.text('ZERO-LOOK-AHEAD INTEGRITY CERTIFICATE ("NO CHEATING" AUDIT)', marginX + 4, innerY);
  innerY += 4.8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(22, 101, 52);
  for (const lines of wrappedBullets) {
    for (const ln of lines) {
      doc.text(ln, marginX + 4, innerY);
      innerY += 3.6;
    }
    innerY += 1.2;
  }
  y += boxH + 6;

  // ================= SECTION 02: MONTH-BY-MONTH PERFORMANCE LEDGER =================
  drawSectionHeading(
    '02',
    'Month-by-Month Performance & Profit Breakdown',
    'Monthly capital deployment, closed exit profits, month-end portfolio NAV, and Nifty 50 benchmark comparison.'
  );

  const monthTableRows = monthlyRows.map((m) => [
    m.monthLabel,
    String(m.buysCount),
    fmtRs(m.capitalDeployed),
    String(m.exitsCount),
    `${m.realizedNetPnl >= 0 ? '+' : ''}${fmtRs(m.realizedNetPnl)}`,
    fmtRs(m.monthEndNav),
    fmtSignedPct(m.monthlyReturnPct),
    fmtSignedPct(m.niftyMonthlyPct),
    String(m.openLotsAtMonthEnd),
  ]);

  monthTableRows.push([
    'TOTAL / PERIOD',
    String(s.totalEntriesExecuted),
    fmtRs(s.totalCapitalTurnedOver),
    String(s.closedTradesCount),
    `${s.realizedNetPnl >= 0 ? '+' : ''}${fmtRs(s.realizedNetPnl)}`,
    fmtRs(s.endingPortfolioValue),
    fmtSignedPct(s.totalReturnPct),
    fmtSignedPct(s.niftyLumpSumReturnPct),
    String(s.openTradesCount),
  ]);

  drawTable(
    ['Month', 'Buys', 'Deployed', 'Exits', 'Realized Net', 'End NAV', 'Port %', 'Nifty %', 'Open'],
    monthTableRows,
    [0.14, 0.07, 0.14, 0.07, 0.14, 0.14, 0.11, 0.11, 0.08],
    ['left', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'right'],
    { fontSize: 7.6, highlightLastRow: true }
  );

  // ================= SECTION 03: MODEL RULES & GUARDRAILS AUDIT =================
  drawSectionHeading(
    '03',
    'Active ContextSix-ETF v1.4 Model Rules & Guardrail Audit',
    'Exact strategy parameters and how often each protective guardrail activated during the simulation.'
  );

  const configRows: string[][] = [
    ['Capital Plan & Mode', `${p.entryCount} slots x ${fmtRs(p.trancheSize)} = ${fmtRs(s.initialCapital)} (${p.mode === 'RECYCLE_POOL' ? 'Recycle Pool' : 'Fixed Entries'})`, `Capital Velocity: ${s.capitalVelocityTurns.toFixed(2)}x | Avg Utilization: ${s.avgCapitalUtilizationPct.toFixed(1)}%`],
    ['Buy Floor / Dip Floor', `Buy >= ${p.minEntryScore} | Dip-Add >= ${p.minDipScore}`, `Days Parked in LIQUIDBEES: ${s.daysParkedCount} | Multi-Dip Deploys: ${s.parkedMultiDipEntries}`],
    ['Uptrend & RSI Peak Brake', `Price > 200-SMA | Max RSI-14 <= ${p.maxRsi14 > 0 ? p.maxRsi14 : 'OFF'} | Red-Dip RSI-2 <= 20`, `Overheated RSI-14 Blocks: ${s.rsi14OverboughtBlockedCount} | Macro Vetoes: ${s.macroVetoBlockedCount}`],
    ['Theme / Sector Cluster Cap', p.maxEtfsPerTheme > 0 ? `Max ${p.maxEtfsPerTheme} distinct ETF per Theme (20 NSE Clusters)` : 'Disabled (Unlimited)', `Duplicate-Theme Entries Blocked: ${s.themeCapBlockedCount} (Dip-adds into held ETFs allowed up to Cap ${p.capMultiplier}x)`],
    ['Exit & Elite Profit-Stretch', `Base +${p.targetProfitPct.toFixed(1)}% | ${PROFIT_STRETCH_LABELS[p.profitStretchMode]}`, `Stretched Winners: ${s.stretchedTradesCount} | Avg Stretch Return: ${fmtSignedPct(s.avgStretchedReturnPct)} | Max Trade: ${fmtSignedPct(s.maxSingleTradeReturnPct)}`],
    ['Liquidity & Overseas Gate', `Min 20d Turnover >= Rs. ${p.minTurnoverCr} Cr | RBI Overseas Cap: ${p.excludeOverseas ? 'Excluded' : 'Allowed'}`, `Thin-Liquidity Skips: ${s.liquidityBlockedCount} | Dip Trigger: -${p.dipTriggerPct.toFixed(1)}%`],
  ];

  drawTable(
    ['Control / Rule', 'Active Setting', 'Observed Simulation Impact'],
    configRows,
    [0.24, 0.36, 0.4],
    ['left', 'left', 'left'],
    { fontSize: 7.5 }
  );

  // ================= SECTION 04: RULE ATTRIBUTION & TOP ETF BREAKDOWN =================
  drawSectionHeading(
    '04',
    'Entry Rule Attribution & Top ETF Performance',
    'Breakdown of trades by DD3X-PARKING entry rule and top contributing ETFs across the simulation window.'
  );

  const ruleRows = report.ruleBreakdown.map((r) => [
    RULE_SHORT[r.rule],
    String(r.totalTrades),
    String(r.closedTrades),
    String(r.openTrades),
    `${r.avgCalendarDays.toFixed(1)}d`,
    `${r.totalNetPnl >= 0 ? '+' : ''}${fmtRs(r.totalNetPnl, 2)}`,
    fmtSignedPct(r.avgNetReturnPct),
  ]);

  if (ruleRows.length > 0) {
    drawTable(
      ['Allocation Rule', 'Total', 'Closed', 'Open', 'Avg Hold', 'Net P&L', 'Avg Return'],
      ruleRows,
      [0.24, 0.1, 0.1, 0.1, 0.14, 0.18, 0.14],
      ['left', 'right', 'right', 'right', 'right', 'right', 'right'],
      { fontSize: 7.6 }
    );
  }

  const etfRows = report.etfBreakdown.slice(0, 15).map((e) => [
    e.symbol,
    e.category,
    `${e.closedTrades}/${e.totalTrades}`,
    `${e.avgCalendarDays.toFixed(1)}d`,
    fmtRs(e.totalInvestedTurnover),
    `${e.totalNetPnl >= 0 ? '+' : ''}${fmtRs(e.totalNetPnl, 2)}`,
    fmtSignedPct(e.avgNetReturnPct),
  ]);

  if (etfRows.length > 0) {
    drawTable(
      ['ETF Symbol', 'Category', 'Closed/Total', 'Avg Hold', 'Turnover', 'Net P&L', 'Avg Ret %'],
      etfRows,
      [0.18, 0.16, 0.12, 0.11, 0.15, 0.16, 0.12],
      ['left', 'left', 'right', 'right', 'right', 'right', 'right'],
      { fontSize: 7.5 }
    );
  }

  // ================= SECTION 05: COMPLETE TRADE-BY-TRADE AUDIT LEDGER =================
  drawSectionHeading(
    '05',
    `Complete Trade-by-Trade Audit Ledger (${report.trades.length} Lots)`,
    'Every individual entry and exit lot verified against historical NSE daily prices. Open lots marked at ending close price (MTM).'
  );

  const tradeRows = report.trades.map((t) => [
    String(t.tradeNo),
    t.symbol,
    formatThemeClusterLabel(t.themeCluster).slice(0, 14),
    RULE_SHORT[t.rule],
    t.entryScore.toFixed(0),
    `${t.entryDate} @ ${t.entryPx.toFixed(2)}`,
    t.exitDate ? `${t.exitDate} @ ${t.exitPx.toFixed(2)}` : `OPEN @ ${t.exitPx.toFixed(2)}`,
    `${t.calendarDays}d`,
    EXIT_SHORT[t.exitReason],
    `${t.netPnl >= 0 ? '+' : ''}${fmtRs(t.netPnl)}`,
    fmtSignedPct(t.netReturnPct),
  ]);

  drawTable(
    ['#', 'ETF', 'Theme', 'Rule', 'Scr', 'Entry', 'Exit / MTM', 'Days', 'Outcome', 'Net P&L', 'Ret %'],
    tradeRows,
    [0.04, 0.11, 0.11, 0.08, 0.05, 0.155, 0.155, 0.05, 0.1, 0.085, 0.065],
    ['right', 'left', 'left', 'left', 'right', 'left', 'left', 'right', 'left', 'right', 'right'],
    { fontSize: 6.4 }
  );

  // ================= DISCLAIMER =================
  ensureSpace(18);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.rect(marginX, y, contentWidth, 16, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);
  doc.text('TRANSPARENCY & RISK DISCLOSURE', marginX + 3, y + 4.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  const discLines = doc.splitTextToSize(
    'This report is generated deterministically from historical NSE daily OHLCV market data under strict zero-look-ahead rules for educational and strategy-audit purposes. Past backtested performance does not guarantee future returns. Actual live fills may vary due to market impact, bid-ask spreads, taxes, and ETF liquidity.',
    contentWidth - 6
  ) as string[];
  discLines.forEach((ln, idx) => {
    doc.text(ln, marginX + 3, y + 8.5 + idx * 3.2);
  });

  // ================= RUNNING HEADERS & PAGE NUMBERS =================
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    if (i > 1) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(148, 163, 184);
      doc.text(
        sanitizePdfText(
          `CapitalGrid-ETF  |  ContextSix v1.4 Verified Simulation (${s.actualFirstTradeDate} to ${s.actualEndDate})`
        ),
        marginX,
        10
      );
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(marginX, 12, pageWidth - marginX, 12);
    }

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(marginX, pageHeight - 11.5, pageWidth - marginX, pageHeight - 11.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(148, 163, 184);
    doc.text('Zero-Look-Ahead NSE Historical Audit', marginX, pageHeight - 7.5);
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - marginX, pageHeight - 7.5, {
      align: 'right',
    });
  }

  const filename = `CapitalGrid-Simulation-${s.actualFirstTradeDate}-to-${s.actualEndDate}.pdf`;
  return { doc, filename };
}

export function exportSimulationReportPdf(report: SimulationReport): string {
  const { doc, filename } = buildSimulationReportPdf(report);
  doc.save(filename);
  return filename;
}
