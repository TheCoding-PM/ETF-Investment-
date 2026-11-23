export interface DocKeyValueRow {
  term: string;
  defaultValue?: string;
  meaning: string;
}

export interface DocFormulaBlock {
  label: string;
  formula: string;
  explanation: string;
}

export interface DocBulletGroup {
  heading: string;
  items: string[];
}

export interface DocSection {
  id: string;
  number: string;
  title: string;
  subtitle: string;
  summary: string;
  paragraphs?: string[];
  formulas?: DocFormulaBlock[];
  table?: {
    title: string;
    columns: [string, string, string];
    rows: Array<[string, string, string]>;
  };
  bulletGroups?: DocBulletGroup[];
  workedExample?: {
    title: string;
    steps: string[];
  };
}

export interface GlossaryEntry {
  term: string;
  category:
    | 'Daily Routine & News AI'
    | 'Selection & Scoring'
    | 'Controls & Guardrails'
    | 'Allocation & Sizing'
    | 'Exits & Profit-Stretch'
    | 'Simulation & Metrics'
    | 'Ledger & Partners';
  definition: string;
}

export const DOCUMENTATION_META = {
  title: 'CapitalGrid-ETF Complete Operating Manual',
  version: 'ContextSix-ETF v1.4 · DD3X-PARKING · Pre-Market News AI & 14-Day Holding Memory',
  subtitle:
    'Comprehensive technical and plain-English reference covering the 08:30 → 09:00 IST morning routine, Daily Update, Strict News Audit, Intraday Dual-GTT triggers, per-ETF 14-day AI commentary, scoring rules, guardrails, allocation, Profit-Stretch, simulation, treasury ledger, and glossary.',
};

export const DOC_SECTIONS: DocSection[] = [
  {
    id: 'overview',
    number: '01',
    title: 'System Overview & Daily Operating Loop',
    subtitle: 'How all workspace modules connect into one disciplined NSE ETF swing-compounding engine',
    summary:
      'CapitalGrid-ETF is a rules-based Indian NSE ETF swing-trading and fund-accounting platform. Instead of relying on gut feel, single-stock risk, or arbitrary stop-losses, it reads live pre-market news at 08:30 IST, ranks all 75 NSE ETFs, generates your 09:00 IST action plan and per-ETF AI holding notes before the 09:15 IST open, deploys fixed capital tranches into fresh sector leaders or controlled dips, stretches elite trends past +6.0% with Dual-GTT profit protection, and settles every realized gain through a transparent post-tax treasury waterfall.',
    paragraphs: [
      'The platform operates on a clear separation of concerns: Daily Update is your single distraction-free daily decision screen (Buy/Wait, Sell & Intraday Triggers, and 2-comment per-ETF AI notes); News Audit logs every live pre-market wire headline read; ContextSix-ETF decides WHAT is healthy to own today; DD3X-PARKING decides WHERE today’s daily capital tranche goes; Specific-Lot Profit-Stretch decides WHEN each lot exits; and CapitalGrid Ledger tracks every rupee of friction, 20% STCG tax, AI cost recovery, reinvestment, dividend distribution, and partner units.',
      'No position uses a hard price stop-loss. Downside risk is controlled BEFORE buying through four structural layers: (1) 200-SMA uptrend alignment, (2) Macro Headwind & iNAV Vetoes, (3) 14-day RSI overbought peak brake, and (4) Cap_3x per-ETF exposure caps paired with Max 1 ETF per Theme Cluster.',
    ],
    table: {
      title: 'Platform Workspace Modules & Responsibilities (All 9 Tabs)',
      columns: ['Module', 'Primary Purpose', 'Key Output'],
      rows: [
        [
          'Daily Update',
          'Single-screen daily decision hub designed for your 09:00 IST check-in before NSE opens — hides internal audit complexity.',
          'Buy / Do Not Buy card (plus inline Log Executed Broker Fill for exact qty & avg. price), Sell & Intraday Dual-GTT Trigger plan, and strictly 2 AI comments per held ETF (14-day summary + today’s note).',
        ],
        [
          'News Audit',
          'Strict pre-market live news scanner (Stage 1 at 08:30 IST) reading Indian & global financial wires with clickable publisher sources.',
          'Structured audit of What We Read, What We Understood, How It Helps Our Model, Risk Stance, and configurable 08:30 / 09:00 IST schedule.',
        ],
        [
          'Command Desk',
          'Executive daily snapshot of Fund NAV, open exposure, liquid balance, exit-ready tranches, and daily action queue.',
          'One-click ranking trigger, exit sweep alert, and daily capital order card.',
        ],
        [
          'ContextSix-ETF',
          'Ranks all 75 NSE ETFs using 4-rule technical trend/flow metrics + live macro/micro news intelligence, plus full Compliance Audit.',
          'Ranked universe (#1 to #75), Macro/iNAV vetoes, Theme labels, and Exportable Audit JSON.',
        ],
        [
          'DD3X-PARKING',
          'Deterministic 4-step daily capital allocator, Cap_3x exposure monitor, and Specific-Lot Tranche Book with live Profit-Stretch guidance.',
          'Exact daily BUY or PARK recommendation, Parked Multi-Dip orders, and per-lot settlement actions.',
        ],
        [
          'Model Simulation',
          'Zero-lookahead historical backtester running on real NSE daily OHLCV prices across all 75 ETFs vs NIFTYBEES benchmarks (plus PDF report export).',
          'Equity curve, CAGR, Max Drawdown, Alpha, Stretched exit stats, shareable PDF report, and trade-by-trade CSV ledger.',
        ],
        [
          'CapitalGrid Ledger',
          'Immutable treasury accounting book enforcing STT/fees, 20% STCG tax reserve, AI cost recovery, and 60/30/10 profit splits.',
          'Double-checked exit waterfall, monthly AI cost deduction, compounding, and CSV export.',
        ],
        [
          'Partners & Config',
          'Mutual-fund-style Unitized NAV cap table for Founders and Co-Investors, plus core fund parameter configuration.',
          'Fair unit minting/redemption at live NAV/Unit, 20% operator carry split, and fund settings.',
        ],
        [
          'Documentation',
          'Always-current searchable operating manual and A–Z glossary synchronized live with your workspace configuration.',
          'Interactive chapter guide, live search, glossary filter, and one-click Download Full PDF Manual.',
        ],
      ],
    },
    bulletGroups: [
      {
        heading: 'Standard Daily Pre-Market Operating Loop (08:30 → 09:00 → 09:15 IST)',
        items: [
          'Stage 1 — 08:30 IST Pre-Market News Scan: Automatically reads live Indian & global financial wires before NSE opens and saves the full What We Read / What We Understood / Model Impact audit.',
          'Stage 2 — 09:00 IST Integrated ContextSix Re-Rank & ETF Briefing: Automatically feeds today’s verified 08:30 IST News Audit directly into ContextSix-ETF to re-rank all 75 NSE ETFs (combining live technicals + verified news tailwinds/macro vetoes), updates your DD3X-PARKING Buy/Park decision on Daily Update, and generates fresh per-ETF holding notes with 14-day raw memory.',
          'Stage 3 — Place Broker Sell Triggers Before 09:15 IST: Check Section 2 on Daily Update to place any Immediate Sell, Dual-GTT Stretch (+6% floor + upper spike limit), or Intraday Limit Sell triggers rounded to ₹0.05.',
          'Stage 4 — Execute Buy or Park Decision: Follow Section 1 on Daily Update to deploy today’s D_base tranche into a qualified dip-add or fresh unheld leader (respecting Theme Cap), or keep it parked in LIQUIDBEES/LIQUIDCASE.',
          'Stage 5 — Settle & Compound in Ledger: Settled exits automatically return principal to liquid cash, reserve 20% STCG tax, recover unrecovered AI costs, and split net profit 60% Reinvest / 30% Dividend / 10% AI Reserve.',
        ],
      },
    ],
  },
  {
    id: 'contextsix',
    number: '02',
    title: 'ContextSix-ETF Scoring Engine & 4-Rule Technical Framework',
    subtitle: 'Exact quantitative composite formula, holistic RSI rules, and veto gates',
    summary:
      'ContextSix-ETF scores every eligible NSE ETF on a 0 to 100 scale using three pillars: Trend & Money Flow (40%), Entry Timing (30%), and Relative Macro/Sector Context (30%). Every calculation uses strictly point-in-time data up to day t (zero look-ahead bias).',
    formulas: [
      {
        label: 'Composite ContextSix Score (0–100)',
        formula: 'Score = 100 × (0.40 × Trend_Flow + 0.30 × Timing + 0.30 × Relative_Context)',
        explanation:
          'Each sub-score is normalized between 0.00 and 1.00. Only non-vetoed ETFs clearing the Buy Floor (default >= 60) qualify for fresh entries; held ETFs clearing the Dip Floor (default >= 55) qualify for dip-adds.',
      },
      {
        label: 'Sub-Score 1: Trend & Money Flow (40% Weight)',
        formula:
          'Trend_Flow = 0.35·(Close > SMA_200) + 0.20·(Close > SMA_50) + [0.25 if MFI_14 >= 55 else 0.10 if MFI_14 >= 45] + [0.20 if ROC_63 > 0 else 0.05 if ROC_21 > 0]',
        explanation:
          'Rewards ETFs in confirmed long-term and medium-term uptrends backed by real volume-weighted institutional money inflow (MFI_14 >= 55) and positive 3-month momentum (ROC_63 > 0).',
      },
      {
        label: 'Sub-Score 2: Entry Timing & RSI Brake (30% Weight)',
        formula:
          'Timing = 0.20 if (RSI_14 > Max_RSI14 OR RSI_2 > 90 OR Ret_3d > +8%) | 0.85 if (Close > SMA_200 AND [RSI_2 <= 20 OR Close <= 0.985·SMA_20]) | 0.70 if (Close > SMA_200 AND MFI_14 >= 55) | 0.45 otherwise',
        explanation:
          'Blocks chasing overheated vertical spikes (RSI_14 > 70) and prioritizes buying short-term red-day pullbacks (RSI_2 <= 20) inside a healthy 200-SMA uptrend so your +6% target hits faster.',
      },
      {
        label: 'Sub-Score 3: Relative Context & Event Risk (30% Weight)',
        formula:
          'Relative_Context = clamp(0.20 + 0.80 × (0.55·PctRank_21d + 0.45·PctRank_63d) − (0.20 if ATR_20 > 2.5%), 0, 1)',
        explanation:
          'Ranks each ETF cross-sectionally against the entire eligible NSE universe over 21-day and 63-day horizons while penalizing extreme daily volatility (ATR_20 > 2.5%). In live runs, Gemini Search augments this with live RBI, Fed, FII/DII, and sector earnings news.',
      },
    ],
    bulletGroups: [
      {
        heading: 'The 4 Empirically Verified RSI & Uptrend Rules',
        items: [
          'Rule 1 — Always Buy in an Uptrend (Price > 200-SMA): Keeps the primary structural trend working in your favor so +6.0% swing exits complete rapidly without trapping capital for months.',
          'Rule 2 — Overbought Peak Brake (Block RSI_14 > 70): The single largest profit-protecting RSI filter tested. Stops the model from buying right at local exhaustion highs before a pullback.',
          'Rule 3 — Falling-Knife Protection via MACRO_HEADWIND_VETO (Instead of Blind RSI < 30 Cutoff): Rather than blindly blocking every RSI < 30 print (which misses fast snapback bounces in healthy uptrends), the engine triggers MACRO_HEADWIND_VETO whenever Close < SMA_50 alongside weak money flow (MFI_14 < 50) or a -5% 20-day slide, or Close < SMA_200 with a -3% 20-day drop.',
          'Rule 4 — Buy Short-Term Red Dips Inside Uptrends (RSI_2 <= 20): Simulations proved waiting for "increasing RSI" hurts +6% swing returns because you enter after the bounce already happened. Buying a 1–2 day red pullback (RSI_2 <= 20) inside a >200-SMA uptrend gives a cheaper entry and faster +6% completion.',
        ],
      },
      {
        heading: 'Structural Veto Gates (Hard Blocks)',
        items: [
          'MACRO_HEADWIND_VETO (The Gold / TATAGOLD Lesson): Blocks buying and averaging down when macro forces structurally oppose the asset—such as rising US Fed rates, surging real bond yields, or USD strength pressuring non-yielding Gold/Silver ETFs, or broad technical breakdown below SMA_50 with weak MFI.',
          'INAV_VETO & RBI Overseas Cap Guardrail: Compares market price against iNAV. Blocks international ETFs (e.g., MON100, MAFANG, MAHKTECH) when RBI overseas mutual-fund limits halt unit creation and inflate market premiums above true NAV.',
          'Liquidity Gate (Liq >= ₹1.5 Cr): Filters out thinly traded ETFs whose 20-day average daily INR turnover falls below the configured threshold, avoiding wide bid-ask slippage.',
        ],
      },
    ],
  },
  {
    id: 'controls',
    number: '03',
    title: 'Complete Guide to Every Control & Parameter',
    subtitle: 'What every input box, dropdown, and checkbox means across the website',
    summary:
      'All ContextSix controls are synchronized live between ContextSix-ETF, the Audit Panel, DD3X-PARKING, Command Desk, and Model Simulation, and are persisted per fund workspace.',
    table: {
      title: 'All Platform Parameters, Defaults & Practical Effects',
      columns: ['Control / Parameter', 'Default', 'Detailed Meaning & When to Adjust'],
      rows: [
        [
          'Buy Floor (minEntryScore)',
          '60 pts',
          'Minimum ContextSix score (0–100) an unheld, non-vetoed ETF must achieve to trigger a fresh P2_TOP5_NEW buy. Raising it (e.g. 65) increases selectivity and parks more cash; lowering it (e.g. 55) deploys faster.',
        ],
        [
          'Dip Floor (minDipScore)',
          '55 pts',
          'Minimum ContextSix score required for an already-held ETF to qualify for a P1_DIP_3PCT or Parked Multi-Dip add-on tranche. Keeps dip-buying limited to healthy leaders experiencing temporary pullbacks.',
        ],
        [
          'Liq (₹Cr) (minTurnoverCr)',
          '₹1.5 Cr',
          'Minimum 20-day average daily traded turnover (Close × Volume) on NSE. Blocks illiquid ETFs where market orders suffer 0.5%–1.5% bid-ask slippage. Set 0 only for diagnostics.',
        ],
        [
          'Max RSI-14 (maxRsi14)',
          '70',
          'Overbought peak-chase brake using 14-day Wilder RSI. Any ETF with RSI_14 > 70 receives a steep timing penalty (0.20) so fresh capital avoids buying exhausted tops. Set 0 to disable.',
        ],
        [
          'Profit-Stretch Mode',
          'Option A: Elite SMA-10 (Uncapped)',
          'Controls exit behavior once a lot hits +6.0%. Switch anytime between Fixed +6.0%, Option A (Elite SMA-10 Uncapped), Option B (+10% Cap), or +12% Cap.',
        ],
        [
          'Theme Cap (maxEtfsPerTheme)',
          'Max 1 / Theme',
          'Limits distinct newly-entered ETFs within the same theme cluster (e.g., Gold, PSU Bank, IT). Options: Max 1 (Default), Max 2, or Off. Never blocks dip-adds into an already-held ETF up to Cap_3x.',
        ],
        [
          'Uptrend > 200-SMA',
          'Enabled',
          'Enforces buying in primary structural uptrends (Close > 200-day Simple Moving Average). Core foundation for fast +6% mean-reversion and trend continuation.',
        ],
        [
          'Exclude Overseas (RBI Cap)',
          'Enabled',
          'Excludes international ETFs subject to RBI overseas investment caps to prevent buying artificial +5% to +15% market-price premiums over iNAV.',
        ],
        [
          'Intraday Limit Fills',
          'Enabled',
          'Simulates real GTC NSE limit sell orders filled at Target Price (rounded to ₹0.05) whenever daily High >= Target. When OFF, exits evaluate strictly on End-of-Day Close.',
        ],
        [
          'Smart Parking & Multi-Dip',
          'Enabled',
          'When no ETF clears the Buy Floor (or Top-5 are all held), parks daily D_base in LIQUIDBEES/LIQUIDCASE instead of chasing peaks (skips P3 Revisit). Deploys accumulated dry powder across multiple simultaneous qualified dips.',
        ],
        [
          'D_base (Base Tranche Size)',
          '₹4,000',
          'Standard capital deployed per daily tranche (e.g., ₹1,00,000 divided into 25 tranches = ₹4,000). Whole NSE units are computed as floor(D_base / Entry_Price).',
        ],
        [
          'Cap Multiplier (Cap_3x)',
          '3.0×',
          'Hard maximum open cost allowed in any single ETF symbol (3 × ₹4,000 = ₹12,000). Allows up to 3 staged tranches per symbol while capping single-ETF concentration.',
        ],
        [
          'Dip Trigger (%)',
          '5.0% (or 3.0%)',
          'Percentage drop from the MOST RECENT buy price (last_buy_px) of a held ETF required to trigger Priority 1 dip-add. Wider triggers (5%) space out tranches better during volatile weeks.',
        ],
        [
          'Target Profit (%)',
          '6.0%',
          'Base target return for every individual tranche lot (Target_Px = roundToNseTick(Entry_Px × 1.06, ₹0.05)). Also serves as the arming threshold for Elite Profit-Stretch.',
        ],
        [
          'Liquid Symbol',
          'LIQUIDBEES',
          'Designated cash-parking instrument (LIQUIDBEES or LIQUIDCASE) earning ~6.5% annualized liquid yield while waiting for high-conviction entries or multi-dip days.',
        ],
      ],
    },
  },
  {
    id: 'dd3x-parking',
    number: '04',
    title: 'DD3X-PARKING Allocation Engine & Theme Cluster Cap',
    subtitle: 'Exact 4-step daily capital decision tree and 20-cluster sector diversification',
    summary:
      'Each trading day, DD3X-PARKING evaluates your open tranches, live prices, parked cash reserve, and today’s ContextSix rankings in strict deterministic order so capital always flows to the highest-edge opportunity without over-concentrating.',
    bulletGroups: [
      {
        heading: 'Strict 4-Priority Allocation Waterfall',
        items: [
          'Priority 01 — Dip-Add from Last Buy (P1_DIP_3PCT): Scans all currently held ETFs that are NOT macro/iNAV vetoed, have ContextSix score >= Dip Floor (55), and have remaining Cap_3x room (open_cost + D_base <= Cap_3x). Measures decline strictly from last_buy_px (the most recent tranche fill price, NOT average cost). If one or more qualify (drop <= -Dip Trigger %), buys the deepest qualified dip first.',
          'Priority 01B — Parked-Reserve Multi-Dip Deployment (P1_PARKED_MULTI_DIP): When Smart Parking is ON and you have accumulated parked cash beyond today’s D_base, any additional simultaneous qualified dips on the same day are funded immediately from the parked reserve—maximizing deployment right when markets pull back.',
          'Priority 02 — Non-Repeating Top-5 Fresh Leader (P2_TOP5_NEW): If no held ETF qualifies for a dip-add, scans eligible non-vetoed ETFs clearing Buy Floor (>= 60). Picks the highest-ranked UNHELD ETF whose Theme Cluster is NOT already saturated under Theme Cap (default Max 1 distinct ETF per theme). Skipped duplicate-theme ETFs are logged transparently in the UI.',
          'Priority 03 — Top-5 Revisit (P3_TOP5_REVISIT): Only active when Smart Parking is toggled OFF. If all Top-5 are held and none dipped, adds to the highest-ranked held Top-5 ETF still below Cap_3x. When Smart Parking is ON, Priority 03 is intentionally skipped to avoid chasing peaks.',
          'Priority 04 — Smart Cash Parking (PARK_LIQUIDBEES / PARK_LIQUIDCASE): If zero ETFs clear the Buy Floor or all qualified themes/Top-5 are already held with no dip, parks today’s D_base in the liquid ETF to earn ~6.5% p.a. and build dry powder for future multi-dip days.',
        ],
      },
    ],
    formulas: [
      {
        label: 'Dip Trigger Condition (Strict Last-Buy Anchor)',
        formula: 'Dip_Pct = ((Live_Px − Last_Buy_Px) / Last_Buy_Px) × 100  <=  −Dip_Trigger_Pct',
        explanation:
          'Measuring from last_buy_px ensures Tranche 2 buys at least -5% below Tranche 1, and Tranche 3 buys at least -5% below Tranche 2, creating evenly spaced downside staging.',
      },
      {
        label: 'Whole-Unit Sizing & Cap_3x Constraint',
        formula: 'Units = floor(D_base / Entry_Px)   and   Open_Cost_Symbol + D_base <= Cap_Multiplier × D_base',
        explanation:
          'NSE ETFs trade in whole units. Cap_3x limits total open exposure in any single ETF to 3× D_base while Theme Cap limits distinct ETFs in the same sector cluster.',
      },
    ],
    table: {
      title: 'The 20 NSE Theme / Sector Clusters (Theme Cap Mapping)',
      columns: ['Theme Cluster', 'Representative NSE ETFs', 'Why Grouped Together'],
      rows: [
        ['Gold / Bullion', 'GOLDBEES, TATAGOLD, GOLDIETF, HDFCGOLD, SETFGOLD, AXISGOLD, QGOLDHALF', 'All track physical domestic gold; holding 4 gold ETFs duplicates the exact same macro bet.'],
        ['Silver / Bullion', 'SILVERBEES, SILVERIETF, TATSILV, HDFCSILVER, AXISILVER, SBISILVER', 'Tracks domestic silver; high volatility commodity cluster capped separately from gold.'],
        ['PSU Banks', 'PSUBNKBEES, PSUBANK, PSUBNKIETF', 'State-owned banking index; reacts identically to RBI liquidity and sovereign bond yields.'],
        ['Private Banks', 'PVTBANIETF, HDFCPVTBAN, AXISBPSETF', 'Private sector lender exposure distinct from PSU credit cycles.'],
        ['Banking & Fin Services', 'BANKBEES, BANKIETF, SETFNIFBK, BFSI, FINIETF', 'Broad Nifty Bank & Financial Services benchmarks.'],
        ['IT & Tech', 'ITBEES, ITIETF, TECH, HDFCIT, IT', 'Export-oriented Indian software & US CapEx sensitive tech ETFs.'],
        ['Healthcare & Pharma', 'PHARMABEES, HEALTHY, HEALTHIETF, HDFCPHARMA', 'Domestic/US generic pharma and hospital sector ETFs.'],
        ['Metals & Commodities', 'METALIETF, METAL, COMMOIETF', 'Cyclical steel, aluminium, and industrial metals driven by China/global demand.'],
        ['Auto & EV', 'AUTOBEES, AUTOIETF, EVINDIA', 'Domestic passenger vehicles, 2-wheelers, and electric mobility ecosystem.'],
        ['Defence', 'MODEFENCE, DEFENCE', 'Aerospace and defence order-book thematic ETFs.'],
        ['PSU & CPSE', 'CPSEETF, ICICIB22, PSUBANK-adjacent PSU baskets', 'Central Public Sector Enterprises & Bharat 22 disinvestment baskets.'],
        ['Infra & Realty', 'INFRABEES, MOREALTY', 'Capital expenditure, infrastructure, and real-estate cycle ETFs.'],
        ['Consumption & FMCG', 'CONSUMBEES, FMCGIETF, CONSUMIETF', 'Domestic consumer staples and discretionary demand ETFs.'],
        ['Energy & Oil', 'OILIETF, ENERGY, ENRGYIETF', 'Refining, power generation, and oil & gas indices.'],
        ['Broad Market Buckets', 'Large Core (NIFTYBEES), Next 50 (JUNIORBEES), Midcap (MID150BEES), Smallcap (HDFCSML250)', 'Separated into 4 distinct market-cap tiers so you can hold 1 Large, 1 Next-50, 1 Midcap, and 1 Smallcap concurrently.'],
        ['Factor & Global', 'Factor (MOM100, ALPHA, LOWVOLIETF, QUAL30IETF) · Global (MON100, MAFANG, MAHKTECH)', 'Smart-beta factor strategies and international ETFs tracked in their own clusters.'],
      ],
    },
  },
  {
    id: 'profit-stretch',
    number: '05',
    title: 'Specific-Lot Exits & Context-Aware Elite Profit-Stretch',
    subtitle: 'How the model books +6% on ordinary trades while riding elite leaders to +10%–+25%+',
    summary:
      'Every purchase creates an independent specific lot with its own entry price, units, and +6.0% target price—there is zero FIFO blending across tranches. Under the default Option A (Elite SMA-10 Uncapped), ordinary trades still book cleanly at +6.0%, while confirmed elite trend leaders arm Profit-Stretch to ride momentum with a ratcheting profit floor.',
    formulas: [
      {
        label: 'Base +6.0% NSE Tick-Aligned Target Price',
        formula: 'Target_Px = round(Entry_Px × (1 + Target_Pct / 100) / 0.05) × 0.05',
        explanation:
          'Every lot has an exact NSE ₹0.05-aligned target price. If Profit-Stretch is set to Fixed +6.0%, every lot exits immediately at Target_Px.',
      },
      {
        label: '6-Gate Elite Profit-Stretch Arming Check (Evaluated When Lot Reaches +6.0%)',
        formula:
          'Elite = (Close > SMA_10 > SMA_20 > SMA_50 > SMA_200) AND (MFI_14 >= 60) AND (RSI_14 <= 76) AND (ContextSix_Score >= 68) AND (!Macro_Veto) AND (!iNAV_Veto)',
        explanation:
          'ALL 6 gates must pass simultaneously when a lot crosses +6.0%. If ANY gate fails, the model does not gamble—it books the +6.0% profit immediately and recycles the cash.',
      },
      {
        label: 'Dynamic Ratcheting Profit Floor (Once Stretch Is Armed)',
        formula:
          'Floor_Pct = +6.0% if Peak_Close_Gain >= +7.5%, else +5.5%   |   Exit EOD if (Close_Gain <= Floor_Pct) OR (Close < SMA_10) OR (MFI_14 < 45) OR (RSI_14 >= 86) OR Veto',
        explanation:
          'Gives a tiny 0.5% breathing room (+5.5% floor) right after crossing +6.0% so normal noise does not shake you out. The moment peak close reaches +7.5%, the floor ratchets up to +6.0%—locking in at least your full original target while riding the SMA-10 trend!',
      },
    ],
    table: {
      title: 'Comparison of Configurable Profit-Stretch Exit Modes',
      columns: ['Exit Mode', 'Exit Mechanism', 'Best Suited For'],
      rows: [
        [
          'Option A: Elite SMA-10 (Uncapped) [Default]',
          'Arms on 6 Elite gates at +6%; rides EOD closes above SMA_10 with ratcheting +5.5% -> +6.0% floor and climax/context break exits. No upper cap.',
          'Highest verified post-tax & pre-tax compounding across bull and choppy markets; captures +15% to +26% sector breakouts.',
        ],
        [
          'Option B: Elite SMA-10 (+10% Cap)',
          'Same 6 Elite gates, SMA-10 trail, and ratcheting floor, plus an automatic take-profit ceiling at +10.0%.',
          'Traders who prefer faster capital recycling and guaranteed +10% ceiling fills.',
        ],
        [
          'Elite SMA-10 (+12% Cap)',
          'Same 6 Elite gates, SMA-10 trail, and ratcheting floor, with an automatic take-profit ceiling at +12.0%.',
          'Balanced ceiling between +10% recycling speed and uncapped trend capture.',
        ],
        [
          'Fixed +6.0% Target',
          'Every lot sells immediately upon touching +6.0% (no stretching).',
          'Pure baseline comparison or ultra-conservative fixed-target swing execution.',
        ],
      ],
    },
    workedExample: {
      title: 'Worked Example: How Profit-Stretch Protects +6% While Capturing +14.2%',
      steps: [
        'Day 1 (Entry): You buy 50 units of PSUBNKBEES at ₹80.00 (₹4,000 invested). Base +6.0% Target = ₹84.80.',
        'Day 12 (+6.5% Close = ₹85.20): All 6 Elite gates pass (Close > SMA10 > SMA20 > SMA50 > SMA200, MFI 68, RSI14 69, Score 74, no veto). Profit-Stretch ARMS instead of selling at ₹84.80. Initial floor = +5.5% (₹84.40).',
        'Day 15 (+8.2% Close = ₹86.56): Peak close exceeds +7.5%, so the dynamic floor automatically ratchets up to +6.0% (₹84.80). Even in a sudden reversal, your original +6.0% gain is now protected.',
        'Day 24 (+16.1% Peak = ₹92.88, then Day 27 Close = ₹91.36 < SMA_10 ₹91.60): EOD closes below SMA-10. Lot exits via STRETCH_SMA10 at ₹91.36 (+14.2% gross gain = +₹568 vs +₹240 under Fixed +6% — more than 2.3× the profit on a single STCG event).',
      ],
    },
  },
  {
    id: 'simulation',
    number: '06',
    title: 'Historical Model Simulation & Backtest Methodology',
    subtitle: 'Strict zero-lookahead validation on real NSE daily OHLCV history',
    summary:
      'The Model Simulation tab validates every rule change on real NSE daily historical prices (fetched live via Yahoo Finance .NS/.BO feeds) across all 75 ETFs—never synthetic or curve-fitted data.',
    bulletGroups: [
      {
        heading: 'Zero Look-Ahead & Data Integrity Guarantees',
        items: [
          '11-Month Indicator Warmup: Before startDate, the engine fetches ~11 months of prior daily bars so SMA_200, SMA_50, SMA_20, SMA_10, MFI_14, RSI_14, RSI_2, ATR_20, and 20-day ₹ turnover are 100% accurate from Day 1 of the simulation.',
          'Point-in-Time Ranking: On every simulated day t, all indicators, cross-sectional momentum percentiles, vetoes, and scores use ONLY bars with date <= t.',
          'IST Date Normalization: Market timestamps are converted to Indian Standard Time (UTC+5:30) so NSE sessions align accurately across every ETF.',
          'Independent Exit Evaluation: Held lots compute exit/stretch indicators directly from their OHLCV bars even if a lot’s 20d turnover temporarily dips below the new-entry liquidity filter.',
        ],
      },
      {
        heading: 'Simulation Modes & Realistic Cost Assumptions',
        items: [
          'Continuous ₹1L Recycling (RECYCLE_POOL): Real-world compounding mode. Capital freed by closed +6%/stretched exits returns to cash (after friction & optional STCG tax) and is continuously redeployed into new tranches.',
          'Exact N Entries Only (FIXED_ENTRIES): Stops entering once exactly N tranches (e.g., 25 × ₹4,000 = ₹1,00,000) have been deployed—ideal for measuring raw per-entry hit rate and holding time.',
          'Benchmarks: Compares strategy equity curve daily against both NIFTYBEES 25-Entry DCA (same phased ₹4,000 deployment schedule) and NIFTYBEES Day-1 Lump Sum.',
          'Costs & Cash Yield: Models 0.10% NSE delivery STT + 0.05% exchange/stamp friction (0.15% on turnover), optional 20% Indian Short-Term Capital Gains (STCG) tax on realized profits, and 6.5% p.a. annualized LIQUIDBEES yield accrued daily on uninvested cash.',
        ],
      },
    ],
    table: {
      title: 'Key Simulation Metrics & Trade Exit Tags Explained',
      columns: ['Metric / Tag', 'Formula / Trigger', 'How to Interpret It'],
      rows: [
        ['Total Return % & CAGR %', '(End_Val − Seed) / Seed; annualized via (End/Seed)^(1/Years) − 1', 'True portfolio growth including realized gains, open MTM, cash yield, friction, and tax.'],
        ['Alpha vs NIFTYBEES DCA', 'Strategy Return % − NIFTYBEES DCA Return %', 'Positive Alpha proves active ContextSix + DD3X rotation beat passive Nifty indexing on the same capital schedule.'],
        ['Max Portfolio Drawdown', 'Worst peak-to-trough % drop in daily total portfolio value', 'Measures worst mark-to-market pain experienced. Theme Cap Max 1 significantly reduces this.'],
        ['Capital Velocity Turns', 'Total Capital Turned Over / Initial Seed Capital', 'How many times your ₹1L pool recycled into completed +6%/stretched cycles during the window.'],
        ['Target +6% (TARGET_6PCT)', 'Lot hit +6.0% without passing all 6 Elite Stretch gates', 'Standard disciplined +6.0% profit booking and fast capital recycling.'],
        ['Stretch SMA-10 (STRETCH_SMA10)', 'Stretched lot closed EOD below its 10-day SMA', 'Clean trend-following exit after riding an elite breakout above +6%.'],
        ['Stretch Floor (STRETCH_FLOOR)', 'Stretched lot fell back to +5.5% (or locked +6.0% floor)', 'Profit-protection exit ensuring stretched trades never turn into losses.'],
        ['Stretch Cap (STRETCH_CAP)', 'Stretched lot touched optional +10% or +12% ceiling', 'Ceiling profit lock in Option B (+10%) or +12% Cap modes.'],
        ['Context Break (STRETCH_CONTEXT_BREAK)', 'MFI_14 < 45, RSI_14 >= 86 climax, or Macro/iNAV Veto triggered', 'Early context-aware exit when institutional flow dries up or blows off parabolically.'],
      ],
    },
  },
  {
    id: 'ledger-partners',
    number: '07',
    title: 'CapitalGrid Treasury Ledger, 60/30/10 Waterfall & Unitized NAV',
    subtitle: 'Institutional post-tax settlement math, AI cost recovery, and partner accounting',
    summary:
      'Every realized profit flows through a strict, auditable waterfall that separates principal recovery, statutory taxes, research costs, compounding capital, and partner dividends—while unitized NAV ensures fair multi-partner entry and exit at any point in time.',
    formulas: [
      {
        label: 'Post-Exit Settlement Waterfall (Exact Sequence)',
        formula:
          'Gross_PnL = Exit_Val − Buy_Cost  →  Friction = (Buy_Cost + Exit_Val) × 0.15%  →  PreTax = Gross_PnL − Friction  →  STCG = max(0, PreTax) × 20%  →  Net_PostTax = PreTax − STCG',
        explanation:
          '100% of original Buy_Cost returns immediately to Liquid Balance. Net_PostTax first pays down any Unrecovered AI Cost balance; remaining Distributable Net Profit splits 60% Reinvest Pool / 30% Dividend Pool / 10% AI Reserve Pool.',
      },
      {
        label: 'Unitized NAV Pricing (Mutual-Fund Partner Accounting)',
        formula:
          'Fund_NAV = Liquid_Cash + Open_ETF_MTM + Reinvest_Pool + Dividend_Pool + AI_Reserve − Accrued_Tax_Reserve   |   NAV_per_Unit = Fund_NAV / Total_Active_Units',
        explanation:
          'When a new partner contributes capital, units minted = Capital_Added / NAV_per_Unit (₹100.00 initial NAV at fund launch). Existing partners are never diluted by mid-cycle additions.',
      },
      {
        label: 'Dividend Distribution & Operator Carry (20% Carry Rule)',
        formula:
          'When Co-Investors are active: 20% of Dividend Pool → Split 50/50 among Founders (Operator Carry); Remaining 80% → Distributed pro-rata by Unit Ownership % across all active partners.',
        explanation:
          'If only Founders are active (zero Co-Investors), 100% of the Dividend Pool distributes pro-rata by units.',
      },
    ],
    workedExample: {
      title: 'Worked Example: ₹1,00,000 Exit at +6.0% (₹1,06,000) With ₹2,000 Unrecovered AI Cost',
      steps: [
        '1. Gross Profit = ₹1,06,000 − ₹1,00,000 = ₹6,000.00 (Original ₹1,00,000 principal returns straight to Liquid Pool).',
        '2. Friction (STT 0.10% + Other 0.05% = 0.15% on ₹2,06,000 round-trip turnover) = ₹309.00. Pre-Tax Profit = ₹5,691.00.',
        '3. Accrued STCG Tax Reserve (20% of ₹5,691.00) = ₹1,138.20. Net Post-Tax Profit = ₹4,552.80.',
        '4. AI Cost Recovery: ₹2,000.00 pays off Unrecovered AI Cost (now ₹0.00). Distributable Net Profit = ₹2,552.80.',
        '5. 60/30/10 Split on ₹2,552.80: ₹1,531.68 → Reinvest Pool (60%) · ₹765.84 → Dividend Pool (30%) · ₹255.28 → AI Reserve Pool (10%).',
      ],
    },
    bulletGroups: [
      {
        heading: 'Monthly AI Subscription Deduction Order',
        items: [
          '1st Source — AI Reserve Pool: Deducts monthly research subscription cost (default ₹2,000/mo) from accumulated 10% AI Reserve first.',
          '2nd Source — Reinvest Pool: If AI Reserve is insufficient, draws the shortfall from the Reinvest Pool.',
          '3rd Source — Unrecovered AI Cost Tracker: Any remaining unpaid balance is logged as Unrecovered AI Cost and automatically recovered from the very next profitable ETF exit before any dividend is distributed.',
        ],
      },
    ],
  },
  {
    id: 'premarket-news-triggers',
    number: '08',
    title: 'Daily Update, Strict Pre-Market News Audit (08:30 IST) & Intraday Sell Triggers',
    subtitle: 'How live pre-market news sharpens anti-greed sell triggers and single-screen execution',
    summary:
      'Daily Update turns the entire quantitative model into a single, distraction-free daily cockpit while News Audit keeps a verifiable paper trail of every live pre-market headline read before the 09:15 IST NSE open. Together they enforce the Anti-Greed Law: anything above +6.0% is already a win — stretch only when both trend AND verified news align.',
    paragraphs: [
      'Stage 1 (default 08:30 IST, configurable in News Audit) fetches live headlines across Indian and global financial wires — Economic Times Markets, Livemint Markets, Business Standard, Economic Times Commodities & Economy, plus targeted Google News India queries for your held ETF themes — and saves a structured audit in Firestore showing exact clickable publisher URLs, what was read, what was understood, and how each story adjusts today’s buy/hold/stretch posture.',
      'Direct ContextSix-ETF Integration: Whenever ContextSix-ETF ranks the 75-ETF universe (either manually or automatically during the 09:00 IST Morning Briefing), it consumes today’s verified 08:30 IST News Audit directly — carrying forward clickable wire sources, expanding both named tickers and impacted themes/sectors across all matching NSE ETFs, deterministically blocking any ETF flagged with MACRO_VETO_WARNING, and applying a disciplined +2.5 catalyst boost to uptrend-compliant BUY_TAILWIND / HOLD_STRETCH_BOOST leaders before DD3X-PARKING selects your Daily Update recommendation. Daily Update verifies the explicit 08:30 News Audit catalyst tag and timestamp before displaying "Synced w/ 08:30 News (X vetoed · Y boosted)" — otherwise it prompts an immediate re-rank.',
      'Whenever an open ETF approaches or crosses +6.0%, Daily Update computes an exact NSE ₹0.05 tick-aligned broker sell trigger combining ContextSix v1.4 technical Profit-Stretch gates with today’s verified Pre-Market News Audit. If verified breaking news turns hostile on a held winner (BOOK_6PCT_NOW), the News Override immediately flips a technical stretch into an immediate +6%+ profit lock so greed never turns a winner red.',
    ],
    table: {
      title: 'Intraday Sell Trigger Priorities & Anti-Greed Rules (Daily Update Section 2)',
      columns: ['Trigger Tier', 'Condition', 'Exact Broker Action Before 09:15 IST'],
      rows: [
        [
          'Immediate Sell (IMMEDIATE_SELL)',
          'Lot >= +6.0% AND (Fixed Mode, stretch cap reached, Elite gates failed, OR News Override = BOOK_6PCT_NOW).',
          'Place Limit Sell @ Open / Marketable Limit at max(Live_Px, Target_Px) to lock gains immediately and recycle capital.',
        ],
        [
          'Dual-GTT Stretch (DUAL_GTT_STRETCH)',
          'Lot >= +6.0%, ALL 6 Elite Stretch gates pass, AND verified pre-market news supports stretching (no BOOK_6PCT_NOW warning).',
          'Place OCO / Dual-GTT: Protective Floor at +6.0% (or +5.5% initial) + Upper Spike Limit (e.g. +10%/+12% or intraday spike capture) so you capture upside while protecting +6%.',
        ],
        [
          'Intraday Limit Trigger (SET_INTRADAY_TRIGGER)',
          'Lot is between +2.0% and +5.99% (within realistic single-session reach of Target_Px).',
          'Place Day Limit Sell / GTT at exact ₹0.05-rounded Target_Px before 09:15 IST so intraday spikes execute automatically without screen-watching.',
        ],
        [
          'Standing GTT (GTT_STANDING)',
          'Lot is below +2.0% or in dip-holding territory.',
          'Keep standing GTT sell order at Target_Px; no stop-loss is placed — monitor for qualified dip-adds via DD3X-PARKING.',
        ],
      ],
    },
    bulletGroups: [
      {
        heading: 'Three-Column News Audit Transparency (News Audit Tab)',
        items: [
          'What We Read: Exact live wire headline, publisher name, publication timestamp, and clickable source URL.',
          'What We Understood: Plain-English macro/sector takeaway translating raw financial headlines into NSE ETF impact.',
          'How It Helps Our Model: Explicit action tag — Stretch Boost (> +6%), Book @ +6% Caution, Buy Tailwind, Macro Veto Warning, or Neutral Watch — mapped directly to affected ETF symbols.',
          'Overall Risk Stance: Classifies the session as RISK_ON (supportive trend), SELECTIVE (sector rotation), or DEFENSIVE (protect gains / tighter stretch discipline).',
        ],
      },
    ],
  },
  {
    id: 'morning-briefing-memory',
    number: '09',
    title: '09:00 IST Morning Briefing, Per-ETF AI Commentary & 14-Day Rolling Memory',
    subtitle: 'How permanent per-ETF notes build longitudinal context with 4 hardened anti-drift safeguards',
    summary:
      'At Stage 2 (default 09:00 IST, 15 minutes before NSE open), CapitalGrid generates a concise daily AI note for every currently purchased ETF — explaining why we are still holding it, when and at what exact price we expect to sell, and how today’s 08:30 IST news impacts it. Every daily note is saved permanently in Firestore against that ETF, while Daily Update displays strictly 2 comments per ETF: (1) Last 14-Day Comment Summary and (2) Today’s Analysis.',
    paragraphs: [
      'Scheduling transparency: Because this application runs as an interactive web workspace without a standalone always-on cloud cron worker, automatic 08:30 IST news scans and 09:00 IST ETF briefings fire via the live IST market clock whenever the workspace is open (and automatically catch up on your first visit after 08:30 / 09:00 IST). Clicking Run 09:00 Morning Briefing on Daily Update anytime chains Stage 1 (if today’s news is missing) directly into Stage 2.',
      'To keep Daily Update crisp and distraction-free, only 2 comments are shown per held ETF — yet zero history is ever discarded. A collapsed-by-default "View all saved comments" toggle under each ETF lets you audit the full chronological history stored permanently in Firestore.',
    ],
    table: {
      title: 'The 4 Hardened Safeguards Engineered Into Per-ETF AI Commentary',
      columns: ['Safeguard', 'Failure Mode Prevented', 'How It Is Strictly Enforced'],
      rows: [
        [
          '1. Zero "Telephone-Game" Drift',
          'Summarizing yesterday’s summary each day causes subtle distortions to compound into hallucinated narratives within a week.',
          'Both client and server filter prior notes strictly to raw daily comments from 1–14 calendar days BEFORE today (deduplicated by YYYY-MM-DD, never reading prior summaries). Daily Update displays exact raw-note count and date span.',
        ],
        [
          '2. Zero Fake History on Day 1',
          'LLMs asked for a "14-day summary" on a brand-new purchase can fabricate past sessions that never occurred.',
          'When 0 valid raw prior notes exist in the last 14 days, the server deterministically bypasses AI generation for the 14-day summary and enforces a factual Day-1 baseline (entry price, live P&L, and today’s news stance).',
        ],
        [
          '3. Zero Same-Day Duplicate Pollution',
          'Re-running the 09:00 briefing twice in one morning (or from two tabs) could stack duplicate records and corrupt the 14-day window.',
          'Firestore security rules enforce canonical YYYY-MM-DD dates and deterministic composite keys ({fundId}_{symbol}_{YYYY-MM-DD}). Before writing, the client probes live Firestore existence so same-day refreshes update in place while preserving createdAt and all prior days.',
        ],
        [
          '4. Multi-Tranche Grouping & Bounded Parallel Latency',
          'Dip-added ETFs (2–3 open lots) creating duplicate cards, or sequential AI calls for 20+ held ETFs taking >60 seconds past market open.',
          'Open lots are grouped into 1 unified ETF card while passing an exact per-lot breakdown (entry price, P&L %, target, and >= +6% readiness) so ready dip-lots are explicitly called out. Multi-ETF briefings run in concurrent chunks of 8 (up to 3 parallel requests), finishing in ~20–25s.',
        ],
      ],
    },
    workedExample: {
      title: 'Worked Example: Multi-Lot ETF With 14-Day Raw Memory at 09:00 IST',
      steps: [
        '08:30 IST (Stage 1): Live news wire scan reads Q1 PSU Bank loan-growth beat and tags PSUBNKBEES with HOLD_STRETCH_BOOST under SELECTIVE risk stance.',
        '09:00 IST (Stage 2): PSUBNKBEES has 2 open lots — Lot 1 @ ₹84.50 (+1.1%, waiting) and dip-added Lot 2 @ ₹79.50 (+7.4%, ready >= +6%) — plus 2 raw prior daily comments (Jul 11 and Jul 14).',
        'Comment #1 (Last 14-Day Comment Summary · 2 raw notes · 2026-07-11 -> 2026-07-14): Synthesizes strictly those 2 raw notes showing steady progression from dip-add hold to intraday trigger watch.',
        'Comment #2 (Today’s Analysis · 09:00 IST): Explicitly explains stretching dip-added Lot 2 (+7.4%) with a Dual-GTT (+6% floor ₹84.27 / upper spike ₹87.45) while Lot 1 waits patiently toward ₹89.57, backed by today’s PSU Bank Q1 credit news.',
      ],
    },
  },
];

export const GLOSSARY_ENTRIES: GlossaryEntry[] = [
  // Daily Routine & News AI
  {
    term: 'Two-Stage Morning Routine (08:30 → 09:00 IST)',
    category: 'Daily Routine & News AI',
    definition:
      'Daily pre-market cadence before the 09:15 IST NSE open: Stage 1 (08:30 IST) scans and audits live financial wires; Stage 2 (09:00 IST) combines news + model + 14-day history to update Daily Update and per-ETF AI commentary.',
  },
  {
    term: 'Strict Pre-Market News Audit',
    category: 'Daily Routine & News AI',
    definition:
      'Verifiable log of live Indian & global financial wire headlines read before market open, broken into What We Read (with clickable source URLs), What We Understood, and How It Helps Our Model.',
  },
  {
    term: 'News Risk Stance (RISK_ON / SELECTIVE / DEFENSIVE)',
    category: 'Daily Routine & News AI',
    definition:
      'Session-level macro risk posture derived from live pre-market news wires guiding whether to stretch winners aggressively, rotate selectively, or book +6% gains defensively.',
  },
  {
    term: 'Anti-Greed Discipline & News Override',
    category: 'Daily Routine & News AI',
    definition:
      'Core trading rule stating that anything above +6.0% is already a win. If verified pre-market news flags BOOK_6PCT_NOW on a held winner, the override immediately recommends locking profit instead of stretching.',
  },
  {
    term: 'Dual-GTT Sell Trigger (OCO)',
    category: 'Daily Routine & News AI',
    definition:
      'Two-leg broker exit order for stretched winners (>= +6.0%): a protective lower floor trigger (locking >= +6.0% / +5.5%) paired with an upper spike limit target so you capture breakouts without ever letting a winner turn red.',
  },
  {
    term: 'Intraday Sell Trigger (SET_INTRADAY_TRIGGER)',
    category: 'Daily Routine & News AI',
    definition:
      'Pre-market ₹0.05 tick-aligned Limit Sell / GTT alert generated on Daily Update when an open lot is between +2.0% and +5.99% so intraday surges fill automatically.',
  },
  {
    term: '14-Day Rolling Comment Summary',
    category: 'Daily Routine & News AI',
    definition:
      'Comment #1 shown per held ETF on Daily Update — synthesized strictly from actual raw daily notes saved across the prior 1–14 calendar days (never recursively summarizing prior summaries).',
  },
  {
    term: 'Day-1 Baseline Lock',
    category: 'Daily Routine & News AI',
    definition:
      'Server-side anti-hallucination safeguard that bypasses AI summary generation whenever an ETF has 0 prior saved notes, guaranteeing an honest Day-1 baseline with zero fabricated past days.',
  },
  {
    term: 'Holding Verdict',
    category: 'Daily Routine & News AI',
    definition:
      'Daily status label assigned to each purchased ETF at 09:00 IST: SELL_NOW, STRETCH_WITH_FLOOR, READY_INTRADAY_TRIGGER, HOLD_DIP_OPPORTUNITY, or HOLD_WAIT.',
  },
  {
    term: 'Deterministic Daily Commentary Key',
    category: 'Daily Routine & News AI',
    definition:
      'Database-enforced Firestore document ID ({fundId}_{symbol}_{YYYY-MM-DD}) preventing same-day duplicate notes when refreshing the morning briefing while preserving every historical day permanently.',
  },

  // Selection & Scoring
  {
    term: 'ContextSix Score (0–100)',
    category: 'Selection & Scoring',
    definition:
      'Composite daily quality rating combining 40% Trend & Money Flow, 30% Entry Timing (RSI brake + red-day dip), and 30% Relative Context (momentum percentile + macro/micro news).',
  },
  {
    term: 'SMA_200 (200-Day Simple Moving Average)',
    category: 'Selection & Scoring',
    definition:
      'Average closing price over the last 200 NSE trading days (~10 months). Price > SMA_200 defines a structural primary uptrend.',
  },
  {
    term: 'SMA_50 / SMA_20 / SMA_10',
    category: 'Selection & Scoring',
    definition:
      '50-day (medium-term), 20-day (swing), and 10-day (fast momentum trail) simple moving averages. Full alignment Close > SMA_10 > SMA_20 > SMA_50 > SMA_200 is required to arm Elite Profit-Stretch.',
  },
  {
    term: 'RSI_14 (14-Day Wilder RSI)',
    category: 'Selection & Scoring',
    definition:
      'Standard 14-day Relative Strength Index (0–100) measuring medium-term momentum stretch. Used as an overbought peak brake (> 70 blocks fresh chases; >= 86 triggers stretched climax exit).',
  },
  {
    term: 'RSI_2 (2-Period Wilder RSI)',
    category: 'Selection & Scoring',
    definition:
      'Ultra-short-term 2-day RSI measuring immediate 1–2 day pullbacks. RSI_2 <= 20 inside a >200-SMA uptrend flags a high-probability red-day dip entry.',
  },
  {
    term: 'MFI_14 (14-Day Money Flow Index)',
    category: 'Selection & Scoring',
    definition:
      'Volume-weighted RSI combining price direction and NSE traded volume. MFI_14 >= 55 confirms institutional buying flow; MFI_14 >= 60 is required for Profit-Stretch; MFI_14 < 45 signals flow breakdown.',
  },
  {
    term: 'ROC_21 / ROC_63 (Rate of Change)',
    category: 'Selection & Scoring',
    definition:
      'Percentage price return over the past 21 trading days (~1 month) and 63 trading days (~3 months), used for cross-sectional relative strength ranking.',
  },
  {
    term: 'ATR_20 (20-Day Average True Range %)',
    category: 'Selection & Scoring',
    definition:
      'Average daily high-low trading range as a % of Close over 20 sessions. Values > 2.5% flag elevated event/volatility risk and subtract 0.20 from the Relative Context sub-score.',
  },
  {
    term: 'iNAV (Indicative Net Asset Value)',
    category: 'Selection & Scoring',
    definition:
      'Real-time fair value per unit of an ETF based on its underlying index stocks. Spread = ((Close − iNAV) / iNAV) × 100. High positive spread means you are overpaying above true asset value.',
  },
  {
    term: 'AI Verified vs Backfilled',
    category: 'Selection & Scoring',
    definition:
      'Audit integrity tag proving whether Gemini explicitly evaluated that ticker with live search grounding ("AI Verified") or if an omitted ticker had to be deterministically filled ("Backfilled").',
  },
  {
    term: 'Universe SHA-256 Hash',
    category: 'Selection & Scoring',
    definition:
      'Cryptographic fingerprint logged in every Audit Report proving the exact 75-ETF snapshot and rankings evaluated for that NSE trading session.',
  },

  // Controls & Guardrails
  {
    term: 'Buy Floor (minEntryScore)',
    category: 'Controls & Guardrails',
    definition:
      'Minimum ContextSix score (default 60) required to buy an unheld ETF. If zero eligible ETFs clear the Buy Floor, capital parks in LIQUIDBEES/LIQUIDCASE.',
  },
  {
    term: 'Dip Floor (minDipScore)',
    category: 'Controls & Guardrails',
    definition:
      'Minimum ContextSix score (default 55) required to add a dip-buying tranche into an already-held ETF. Prevents averaging down into structurally deteriorating assets.',
  },
  {
    term: 'MACRO_HEADWIND_VETO',
    category: 'Controls & Guardrails',
    definition:
      'Hard buy/dip-add block triggered when macro forces (rising Fed/RBI rates, surging real yields, USD strength against gold) or structural breakdowns (Close < SMA_50 with MFI < 50 or 20d drop < -5%) actively oppose the ETF.',
  },
  {
    term: 'INAV_VETO / RBI Overseas Cap',
    category: 'Controls & Guardrails',
    definition:
      'Hard block on international ETFs (MON100, MAFANG, MAHKTECH) when RBI overseas mutual-fund limits halt new unit creation, causing artificial market-price premiums above iNAV.',
  },
  {
    term: 'Liq (₹Cr) / 20d Avg Turnover',
    category: 'Controls & Guardrails',
    definition:
      'Minimum 20-day average daily traded value in INR Crores (default ₹1.5 Cr). Filters out thinly traded ETFs with wide bid-ask spreads.',
  },
  {
    term: 'Max RSI-14 Peak Brake',
    category: 'Controls & Guardrails',
    definition:
      'Configurable ceiling (default 70) that penalizes overheated ETFs so fresh capital avoids buying right before a short-term pullback.',
  },
  {
    term: 'Theme / Sector Cluster Cap',
    category: 'Controls & Guardrails',
    definition:
      'Limits how many distinct ETFs from the same underlying theme (e.g., Gold, PSU Bank, IT) can be held simultaneously (default Max 1/Theme). Dip-adds into the SAME held ETF remain unrestricted up to Cap_3x.',
  },
  {
    term: 'Smart Cash Parking',
    category: 'Controls & Guardrails',
    definition:
      'Mechanism that parks daily D_base in LIQUIDBEES or LIQUIDCASE when no ETF clears the Buy Floor (or all Top-5 are held without dips), building dry powder for future multi-dip days.',
  },

  // Allocation & Sizing
  {
    term: 'DD3X-PARKING',
    category: 'Allocation & Sizing',
    definition:
      'CapitalGrid’s deterministic daily allocation engine: Dip-Add (P1) → Diversified Top-5 New Leader (P2) → Optional Revisit (P3) → Smart Cash Parking (P4), with 3× exposure cap.',
  },
  {
    term: 'D_base (Base Daily Tranche)',
    category: 'Allocation & Sizing',
    definition:
      'Standard rupee amount allocated per entry slot (default ₹4,000, i.e., 1/25th of ₹1,00,000).',
  },
  {
    term: 'Cap_3x (Hard Per-ETF Cap)',
    category: 'Allocation & Sizing',
    definition:
      'Maximum cumulative open cost permitted in any single ETF symbol (Cap_Multiplier × D_base, default 3 × ₹4,000 = ₹12,000).',
  },
  {
    term: 'last_buy_px (Last Buy Price Anchor)',
    category: 'Allocation & Sizing',
    definition:
      'Fill price of the most recent open tranche in a held ETF. Dip triggers (-5% / -3%) are measured strictly from last_buy_px rather than average cost.',
  },
  {
    term: 'P1_DIP_3PCT',
    category: 'Allocation & Sizing',
    definition:
      'Priority 1 buy rule: deploys today’s D_base into the deepest qualified dip among already-held ETFs (non-vetoed, score >= Dip Floor, within Cap_3x).',
  },
  {
    term: 'P1_PARKED_MULTI_DIP',
    category: 'Allocation & Sizing',
    definition:
      'Secondary dip rule active when Smart Parking has built dry powder: deploys extra parked tranches simultaneously into additional qualified held ETFs dipping on the same day.',
  },
  {
    term: 'P2_TOP5_NEW',
    category: 'Allocation & Sizing',
    definition:
      'Priority 2 buy rule: deploys D_base into the highest-ranked unheld ETF clearing Buy Floor (>= 60) whose Theme Cluster is under the Theme Cap.',
  },
  {
    term: 'P3_TOP5_REVISIT',
    category: 'Allocation & Sizing',
    definition:
      'Priority 3 buy rule (only when Smart Parking is OFF): adds a tranche to an already-held Top-5 ETF when all Top-5 are held and none dipped.',
  },
  {
    term: 'PARK_LIQUIDBEES / PARK_LIQUIDCASE',
    category: 'Allocation & Sizing',
    definition:
      'Priority 4 fallback rule: keeps daily capital earning ~6.5% p.a. in liquid ETFs rather than forcing low-quality or duplicate-theme entries.',
  },

  // Exits & Profit-Stretch
  {
    term: 'Specific-Lot Accounting',
    category: 'Exits & Profit-Stretch',
    definition:
      'Each purchased tranche is tracked as an independent tax and target lot with its own Target Price—never blended via FIFO or weighted average.',
  },
  {
    term: 'NSE ₹0.05 Tick Rounding',
    category: 'Exits & Profit-Stretch',
    definition:
      'Every NSE limit target price is rounded to the nearest ₹0.05 tick (`roundToNseTick`) so orders match exchange tick rules.',
  },
  {
    term: 'Intraday Limit Fill',
    category: 'Exits & Profit-Stretch',
    definition:
      'Realistic modeling of Good-Till-Cancelled (GTC) sell limit orders that execute whenever intraday High >= Target_Px (used on non-elite +6% exits and optional +10%/+12% stretch caps).',
  },
  {
    term: 'Elite Profit-Stretch (Option A)',
    category: 'Exits & Profit-Stretch',
    definition:
      'Default context-aware exit upgrade: if all 6 Elite trend/flow/context gates pass at +6.0%, the lot holds past +6.0% to ride EOD closes above SMA_10 with no artificial upside cap.',
  },
  {
    term: 'Ratcheting Profit Floor (+5.5% → +6.0%)',
    category: 'Exits & Profit-Stretch',
    definition:
      'Dynamic downside floor for stretched lots: starts at +5.5% right after arming at +6.0%, then ratchets up to a hard +6.0% floor as soon as peak close gain hits +7.5%.',
  },
  {
    term: 'STRETCH_SMA10 / STRETCH_FLOOR / STRETCH_CAP / STRETCH_CONTEXT_BREAK',
    category: 'Exits & Profit-Stretch',
    definition:
      'Exact audit exit codes distinguishing whether a stretched winner exited on a close below SMA_10, the ratcheting profit floor, an optional +10%/+12% ceiling, or an MFI < 45 / RSI >= 86 / veto break.',
  },

  // Simulation & Metrics
  {
    term: 'RECYCLE_POOL vs FIXED_ENTRIES',
    category: 'Simulation & Metrics',
    definition:
      'Two backtest modes: Continuous Recycling compounds closed-exit proceeds into new trades; Fixed Entries stops after deploying exactly N initial tranches.',
  },
  {
    term: 'CAGR (Compound Annual Growth Rate)',
    category: 'Simulation & Metrics',
    definition:
      'Annualized rate of return over the exact calendar span simulated, enabling apples-to-apples comparison across windows of different lengths.',
  },
  {
    term: 'Max Portfolio Drawdown (Max DD)',
    category: 'Simulation & Metrics',
    definition:
      'Largest peak-to-trough percentage decline in total portfolio value (Cash + Open ETF Market Value) during the simulation.',
  },
  {
    term: 'Alpha vs NIFTYBEES',
    category: 'Simulation & Metrics',
    definition:
      'Excess percentage return earned by CapitalGrid-ETF above investing the exact same capital into NIFTYBEES (either 25-entry DCA or Day-1 Lump Sum).',
  },
  {
    term: 'Capital Velocity Turns',
    category: 'Simulation & Metrics',
    definition:
      'Total cumulative rupees deployed divided by initial seed capital (e.g., ₹3.6L turned over on ₹1.0L seed = 3.6× turns).',
  },
  {
    term: 'Open MTM (Mark-to-Market)',
    category: 'Simulation & Metrics',
    definition:
      'Unrealized profit or loss on currently open ETF lots valued at the latest NSE closing price.',
  },

  // Ledger & Partners
  {
    term: 'STT & Friction (0.15% Default)',
    category: 'Ledger & Partners',
    definition:
      'Indian equity delivery Securities Transaction Tax (0.10%) plus brokerage/exchange/SEBI/stamp duty (0.05%) deducted on round-trip trade value.',
  },
  {
    term: 'STCG Tax Reserve (20%)',
    category: 'Ledger & Partners',
    definition:
      'Short-Term Capital Gains tax (20% under Indian tax law for < 12 month equity ETF holds) set aside automatically from positive pre-tax realized gains into Accrued Tax Reserve.',
  },
  {
    term: 'Unrecovered AI Cost',
    category: 'Ledger & Partners',
    definition:
      'Running deficit tracker when monthly AI research subscription costs exceed the AI Reserve and Reinvest pools. Automatically repaid first from future realized profits.',
  },
  {
    term: '60 / 30 / 10 Profit Split',
    category: 'Ledger & Partners',
    definition:
      'Allocation of Distributable Net Post-Tax Profit after AI cost recovery: 60% Reinvest Pool (compounds D_base), 30% Dividend Pool (partner payouts), 10% AI Reserve Pool.',
  },
  {
    term: 'Unitized NAV & NAV / Unit',
    category: 'Ledger & Partners',
    definition:
      'Mutual-fund-style ownership accounting where total Fund NAV is divided by total active partner units. Subscriptions mint new units at live NAV/Unit without diluting earlier partners.',
  },
  {
    term: 'Operator Carry (20%)',
    category: 'Ledger & Partners',
    definition:
      'Performance share reserved from the Dividend Pool for Founders (split 50/50 among Founders) when Co-Investors participate; remaining 80% distributes pro-rata by units.',
  },
];
