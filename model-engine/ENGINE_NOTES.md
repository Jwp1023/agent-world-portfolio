# BAM Catalyst Case: Model Template (build engine)

Python build engine that generates the full operating model (Summary, Revenue Build, P&L, Balance Sheet,
Cash Flow Statement, Valuation, Supporting Schedules + BAM's half-built tab) from a per-company config file.
The MNST dry run (`MNST_Model_Stage3.xlsx`) is the reference output.

## Files
| File | What it is |
|---|---|
| `engine.py` | Core: periods, Revenue Build, P&L, Summary toggle, main() |
| `stage2.py` | Supporting Schedules (adjustments, WC, PP&E, debt/interest, shares, equity), Balance Sheet, Cash Flow |
| `stage3.py` | Valuation (market data, WACC, DCF Gordon growth + exit multiple, sensitivities, P/E, comps, scenario PTs, football field) and full Summary |
| `run_all.py` | Build -> run Bull/Base/Bear -> rebuild with hardcoded scenario price targets -> recalc |
| `config_mnst.py` | MNST config = the worked example to copy for a new ticker |
| `mnst_cf_data.py` | MNST cash flow / GAAP data pulled from filings (example of filing-sourced historicals) |
| `MNST_Model_Stage3.xlsx` | Finished MNST dry-run model |

Run: `python3 -I run_all.py <config.py> <BAM_model.xlsx> <output.xlsx>` (needs openpyxl + LibreOffice recalc via the xlsx skill).

## How to start in a NEW chat (Tuesday / practice)
1. Connect this folder in the Claude desktop app (+ menu -> Add folder), plus a folder with the filings.
2. Paste the prompt below, then attach BAM's model + case instructions.

> I'm doing my BAM Catalyst 4-hour case. In my connected folder "BAM Case Model Template" is a Python build
> engine we made (read README_START_HERE.md first, then config_mnst.py as the worked example). Copy the
> engine into your workspace, write a new config for ticker [TICKER] mapped to the attached BAM half-built
> model and the filings in my filings folder, and generate the model. Follow every rule in the README.
> Forecast inputs blank (BLANK_FORECAST_INPUTS = True, S2_FORECAST = "blank"). Ask me questions first.

## New-ticker checklist (what changes in the config)
- Header: COMPANY, TICKER, BACKUP_SHEET name, BACKUP_HEADER_ROW, BAM_PATH, FIRST_YEAR, LAST_ACTUAL, QUARTERLY_THROUGH, ANNUAL_THROUGH
- BACKUP_ROWS: P&L line -> row in BAM's tab (main remapping job)
- SEGMENTS: from BAM's revenue lines; mode "pxvol" if the company discloses volume/price by segment, else "growth"
- XCHECK (volume x price block) only if disclosed; GM_SPLIT only if segment gross profit is disclosed
- BS_ROW / BS_LINES: BAM balance sheet rows; WC_DRIVERS; CF_SECTIONS with filing data (CF_Q), CF_BEG
- S2 data: reported GP / OI / NI by quarter (filings) for the non-GAAP adjustments bridge
- SHARES_REPO / SHARES_ISS (equity statements), CAPEX_GUIDE / BUYBACK_AUTH only if the filings state them
- VAL: market fallbacks, split factor (1 unless a split happened after the last share count), Rf, ERP, beta, g, comps list, ntm_fy, years
- Set BLANK_FORECAST_INPUTS = True and S2_FORECAST = "blank" (user fills all forecasts)

## Rules (from Jack - follow exactly)
**#1 PRIORITY: the revenue build must match the specific company, not the template.** Start from how the company
actually reports and talks about its business (BAM's tab, filings, KPIs), then build drivers around that. The modes
in engine.py / sidebuild.py are tools - extend, change, or write a new build if the company needs it.

**Data integrity**
- NEVER fabricate any number. Historicals: link to BAM's tab when it has the line (assume BAM's tab is correct);
  otherwise pull from company filings (10-K/10-Q/8-K releases). If not disclosed, leave blank - do not proxy.
- External sources OK for valuation inputs (Rf, ERP, beta) if verifiable; company filings preferred.
- Filing-specific facts used as hardcodes (guidance, authorizations) get a short cell note.

**Structure**
- 7 tabs + BAM's tab: Summary, Revenue Build, P&L, Balance Sheet, Cash Flow Statement, Valuation, Supporting Schedules.
- Revenue build with Bull/Base/Bear rows per driver, selected via OFFSET/MATCH off one Summary toggle (DAN style).
  Volume x price/mix when disclosed; otherwise growth only. Thesis overlays (e.g. new product + cannibalization) only if the thesis needs it.
- Bull/Base/Bear only on revenue and P&L margins/opex (ratios under the P&L). BS/CF/schedule drivers = single inputs.
- All supporting schedules stacked on one tab (VLO style); non-GAAP adjustments schedule first.
- Quarterly + annual: Q1-Q4 then FY inline, quarterly through FY+2(ish), annual to FY+5. Quarters collapsible under FY; driver % rows collapsible.
- Balance check row on the Balance Sheet only (not on Summary). No other check rows.
- Schedule forecasts (when filled in for an example) = same-quarter historical average formulas; median for buybacks % FCF if distorted.
- Valuation: DCF headline (Gordon growth + exit multiple, blended), sensitivities, P/E cross-check, comps
  (VLO-style incl. margin trend), Bull/Base/Bear PTs hardcoded + probability-weighted PT + skew, football field.
  Multiples held constant at consensus levels (fallback fixed, not scenario-dependent). Stock price via Excel Stocks data type (_FV) with manual fallback.

**Formatting**
- Arial; blue = hardcode, black = formula, green = link to another tab, purple + "FactSet Input" = user pulls from FactSet.
- Yellow fill ONLY on forecast assumptions (incl. black formula-based assumptions). Historical hardcodes: blue, no fill.
- Indented sub-lines (e.g. segment splits, % rows): italic, one size smaller.
- Labels and notes must read like an analyst wrote them: no "as disclosed", "sanity check", "placeholder", "seed",
  "BAM tab row X", "Stage", no explanations of the build. Notes = short source citations (what, where, date).
- No notes column. Cell comments only for filing-specific hardcodes / researched valuation inputs.

**Process**
- Ask clarifying questions before building. Concise, scannable bullet responses.
- Revenue build + P&L get the most time/emphasis. Never write the investment memo (only sanity-check Jack's).
- Sell-side reports only as a reference check, never sell-side models.

## Unit / same-store-sales side build (consumer names) - `sidebuild.py`
Added 11/23 after Sahil's guidance (4 consumer tickers this year; SSS build required; revenue build must be
unique to the ticker; the side build - what, how, and how the numbers are sourced - is what gets judged).
Structure mirrors DOCN_Model_End: the side build sits at the top of the Revenue Build and DRIVES total revenue;
reported segments use mode "mix" (forecast = side-build total x mix, mix = last-4-quarter average).
- Unit roll-forward: beginning + openings (Bull/Base/Bear) - closures = ending; average units; unit growth
- Same-store sales: traffic x ticket (Bull/Base/Bear each) if disclosed, else SSS Bull/Base/Bear directly
- Revenue: existing units = prior-year store revenue x (1 + SSS); net new units = (avg units - prior-year avg units)
  x prior-year revenue per unit x (1 + SSS) x new-unit productivity (Bull/Base/Bear); + other revenue (franchise etc.)
- Unit economics: store-level margin, AUV, store-level profit per unit, build cost per unit, cash-on-cash, payback,
  new-unit capex
- Config: SIDE_BUILD dict (see docstring in sidebuild.py); set every SEGMENTS mode to "mix"; SEGMENT_TITLE.
- Every historical KPI (units, openings, closures, SSS, traffic, ticket, margin, build cost) from filings / releases
  only; blank if not disclosed. Isolate the variant driver ("interesting vs. noise") in its own rows.
