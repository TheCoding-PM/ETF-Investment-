# ContextSix-ETF Model Specification (v1.1)

> **Target Market:** Indian Exchange-Traded Funds (NSE / BSE), denominated in `INR` (`Asia/Kolkata` timezone).
>
> **Primary Objective:** Execute repeated **+6.0% profit target exits** (`Average Entry Price × 1.06`) across flexible holding windows (**a few days to two months or longer**) **without using a hard stop-loss**, using staged tranches, liquid cash parking (`LIQUIDBEES` / `LIQUIDCASE`), indicator context, and holistic current-affairs/macro risk gates.
>
> **Agent Consistency Standard:** Every gate, context condition, scoring formula, and tie-breaker below is specified so an AI coding or analysis agent produces deterministic, reproducible outputs given identical market and news inputs.

## 1. Core Design Principles & Trade-Offs

1. **Holistic Macro & Current-Affairs Override (`MACRO_HEADWIND_VETO` — New in v1.1):** Macro policy, interest-rate direction, currency/yield regimes, and major regulatory/sector shocks act as a top-level capital-preservation gate. If current affairs show an active, multi-week macro or interest-rate headwind opposing the asset class (such as rising US interest rate expectations and firm yields pressuring a gold ETF like `TATAGOLD`), new tranche entries are blocked (`NO_BUY / HOLD_LIQUID`) rather than averaging down into a headwind.

2. **Probabilistic Context Over Rigid Single-Indicator Vetoes:** Technical indicators (`SMA_20`, `SMA_50`, `SMA_200`, `ROC_21`, `ROC_63`, `ROC_12_1`, `MFI_14`, `RSI_2`, `RSI_14`, `BB_20_2`, `BBW`, `AVWAP`, `ATR_20`) are evaluated together as context rather than relying on a single permanent `if/else` block (such as refusing every entry whenever `RSI_2 >= 15` during a high-flow sector rally, or chasing overbought spikes without news/trend support).

3. **ETF Structure & iNAV Awareness:** For overseas, thematic, or commodity ETFs on NSE (such as `MON100`, `MAFANG`, `MAHKTECH`, or gold/silver ETFs), market price can diverge significantly from Indicative Net Asset Value (`iNAV`) due to overseas investment limits, secondary-market demand, or currency shifts. Stretched premiums reduce or block initial tranche deployment.

4. **3-Tranche Capital Deployment & Liquid Reserve:** Total strategy capital (baseline example: `₹1,00,000`) is divided into **3 tranches** (`33.33%` each, e.g., `₹33,333.33` per tranche). Unallocated capital is held in a liquid ETF (`LIQUIDCASE` or `LIQUIDBEES`). Because there is **no stop-loss**, tranche staging prevents deploying 100% of capital at a single price point.

5. **Automated +6.0% Profit Target Exit:** Upon any entry fill, place a limit sell order at `Target_Price = round_to_tick(Average_Entry_Price * 1.06, 0.05)` (NSE tick size `₹0.05`). Once filled, lock in the `+6.0%` gain and return proceeds to the liquid reserve or next qualified setup.

6. **No Stop-Loss — Explicit Risk & Opportunity-Cost Disclosure:** Omitting a hard stop-loss eliminates premature stop-outs during normal pullbacks, but exposes open tranches to multi-week or multi-month drawdowns and capital lockup if an asset experiences a prolonged downturn or premium compression. Agents must always surface unrealized drawdown, required recovery `%` to reach `1.06 × Average_Entry_Price`, and Indian statutory friction (`STT`, brokerage, exchange/DP charges, and `20%` short-term capital gains tax provision on short-term equity ETF gains).

## 2. Explicit Context Conditions & Evaluation Rules

Every context condition below uses **strict point-in-time data** (`timestamp <= evaluation_cutoff` in `Asia/Kolkata`). An AI agent must evaluate and log each condition in order before emitting a decision.

### Condition C1: Data & Point-in-Time Integrity

* **Required Inputs:** Split/dividend-adjusted daily OHLCV (`adj_open`, `adj_high`, `adj_low`, `adj_close`, `volume`), 20-day average turnover in INR (`turnover_20d_inr`), latest `iNAV` (when published; otherwise `NULL`), technical indicators, and timestamped news/macro events (`published_at <= cutoff`).

* **Rule:** If fewer than `200` trading days of adjusted price history exist for `SMA_200`, mark `trend_regime = "INSUFFICIENT_HISTORY"` and downgrade confidence. Never use future prices or future news (`published_at > cutoff`).

### Condition C2: Macro & Interest-Rate Headwind Veto (`MACRO_HEADWIND_VETO`)

* **Asset-Specific Macro Drivers:**

  * **Gold / Precious Metals ETFs (e.g., `TATAGOLD`, `GOLDBEES`):** US Federal Reserve rate path/expectations, US Treasury yields, USD index (`DXY` / `USD_INR`), central bank buying/selling, and domestic gold demand/import duty news.

  * **Overseas Equity ETFs (e.g., `MON100`, `MAFANG`, `MAHKTECH`):** US Fed rates/yields, US mega-cap tech earnings/regulation, China/Hong Kong policy & stimulus (for Hang Seng Tech), `USD_INR` movement, and overseas investment limit / secondary-market premium conditions.

  * **Indian Broad / Factor / Sector ETFs (e.g., `NIFTYBEES`, `PSUBNKBEES`, `BANKBEES`, `ITBEES`, `MID150BEES`, `ALPHAETF`):** RBI repo rate & liquidity stance, domestic inflation/growth prints, fiscal/budget or sector regulation news, FII/DII flow trends, and sector credit/earnings/US-rate sensitivities (especially IT for US rates/spending, and PSU/Private banks for credit/NPA/NIM).

* **Veto Trigger (`macro_veto = TRUE`):** Set `macro_veto = TRUE` when **both** of the following hold from current affairs (`<= cutoff`):

  1. A clear, multi-week adverse macro, interest-rate, policy, or sector/structural headwind is active against the ETF's asset class (for example, rising US interest rate expectations and firm yields pressuring gold prices).

  2. Price action confirms downward pressure (`adj_close < SMA_50` or rolling 20-day return `< -5.0%` with `MFI_14 < 50`).

* **Effect of `macro_veto = TRUE`:** **Block all new tranche purchases** (`action = "NO_BUY_MACRO_HEADWIND"` if flat, or `"HOLD_NO_ADD_MACRO_HEADWIND"` if holding an existing tranche). Keep idle cash in `LIQUIDCASE` / `LIQUIDBEES`.

### Condition C3: Liquidity & iNAV Premium Condition

* **Liquidity Check:** Require `turnover_20d_inr >= min_turnover_inr` (default `₹1,50,00,000` / `₹1.5 Cr` for liquid ETFs; `₹5,00,00,000` for flagship index ETFs). If below threshold, set `liquidity_ok = FALSE` and block new entries (`NO_BUY_LOW_LIQUIDITY`).

* **iNAV Premium Check (when `inav` is available):** Compute `inav_premium_pct = ((adj_close - inav) / inav) * 100`.

  * **Normal (`<= 1.0%`):** `inav_status = "NORMAL"` (no penalty).

  * **Elevated (`> 1.0%` and `<= 5.0%`):** `inav_status = "ELEVATED_PREMIUM"` (cap initial deployment to at most `1` tranche; penalize conviction score by `-0.10`).

  * **Extreme (`> 5.0%`, common during overseas limit constraints on ETFs like `MAFANG` or `MAHKTECH`):** `inav_status = "EXTREME_PREMIUM_BLOCK"` -> block new entries (`NO_BUY_INAV_PREMIUM`) to avoid buying into severe premium-compression risk.

### Condition C4: Trend, Momentum & Money-Flow Context

Compute four non-mutually-exclusive state flags:

* `above_sma_200`: `adj_close > SMA_200`

* `above_sma_50`: `adj_close > SMA_50`

* `strong_flow`: `MFI_14 >= 55` and `ROC_63 > 0`

* `short_term_dip`: `RSI_2 <= 20` OR (`adj_close <= SMA_20 * 0.985` while `above_sma_200` is `TRUE`)

**Context Interpretation Rules (Avoiding Rigid Single-Rule Traps):**

1. **Confirmed Uptrend + Healthy Flow (`above_sma_200 = TRUE` and `strong_flow = TRUE`):** Valid regime for either a **pullback entry** (`short_term_dip = TRUE`) or a **measured trend/breakout entry** (even if `RSI_2 > 20`, provided price is not a vertical spike `> 8%` in 3 days with `inav_status = "EXTREME_PREMIUM_BLOCK"`).

2. **Pullback Inside Broader Uptrend (`above_sma_200 = TRUE` and `short_term_dip = TRUE`):** High-priority accumulation window if `macro_veto = FALSE` and `inav_status != "EXTREME_PREMIUM_BLOCK"`.

3. **Below `SMA_200` (`above_sma_200 = FALSE`):** Default to **caution / stand-aside** unless a well-documented oversold washout occurs *with* `macro_veto = FALSE`, `inav_status = "NORMAL"`, and supportive/stabilizing current affairs—and even then limit to `1` tranche (`33.33%` of capital), never deploying all 3 tranches at once into an unconfirmed downtrend.

### Condition C5: Event-Risk & Catalyst Context

* **Upcoming Binary Event Window:** If a high-impact scheduled event (e.g., RBI MPC policy announcement, US FOMC rate decision, major CPI/inflation print, or Union Budget) is within `0` to `2` trading days and `ATR_20 / adj_close` is elevated (`> 2.5%` for equity ETFs or `> 2.0%` for gold/index ETFs), cap initial deployment at **`1` tranche** (`33.33%`) to preserve dry powder.

* **Positive Catalyst Alignment:** Constructive sector/macro news (`news_score >= +0.25`) with `macro_veto = FALSE` adds conviction (`+0.08` to composite score).

* **Negative Catalyst / Volatility Shock:** Adverse sector/regulatory/macro news (`news_score <= -0.25`) or `event_risk_flag = TRUE` subtracts conviction (`-0.12` to `-0.25`) and can trigger `macro_veto = TRUE` if part of a broader rate/macro headwind.

### Condition C6: Tranche Scale-In & +6.0% Target State

Assume capital `C` (default `₹1,00,000`) is split into `3` tranches of `T_size = C / 3` (`₹33,333.33` each):

* **No Open Position (`open_tranches == 0`):** Eligible for `BUY_TRANCHE_1` only if `C1`, `C2` (`macro_veto = FALSE`), `C3` (`liquidity_ok = TRUE` and `inav_status != "EXTREME_PREMIUM_BLOCK"`), and `composite_score >= 0.60` all pass.

* **Open Position (`1 <= open_tranches < 3`):**

  * Automatically monitor `Target_Price = round_to_tick(Avg_Entry_Price * 1.06, 0.05)`. When `high_price >= Target_Price`, mark the position as **`EXIT_TARGET_6PCT`** (full `+6.0%` profit exit on that tranche/lot) and return capital + profit to liquid reserve.

  * Allow an additional scale-in tranche (`BUY_TRANCHE_2` or `BUY_TRANCHE_3`) **only if**:

    1. `macro_veto == FALSE` (no active macro/rate headwind),

    2. `inav_status != "EXTREME_PREMIUM_BLOCK"`,

    3. Current `adj_close` is at least `5.0%` below the last entry price (`adj_close <= 0.95 * Last_Entry_Price`), and

    4. `composite_score >= 0.55`.

  * Otherwise, hold existing tranches and wait (`HOLD_FOR_6PCT`).

* **All 3 Tranches Deployed (`open_tranches == 3`):** Do not add more capital to this ETF; hold for `Target_Price = round_to_tick(Avg_Entry_Price * 1.06, 0.05)` (`HOLD_MAX_TRANCHES_FOR_6PCT`).

## 3. Deterministic Scoring & Decision Formula

For any ETF on evaluation date `T` (cutoff `15:30 IST` or latest point-in-time timestamp):

1. **Normalize Sub-Scores (`0.00` to `1.00`):**

   * `trend_flow_score` (`0.00–1.00`):

     * `+0.35` if `above_sma_200`

     * `+0.20` if `above_sma_50`

     * `+0.25` if `MFI_14 >= 55` (else `+0.10` if `MFI_14 >= 45`)

     * `+0.20` if `ROC_63 > 0` (else `+0.05` if `ROC_21 > 0`)

   * `timing_score` (`0.00–1.00`):

     * `0.85` if `short_term_dip` is `TRUE` inside `above_sma_200 = TRUE`

     * `0.70` if `above_sma_200 = TRUE` and `strong_flow = TRUE` and 3-day gain `<= 8.0%`

     * `0.45` if neutral / sideways

     * `0.20` if chasing an extended spike (`3-day gain > 8.0%` or `RSI_2 > 90` without catalyst)

   * `news_context_score` (`0.00–1.00`): Map `news_net_score` (`-1.0` to `+1.0`) via `clip(0.5 + 0.5 * news_net_score, 0.0, 1.0)`, then apply `-0.20` if `event_risk_flag` is `TRUE`.

2. **Composite Score:**
   

   $$
   \text{composite\_score} = 0.40 \times \text{trend\_flow\_score} + 0.30 \times \text{timing\_score} + 0.30 \times \text{news\_context\_score}
   $$

3. **Final Action Precedence (Deterministic):**

   1. If `not liquidity_ok` -> `NO_BUY_LOW_LIQUIDITY` (or `HOLD_FOR_6PCT` if already holding).

   2. If `macro_veto` is `TRUE` -> `NO_BUY_MACRO_HEADWIND` (if `open_tranches == 0`) or `HOLD_NO_ADD_MACRO_HEADWIND` (if `open_tranches > 0`).

   3. If `inav_status == "EXTREME_PREMIUM_BLOCK"` -> `NO_BUY_INAV_PREMIUM` (if `open_tranches == 0`) or `HOLD_FOR_6PCT` (if `open_tranches > 0`).

   4. If `open_tranches > 0` and `high_price >= Target_Price` -> `EXIT_TARGET_6PCT`.

   5. If `open_tranches == 0` and `composite_score >= 0.60` -> `BUY_TRANCHE_1` (`1` tranche = `33.33%` of capital).

   6. If `0 < open_tranches < 3` and `adj_close <= 0.95 * Last_Entry_Price` and `composite_score >= 0.55` -> `BUY_NEXT_TRANCHE` (`1` tranche = `33.33%` of capital).

   7. Otherwise -> `HOLD_FOR_6PCT` (if `open_tranches > 0`) or `WAIT_SETUP` (if `open_tranches == 0`).

## 4. Required Agent Output Schema (For Consistent Execution & Auditing)

Whenever an AI agent evaluates an ETF under **ContextSix-ETF v1.1**, it must return both a human-readable summary and this structured JSON block:

```
{
  "framework": "ContextSix-ETF",
  "version": "1.1",
  "evaluation_cutoff_ist": "YYYY-MM-DDTHH:MM:SS+05:30",
  "symbol": "NSE_SYMBOL",
  "capital_inr": 100000.0,
  "tranche_size_inr": 33333.33,
  "open_tranches": 0,
  "avg_entry_price_inr": null,
  "target_exit_price_inr": null,
  "stop_loss_used": false,
  "context_flags": {
    "macro_veto": false,
    "liquidity_ok": true,
    "inav_status": "NORMAL",
    "above_sma_200": true,
    "above_sma_50": true,
    "strong_flow": true,
    "short_term_dip": false,
    "event_risk_flag": false
  },
  "scores": {
    "trend_flow_score": 0.0,
    "timing_score": 0.0,
    "news_context_score": 0.0,
    "composite_score": 0.0
  },
  "action": "WAIT_SETUP",
  "suggested_tranches_to_add": 0,
  "suggested_inr_to_deploy": 0.0,
  "liquid_reserve_asset": "LIQUIDCASE",
  "key_context_drivers": [],
  "risk_and_tax_notes": [
    "No stop-loss: holding period may span days to months with potential drawdown and capital lockup.",
    "Subject to Indian brokerage, STT, exchange/DP charges, and capital gains tax (e.g., 20% STCG on short-term equity ETF gains)."
  ]
}

```

## 5. Changelog: v1.0 to v1.1 (`TATAGOLD` Macro & Rate Gate)

* **v1.0 Baseline:** Focused on 3-tranche deployment (`₹33,333.33` each on `₹1,00,000`), `LIQUIDBEES` / `LIQUIDCASE` parking, `+6.0%` limit exit (`Entry × 1.06`), no stop-loss, and general indicator/news context.

* **v1.1 Gold Macro Gate Update:** Added explicit `MACRO_HEADWIND_VETO` (`Condition C2`), explicit iNAV premium tiers (`Condition C3`), explicit tranche scale-in rules (`Condition C6`), deterministic sub-score math (`Section 3`), and a standardized JSON output contract (`Section 4`) so buying dips into active macro/interest-rate headwinds (such as rising US interest rate expectations weighing on gold ETFs) is blocked rather than repeated mechanically.