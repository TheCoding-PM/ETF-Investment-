import React, { useMemo, useState } from 'react';
import { Check, Download, Search, X } from 'lucide-react';
import {
  DOC_SECTIONS,
  DOCUMENTATION_META,
  GLOSSARY_ENTRIES,
  type GlossaryEntry,
} from '../data/documentationContent.ts';
import { formatINR } from '../lib/math.ts';
import { exportDocumentationPdf } from '../lib/pdfExporter.ts';
import {
  PROFIT_STRETCH_LABELS,
  type ContextSixV12Controls,
  type FundWorkspace,
} from '../types/capitalgrid.ts';

interface Props {
  fund: FundWorkspace;
  v12Controls: ContextSixV12Controls;
}

type GlossaryCategoryFilter = 'All' | GlossaryEntry['category'];

const GLOSSARY_CATEGORIES: GlossaryCategoryFilter[] = [
  'All',
  'Daily Routine & News AI',
  'Selection & Scoring',
  'Controls & Guardrails',
  'Allocation & Sizing',
  'Exits & Profit-Stretch',
  'Simulation & Metrics',
  'Ledger & Partners',
];

export const DocumentationView: React.FC<Props> = ({ fund, v12Controls }) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [glossaryCategory, setGlossaryCategory] = useState<GlossaryCategoryFilter>('All');
  const [activeSectionId, setActiveSectionId] = useState<string>(DOC_SECTIONS[0].id);
  const [exportState, setExportState] = useState<'idle' | 'exporting' | 'done'>('idle');
  const glossaryChapterNumber = String(DOC_SECTIONS.length + 1).padStart(2, '0');

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredSections = useMemo(() => {
    if (!normalizedQuery) return DOC_SECTIONS;
    return DOC_SECTIONS.filter((sec) => {
      const haystack = [
        sec.title,
        sec.subtitle,
        sec.summary,
        ...(sec.paragraphs ?? []),
        ...(sec.formulas?.flatMap((f) => [f.label, f.formula, f.explanation]) ?? []),
        ...(sec.bulletGroups?.flatMap((g) => [g.heading, ...g.items]) ?? []),
        ...(sec.table
          ? [sec.table.title, ...sec.table.columns, ...sec.table.rows.flat()]
          : []),
        ...(sec.workedExample
          ? [sec.workedExample.title, ...sec.workedExample.steps]
          : []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [normalizedQuery]);

  const filteredGlossary = useMemo(() => {
    return GLOSSARY_ENTRIES.filter((entry) => {
      if (glossaryCategory !== 'All' && entry.category !== glossaryCategory) return false;
      if (!normalizedQuery) return true;
      return (
        entry.term.toLowerCase().includes(normalizedQuery) ||
        entry.category.toLowerCase().includes(normalizedQuery) ||
        entry.definition.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [glossaryCategory, normalizedQuery]);

  const handleJumpTo = (id: string) => {
    setActiveSectionId(id);
    const el = document.getElementById(`doc-section-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleDownloadPdf = () => {
    if (exportState === 'exporting') return;
    setExportState('exporting');
    window.setTimeout(() => {
      try {
        exportDocumentationPdf({ fund, controls: v12Controls });
        setExportState('done');
        window.setTimeout(() => setExportState('idle'), 2400);
      } catch {
        setExportState('idle');
      }
    }, 30);
  };

  return (
    <div className="space-y-6">
      {/* Header & Primary Download PDF Action */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="max-w-3xl">
            <div className="text-xs font-mono text-slate-500">
              {DOCUMENTATION_META.version} · {DOC_SECTIONS.length} Chapters ·{' '}
              {GLOSSARY_ENTRIES.length} Glossary Entries
            </div>
            <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">
              {DOCUMENTATION_META.title}
            </h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              {DOCUMENTATION_META.subtitle}
            </p>
          </div>

          <button
            type="button"
            disabled={exportState === 'exporting'}
            onClick={handleDownloadPdf}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 self-start"
          >
            {exportState === 'done' ? (
              <>
                <Check className="w-4 h-4" />
                PDF Downloaded
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                {exportState === 'exporting' ? 'Generating PDF...' : 'Download Full PDF Manual'}
              </>
            )}
          </button>
        </div>

        {/* Active Workspace Live Configuration Snapshot */}
        <div className="pt-4 border-t border-slate-100">
          <div className="text-xs font-medium text-slate-500 mb-2.5">
            Your Active Workspace Configuration (Included in PDF Export)
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs font-mono tabular-nums">
            <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200/80">
              <div className="font-sans text-[11px] text-slate-500">Base Tranche / Cap</div>
              <div className="mt-0.5 font-semibold text-slate-900">
                {formatINR(fund.dBase, 0)} · {fund.capMultiplier.toFixed(1)}×
              </div>
            </div>
            <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200/80">
              <div className="font-sans text-[11px] text-slate-500">Buy / Dip Floors</div>
              <div className="mt-0.5 font-semibold text-slate-900">
                &ge;{v12Controls.minEntryScore} / &ge;{v12Controls.minDipScore} pts
              </div>
            </div>
            <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200/80">
              <div className="font-sans text-[11px] text-slate-500">Liq / Max RSI-14</div>
              <div className="mt-0.5 font-semibold text-slate-900">
                &ge;₹{v12Controls.minTurnoverCr}Cr · &le;{v12Controls.maxRsi14 || 'Off'}
              </div>
            </div>
            <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200/80">
              <div className="font-sans text-[11px] text-slate-500">Theme Cluster Cap</div>
              <div className="mt-0.5 font-semibold text-slate-900">
                {v12Controls.maxEtfsPerTheme > 0
                  ? `Max ${v12Controls.maxEtfsPerTheme} / Theme`
                  : 'Off'}
              </div>
            </div>
            <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200/80">
              <div className="font-sans text-[11px] text-slate-500">Profit-Stretch Exit</div>
              <div className="mt-0.5 font-semibold text-emerald-700 truncate" title={PROFIT_STRETCH_LABELS[v12Controls.profitStretchMode]}>
                {PROFIT_STRETCH_LABELS[v12Controls.profitStretchMode]}
              </div>
            </div>
            <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200/80">
              <div className="font-sans text-[11px] text-slate-500">Dip / Target / Liquid</div>
              <div className="mt-0.5 font-semibold text-slate-900">
                -{fund.dipTriggerPct}% / +{fund.targetProfitPct}% · {fund.liquidSymbol}
              </div>
            </div>
          </div>
        </div>

        {/* Instant Documentation Search */}
        <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-xl">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search any term, formula, rule, or control (e.g. Buy Floor, Dip Floor, RSI_2, SMA_10, Cap_3x, STCG)..."
              className="w-full pl-9 pr-9 py-2 text-xs bg-white border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear documentation search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="text-xs font-mono text-slate-500 shrink-0">
            Showing {filteredSections.length}/{DOC_SECTIONS.length} chapters ·{' '}
            {filteredGlossary.length}/{GLOSSARY_ENTRIES.length} glossary terms
          </div>
        </div>
      </div>

      {/* Two-Column Documentation Body: Sticky TOC + Full Technical Manual */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Navigation TOC */}
        <aside className="lg:col-span-3 lg:sticky lg:top-6 bg-white border border-slate-200 rounded-lg p-4 space-y-2">
          <div className="text-xs font-semibold text-slate-900 px-2 pb-2 border-b border-slate-100">
            Manual Contents
          </div>
          <nav className="space-y-0.5">
            {DOC_SECTIONS.map((sec) => {
              const isMatched = filteredSections.some((f) => f.id === sec.id);
              const isActive = activeSectionId === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  disabled={!isMatched}
                  onClick={() => handleJumpTo(sec.id)}
                  className={`w-full text-left px-2.5 py-2 rounded-md text-xs transition-colors flex items-start gap-2 ${
                    !isMatched
                      ? 'text-slate-300 cursor-not-allowed'
                      : isActive
                      ? 'bg-slate-900 text-white font-medium'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className="font-mono shrink-0 opacity-75">{sec.number}.</span>
                  <span className="leading-snug">{sec.title}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => handleJumpTo('glossary')}
              className={`w-full text-left px-2.5 py-2 rounded-md text-xs transition-colors flex items-start gap-2 ${
                activeSectionId === 'glossary'
                  ? 'bg-slate-900 text-white font-medium'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="font-mono shrink-0 opacity-75">{glossaryChapterNumber}.</span>
              <span className="leading-snug">A–Z Glossary &amp; Terminology</span>
            </button>
          </nav>
        </aside>

        {/* Right Reading Column */}
        <div className="lg:col-span-9 space-y-6">
          {filteredSections.length === 0 && filteredGlossary.length === 0 && (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-2">
              <div className="text-sm font-semibold text-slate-900">
                No matching documentation found for “{searchQuery}”
              </div>
              <p className="text-xs text-slate-500">
                Try searching for terms like Buy Floor, Dip Floor, RSI, MFI, Theme Cap, Profit-Stretch, Cap_3x, or STCG.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setGlossaryCategory('All');
                }}
                className="mt-2 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
              >
                Reset Search
              </button>
            </div>
          )}

          {filteredSections.map((section) => (
            <article
              key={section.id}
              id={`doc-section-${section.id}`}
              className="bg-white border border-slate-200 rounded-lg p-6 space-y-5 scroll-mt-6"
            >
              <header className="pb-4 border-b border-slate-100">
                <div className="text-xs font-mono text-slate-500">
                  Chapter {section.number}
                </div>
                <h2 className="mt-1 text-lg font-semibold text-slate-900">
                  {section.title}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">{section.subtitle}</p>
              </header>

              <p className="text-sm text-slate-800 leading-relaxed">{section.summary}</p>

              {section.paragraphs && (
                <div className="space-y-3">
                  {section.paragraphs.map((para, idx) => (
                    <p key={idx} className="text-sm text-slate-600 leading-relaxed">
                      {para}
                    </p>
                  ))}
                </div>
              )}

              {section.formulas && (
                <div className="space-y-3">
                  {section.formulas.map((fb, idx) => (
                    <div
                      key={idx}
                      className="rounded-md border border-slate-200 bg-slate-50/80 p-4 space-y-1.5"
                    >
                      <div className="text-xs font-semibold text-slate-900">{fb.label}</div>
                      <div className="font-mono text-xs text-slate-900 bg-white border border-slate-200/80 rounded px-3 py-2 overflow-x-auto">
                        {fb.formula}
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">{fb.explanation}</p>
                    </div>
                  ))}
                </div>
              )}

              {section.bulletGroups && (
                <div className="space-y-4">
                  {section.bulletGroups.map((group, idx) => (
                    <div key={idx} className="space-y-2">
                      <h3 className="text-sm font-semibold text-slate-900">{group.heading}</h3>
                      <ul className="space-y-2 text-xs sm:text-sm text-slate-600 leading-relaxed">
                        {group.items.map((item, i) => {
                          const splitIdx = item.indexOf(':');
                          const lead = splitIdx > 0 && splitIdx < 68 ? item.slice(0, splitIdx) : null;
                          const rest = lead ? item.slice(splitIdx + 1) : item;
                          return (
                            <li
                              key={i}
                              className="pl-3.5 relative before:content-[''] before:w-1.5 before:h-1.5 before:rounded-full before:bg-slate-400 before:absolute before:left-0 before:top-2"
                            >
                              {lead ? (
                                <>
                                  <strong className="font-semibold text-slate-900">{lead}:</strong>
                                  {rest}
                                </>
                              ) : (
                                item
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              )}

              {section.table && (
                <div className="space-y-2.5">
                  <h3 className="text-sm font-semibold text-slate-900">{section.table.title}</h3>
                  <div className="overflow-x-auto border border-slate-200 rounded-md">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <th className="py-2.5 px-3.5 font-semibold w-1/4">
                            {section.table.columns[0]}
                          </th>
                          <th className="py-2.5 px-3.5 font-semibold w-1/4">
                            {section.table.columns[1]}
                          </th>
                          <th className="py-2.5 px-3.5 font-semibold w-1/2">
                            {section.table.columns[2]}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {section.table.rows.map((row, rIdx) => (
                          <tr key={rIdx} className="hover:bg-slate-50/70 align-top">
                            <td className="py-2.5 px-3.5 font-semibold text-slate-900">
                              {row[0]}
                            </td>
                            <td className="py-2.5 px-3.5 font-mono text-slate-700 tabular-nums">
                              {row[1]}
                            </td>
                            <td className="py-2.5 px-3.5 text-slate-600 leading-relaxed">
                              {row[2]}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {section.workedExample && (
                <div className="rounded-md border border-emerald-200 bg-emerald-50/60 p-4 space-y-2">
                  <div className="text-xs font-semibold text-emerald-950">
                    {section.workedExample.title}
                  </div>
                  <ol className="space-y-1.5 text-xs text-emerald-900 leading-relaxed font-mono">
                    {section.workedExample.steps.map((step, sIdx) => (
                      <li key={sIdx}>{step}</li>
                    ))}
                  </ol>
                </div>
              )}
            </article>
          ))}

          {/* Chapter 08: Complete Searchable A-Z Glossary */}
          <section
            id="doc-section-glossary"
            className="bg-white border border-slate-200 rounded-lg p-6 space-y-4 scroll-mt-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <div className="text-xs font-mono text-slate-500">Chapter {glossaryChapterNumber}</div>
                <h2 className="mt-1 text-lg font-semibold text-slate-900">
                  Complete A–Z Glossary &amp; Terminology Reference ({filteredGlossary.length})
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Every acronym, technical indicator, rule code, guardrail, and accounting term used across the website
                </p>
              </div>
            </div>

            {/* Category Filter Segmented Bar */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
              {GLOSSARY_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setGlossaryCategory(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    glossaryCategory === cat
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {filteredGlossary.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No glossary terms match your current filter.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-md overflow-hidden">
                {filteredGlossary.map((entry) => (
                  <div
                    key={entry.term}
                    className="p-4 hover:bg-slate-50/70 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-4"
                  >
                    <div className="md:col-span-4">
                      <div className="text-xs font-mono font-semibold text-slate-900">
                        {entry.term}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">{entry.category}</div>
                    </div>
                    <div className="md:col-span-8 text-xs text-slate-700 leading-relaxed">
                      {entry.definition}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
