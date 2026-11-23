import { jsPDF } from 'jspdf';
import {
  DOC_SECTIONS,
  DOCUMENTATION_META,
  GLOSSARY_ENTRIES,
} from '../data/documentationContent.ts';
import {
  PROFIT_STRETCH_LABELS,
  type ContextSixV12Controls,
  type FundWorkspace,
} from '../types/capitalgrid.ts';

/**
 * Replaces symbols that built-in Type1 Helvetica/Courier PDF fonts cannot encode cleanly
 * (such as ₹, ≥, ≤, →, ×, —, ·) with clean ASCII-safe typographic equivalents.
 */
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

export function exportDocumentationPdf(options?: {
  fund?: FundWorkspace | null;
  controls?: ContextSixV12Controls | null;
}): void {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const marginX = 16;
  const contentWidth = pageWidth - marginX * 2;
  const topMargin = 18;
  const bottomMargin = 18;
  const maxY = pageHeight - bottomMargin;

  let y = topMargin;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > maxY) {
      doc.addPage();
      y = topMargin + 6;
    }
  };

  const drawWrappedText = (
    text: string,
    opts: {
      x?: number;
      width?: number;
      font?: 'helvetica' | 'courier';
      style?: 'normal' | 'bold' | 'italic';
      size?: number;
      lineHeight?: number;
      color?: [number, number, number];
      gapAfter?: number;
    } = {}
  ) => {
    const {
      x = marginX,
      width = contentWidth,
      font = 'helvetica',
      style = 'normal',
      size = 9.5,
      lineHeight = 4.6,
      color = [51, 65, 85],
      gapAfter = 2.5,
    } = opts;

    doc.setFont(font, style);
    doc.setFontSize(size);
    doc.setTextColor(color[0], color[1], color[2]);

    const clean = sanitizePdfText(text);
    const lines = doc.splitTextToSize(clean, width) as string[];

    for (const line of lines) {
      ensureSpace(lineHeight + 1);
      doc.text(line, x, y);
      y += lineHeight;
    }
    y += gapAfter;
  };

  const drawSectionDivider = () => {
    ensureSpace(4);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 5;
  };

  const drawTable = (
    title: string,
    columns: [string, string, string],
    rows: Array<[string, string, string]>,
    colFractions: [number, number, number] = [0.25, 0.22, 0.53]
  ) => {
    ensureSpace(18);
    drawWrappedText(title, {
      style: 'bold',
      size: 10,
      color: [15, 23, 42],
      gapAfter: 2,
    });

    const colWidths = [
      contentWidth * colFractions[0],
      contentWidth * colFractions[1],
      contentWidth * colFractions[2],
    ];
    const colXs = [marginX, marginX + colWidths[0], marginX + colWidths[0] + colWidths[1]];
    const padX = 2.2;
    const padY = 2.2;

    const drawHeaderRow = () => {
      ensureSpace(9);
      doc.setFillColor(15, 23, 42);
      doc.rect(marginX, y - 3.5, contentWidth, 7.2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(255, 255, 255);
      for (let c = 0; c < 3; c++) {
        doc.text(sanitizePdfText(columns[c]), colXs[c] + padX, y + 1.1);
      }
      y += 6.2;
    };

    drawHeaderRow();

    rows.forEach((row, rIdx) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      const cellLines = [
        doc.splitTextToSize(sanitizePdfText(row[0]), colWidths[0] - padX * 2) as string[],
        doc.splitTextToSize(sanitizePdfText(row[1]), colWidths[1] - padX * 2) as string[],
        doc.splitTextToSize(sanitizePdfText(row[2]), colWidths[2] - padX * 2) as string[],
      ];
      const maxLines = Math.max(cellLines[0].length, cellLines[1].length, cellLines[2].length);
      const rowHeight = Math.max(6.8, maxLines * 3.8 + padY * 2);

      if (y + rowHeight > maxY) {
        doc.addPage();
        y = topMargin + 6;
        drawHeaderRow();
      }

      if (rIdx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX, y - 2.2, contentWidth, rowHeight, 'F');
      }

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(marginX, y - 2.2 + rowHeight, pageWidth - marginX, y - 2.2 + rowHeight);

      for (let c = 0; c < 3; c++) {
        doc.setFont('helvetica', c === 0 ? 'bold' : 'normal');
        doc.setFontSize(8.1);
        doc.setTextColor(c === 0 ? 15 : 51, c === 0 ? 23 : 65, c === 0 ? 42 : 85);
        cellLines[c].forEach((line, lIdx) => {
          doc.text(line, colXs[c] + padX, y + 1.3 + lIdx * 3.8);
        });
      }

      y += rowHeight;
    });

    y += 4;
  };

  // --- Cover / Title Banner ---
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 48, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(255, 255, 255);
  doc.text(sanitizePdfText(DOCUMENTATION_META.title), marginX, 19);

  doc.setFont('courier', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(sanitizePdfText(DOCUMENTATION_META.version), marginX, 27);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(226, 232, 240);
  const subLines = doc.splitTextToSize(
    sanitizePdfText(DOCUMENTATION_META.subtitle),
    contentWidth
  ) as string[];
  subLines.forEach((line, idx) => {
    doc.text(line, marginX, 34 + idx * 4.2);
  });

  y = 58;

  // --- Metadata & Active Workspace Configuration Box ---
  const generatedStr = new Date().toISOString().slice(0, 10);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  const metaBoxHeight = options?.fund && options?.controls ? 28 : 14;
  doc.rect(marginX, y - 4, contentWidth, metaBoxHeight, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(
    sanitizePdfText(
      `Generated: ${generatedStr}   |   Sections: ${DOC_SECTIONS.length} Chapters + ${GLOSSARY_ENTRIES.length} Glossary Terms`
    ),
    marginX + 3,
    y + 1.5
  );

  if (options?.fund && options?.controls) {
    const f = options.fund;
    const c = options.controls;
    doc.setFont('courier', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(51, 65, 85);
    const snap1 = sanitizePdfText(
      `Active Workspace: ${f.name} | D_base Rs.${f.dBase} | Cap ${f.capMultiplier}x | Dip -${f.dipTriggerPct}% | Target +${f.targetProfitPct}% | Liquid ${f.liquidSymbol}`
    );
    const snap2 = sanitizePdfText(
      `Live Controls: Buy >= ${c.minEntryScore} | Dip >= ${c.minDipScore} | Liq >= Rs.${c.minTurnoverCr}Cr | Max RSI14 <= ${c.maxRsi14} | Theme Cap: ${c.maxEtfsPerTheme > 0 ? `Max ${c.maxEtfsPerTheme}/Theme` : 'Off'}`
    );
    const snap3 = sanitizePdfText(
      `Exit Mode: ${PROFIT_STRETCH_LABELS[c.profitStretchMode]} | Smart Parking: ${c.allowParkedMultiDip ? 'ON' : 'OFF'} | Exclude Overseas: ${c.excludeOverseas ? 'ON' : 'OFF'}`
    );
    doc.text(snap1, marginX + 3, y + 8);
    doc.text(snap2, marginX + 3, y + 13.5);
    doc.text(snap3, marginX + 3, y + 19);
  }

  y += metaBoxHeight + 5;

  // --- Table of Contents ---
  drawWrappedText('Table of Contents', {
    style: 'bold',
    size: 11.5,
    color: [15, 23, 42],
    gapAfter: 2,
  });

  DOC_SECTIONS.forEach((sec) => {
    drawWrappedText(`${sec.number}. ${sec.title}  -  ${sec.subtitle}`, {
      size: 8.8,
      lineHeight: 4.2,
      color: [51, 65, 85],
      gapAfter: 0.8,
    });
  });
  const glossaryChapterNum = String(DOC_SECTIONS.length + 1).padStart(2, '0');
  drawWrappedText(
    `${glossaryChapterNum}. Complete A-Z Glossary & Terminology Reference (${GLOSSARY_ENTRIES.length} terms)`,
    {
      size: 8.8,
      lineHeight: 4.2,
      color: [51, 65, 85],
      gapAfter: 4,
    }
  );

  // --- Render Every Chapter ---
  for (const section of DOC_SECTIONS) {
    drawSectionDivider();
    ensureSpace(22);

    drawWrappedText(`${section.number}. ${section.title}`, {
      style: 'bold',
      size: 13,
      lineHeight: 5.5,
      color: [15, 23, 42],
      gapAfter: 1,
    });
    drawWrappedText(section.subtitle, {
      style: 'italic',
      size: 9,
      lineHeight: 4.2,
      color: [100, 116, 139],
      gapAfter: 3,
    });

    drawWrappedText(section.summary, {
      style: 'normal',
      size: 9.4,
      lineHeight: 4.6,
      color: [30, 41, 59],
      gapAfter: 3,
    });

    if (section.paragraphs) {
      for (const para of section.paragraphs) {
        drawWrappedText(para, {
          size: 9.1,
          lineHeight: 4.5,
          color: [51, 65, 85],
          gapAfter: 2.5,
        });
      }
    }

    if (section.formulas) {
      for (const fb of section.formulas) {
        const formulaLines = doc.splitTextToSize(
          sanitizePdfText(fb.formula),
          contentWidth - 8
        ) as string[];
        const expLines = doc.splitTextToSize(
          sanitizePdfText(fb.explanation),
          contentWidth - 8
        ) as string[];
        const boxHeight = 8 + formulaLines.length * 4 + expLines.length * 3.9 + 3;

        ensureSpace(boxHeight + 3);
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.25);
        doc.rect(marginX, y - 2.5, contentWidth, boxHeight, 'FD');

        let innerY = y + 2;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.6);
        doc.setTextColor(15, 23, 42);
        doc.text(sanitizePdfText(fb.label), marginX + 4, innerY);
        innerY += 4.5;

        doc.setFont('courier', 'bold');
        doc.setFontSize(8.1);
        doc.setTextColor(15, 23, 42);
        for (const fl of formulaLines) {
          doc.text(fl, marginX + 4, innerY);
          innerY += 4;
        }

        innerY += 0.8;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.2);
        doc.setTextColor(71, 85, 105);
        for (const el of expLines) {
          doc.text(el, marginX + 4, innerY);
          innerY += 3.9;
        }

        y += boxHeight + 3;
      }
    }

    if (section.bulletGroups) {
      for (const group of section.bulletGroups) {
        ensureSpace(12);
        drawWrappedText(group.heading, {
          style: 'bold',
          size: 10,
          color: [15, 23, 42],
          gapAfter: 1.8,
        });
        for (const item of group.items) {
          drawWrappedText(`-  ${item}`, {
            x: marginX + 2.5,
            width: contentWidth - 2.5,
            size: 8.8,
            lineHeight: 4.3,
            color: [51, 65, 85],
            gapAfter: 1.6,
          });
        }
        y += 1.5;
      }
    }

    if (section.table) {
      drawTable(section.table.title, section.table.columns, section.table.rows);
    }

    if (section.workedExample) {
      const stepBlocks = section.workedExample.steps.map(
        (s) => doc.splitTextToSize(sanitizePdfText(s), contentWidth - 8) as string[]
      );
      const totalStepLines = stepBlocks.reduce((acc, arr) => acc + arr.length, 0);
      const boxHeight = 9 + totalStepLines * 4.1 + section.workedExample.steps.length * 1.4;

      ensureSpace(boxHeight + 4);
      doc.setFillColor(240, 253, 244);
      doc.setDrawColor(187, 247, 208);
      doc.setLineWidth(0.3);
      doc.rect(marginX, y - 2.5, contentWidth, boxHeight, 'FD');

      let innerY = y + 2;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(20, 83, 45);
      doc.text(sanitizePdfText(section.workedExample.title), marginX + 4, innerY);
      innerY += 5;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.4);
      doc.setTextColor(22, 101, 52);
      for (const lines of stepBlocks) {
        for (const l of lines) {
          doc.text(l, marginX + 4, innerY);
          innerY += 4.1;
        }
        innerY += 1.4;
      }

      y += boxHeight + 4;
    }
  }

  // --- Final Chapter: Complete A-Z Glossary ---
  doc.addPage();
  y = topMargin + 6;
  drawWrappedText(`${glossaryChapterNum}. Complete A-Z Glossary & Terminology Reference`, {
    style: 'bold',
    size: 13,
    lineHeight: 5.5,
    color: [15, 23, 42],
    gapAfter: 1.5,
  });
  drawWrappedText(
    'Every acronym, rule code, guardrail, simulation KPI, and accounting term used across CapitalGrid-ETF.',
    {
      style: 'italic',
      size: 9,
      color: [100, 116, 139],
      gapAfter: 4,
    }
  );

  const glossaryRows: Array<[string, string, string]> = GLOSSARY_ENTRIES.map((g) => [
    g.term,
    g.category,
    g.definition,
  ]);
  drawTable(
    `Master Terminology Index (${GLOSSARY_ENTRIES.length} Entries)`,
    ['Term / Symbol', 'Domain', 'Detailed Definition'],
    glossaryRows,
    [0.26, 0.19, 0.55]
  );

  // --- Stamp Running Headers & Page Numbers on All Pages ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    if (p > 1) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(148, 163, 184);
      doc.text('CapitalGrid-ETF Operating Manual (ContextSix-ETF v1.4 | DD3X-PARKING | News AI)', marginX, 11);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(marginX, 13, pageWidth - marginX, 13);
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - marginX, pageHeight - 9, {
      align: 'right',
    });
    doc.text(sanitizePdfText(`Generated ${generatedStr}`), marginX, pageHeight - 9);
  }

  doc.save(`CapitalGrid-ETF-Documentation-${generatedStr}.pdf`);
}
