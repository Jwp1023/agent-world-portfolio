# Catalyst engines: Jack's rulebook

Used when Jack says "add this thesis / catalyst to the model" (Pitch Thinker → "Add to model").
Part A is Jack's spec, word for word. Part B maps the engines in his finished HSY model
(`engine/reference/03_Catalyst_Engines/HSY_Model_PerryJack.xlsx`, tab "Revenue Build") so you can
copy the pattern, not the numbers. Part C covers how this works in Agent World.

---

## 00. ASSUMPTIONS ARE MINE: LEAVE THEM BLANK (Jack, 19 Dec 2026; overrides everything below)

The completed model you have is a REFERENCE FOR STRUCTURE AND FORMULAS ONLY. Never copy its assumption values into a new or updated model, and never invent your own.

When you add a thesis/catalyst engine (or any new forecast driver):
1. Build the rows, labels, formulas, Bull/Base/Bear structure and links into the Revenue Build / margin build exactly as usual.
2. Leave every FORECAST ASSUMPTION cell EMPTY: blue font on yellow fill, so I can see what to fill in. This includes:
   - rates, shares and percentages (reinvestment %, capture rate, adoption %, reduction %, cost share of COGS, growth rates)
   - elasticities, multiples, ramp timing and run-rate $ amounts
   - every Bull, Base and Bear value
   - any number that is a judgement about the future
3. You MAY fill only verifiable FACTS, each with source and date in a cell comment: historical actuals, reported company data, published dates (e.g. regulation effective dates), population or market statistics, and FactSet/consensus figures (purple). If you're unsure whether something is a fact or a judgement, leave it blank and ask.
4. Make the formulas handle blanks cleanly: an empty input must make that catalyst's impact = 0 (no #VALUE, #DIV/0 or broken totals), so the model still runs and shows the no-catalyst case until I fill it in. Use N() or IF(ISBLANK()) rather than wrapping everything in IFERROR.
5. Do not "pre-fill to show it works." If you need to test the logic, use temporary values, then clear them before saving, and tell me you tested it.

WHEN YOU DELIVER
- Give me an INPUTS TO FILL table: cell, label, units, what it means, and what kind of evidence would support it (e.g. "% of cocoa savings reinvested in promotion: think peer price gaps, management commentary on promotion"). Don't suggest specific numbers unless I ask.
- If I ask for suggestions, give a range with sources IN CHAT ONLY. Never type them into the model.
- Confirm that with all new inputs blank, every output (revenue, EPS, price target) equals the previous version.

Where anything below says to fill an input, take values from the dossier, or report a catalyst's impact, read it through this section: build the shell, fill only sourced facts, leave every assumption blank, and report the bridge from temporary test values only in chat (never saved in the file). Pitch Thinker's Bull/Base/Bear numbers in the dossier are suggestions for Jack, never values to type.

---

## 0. The rule that matters most (Jack, 19 Dec 2026)

> "My thesis should be apparent and noticeable in either the revenue build or income statement and it ties to the revenue build created in the first model. Notice HSY: the thesis and the build under it directly ties to the revenue build. I want something similar to that."

- Open the HSY reference before building and copy its shape: thesis blocks sit right under the Revenue Build segment outputs, and the segment's original driver rows (price realization r12–14, volume r16–18, gross margin) point at the blocks' output rows. A reader of the Revenue Build sees the thesis and can follow it into net sales and EPS.
- One visible block per thesis leg, caps header named after the idea. Non-revenue legs (interest, opex, tax, share count) get their own labelled block or line in the margin build or on the P&L beside the line they change.
- Driver = baseline + thesis impact. The base model's own driver rows stay as they are; the thesis lives only in the blocks; with a leg's inputs blank the model returns exactly to the previous version.
- Never hide the thesis. The first GT thesis model (19 Dec 2026) is the example of what not to do: it typed post-thesis values into the existing Bull/Base/Bear input rows, solved unit growth so totals hit a target, and entered added interest as one total, so nothing in the Revenue Build or P&L showed the thesis. Jack rejected it.
- Adding these rows is expected, not a forbidden "structure change". Append below the last used row, keep styles, group rows, never touch historicals.

---

## A. Jack's spec (follow it every time)

WHEN I SAY "ADD THIS THESIS / CATALYST TO THE MODEL"
I mean: build a CATALYST ENGINE, a self-contained row block under the Revenue Build outputs (or in the margin build) that turns my idea into numbers and feeds the model's revenue, volume or cost lines. Follow this method every time.

1. TRANSLATE THE IDEA INTO A MECHANISM
Before building, tell me in 2–3 lines:
- Which line it hits: PRICE, VOLUME/UNITS, MIX, or COST (COGS / opex), and in which segment.
- The causal chain, e.g. "cocoa cost falls → savings → share reinvested in promotion → lower net price → elasticity wins back some volume."
- The inputs it needs, which ones I must supply vs. what you can source, and the timing (start date, ramp).
If anything is unclear, ask me before building.

2. BUILD THE ENGINE (same layout as the rest of the model)
- Section header in caps (e.g. "SNAP CANDY-RESTRICTION SCHEDULE"), placed under the Revenue Build outputs; group its rows so it collapses.
- Inputs first, each on its own labelled row: blue font on yellow for typed inputs, with the source and date in a cell comment. Facts (dates, populations, reported data) are inputs too.
- Every judgement input gets a selected row plus Bull / Base / Bear rows directly beneath, chosen by the Scenario switch (OFFSET/MATCH), like the rest of the model. Leave bull/bear blank and flag them if I haven't given values.
- Then the calculation rows, quarterly in quarterly columns, with FY columns as formulas (sum $, sales-weight %).
- Last row of the engine = the single output that feeds the model (a % price impact, % volume impact, $ revenue, or $ cost).

3. TIE IT INTO THE MODEL
- Price impact: add it to the segment's price-realization driver (e.g. price = underlying price + catalyst impact).
- Volume impact: add it to the segment's volume driver (e.g. volume = elasticity × price + catalyst impact).
- Revenue $: convert to a growth impact or add as its own revenue line in the outputs.
- Cost $: feed COGS or opex in the margin build, using only the year-over-year STEP-UP each period if the cost is a run-rate (so it doesn't compound).
- Show me exactly which cells now reference the engine.

4. TEMPLATES (from my HSY model; copy the pattern, not the numbers)
- PRICE GIVE-BACK: savings $ = last year's COGS × input share × input cost change; reinvestment % (Bull/Base/Bear); price impact = −savings × reinvestment % ÷ last year's sales; segment price = underlying price + price impact; volume = elasticity × price.
- SNAP RESTRICTIONS (demand from a policy rule): base sales pool (last full year before the rule) × population-weighted share affected (state-by-state table: population share × % of each period the rule is in force) × share of spend exposed × reduction in purchases (Bull/Base/Bear) × (1 − share shifted to other payment) × months/12 = lost sales; convert to a YoY volume impact using only the INCREASE in affected share vs. last year.
- RECIPE/INGREDIENT COST (cost catalyst): annual run-rate $ (Bull/Base/Bear) starting on a set quarter, scaled by volume; COGS adds the YoY step-up × 3/12 per quarter.

5. CHECKS (do them, report them to me in chat; don't leave check rows in the model)
- Units: never apply 3/12 or ÷4 to a number that's already quarterly; never mix annual run-rates with quarterly amounts without converting. Hand-check one quarter by hand and show me the math.
- With the catalyst switched off (input = 0), the model must return to its prior numbers exactly.
- Report the catalyst's impact: revenue, gross margin (bps) and EPS for each forecast year, plus the new price target, in a small no-catalyst vs. with-catalyst bridge.

6. DELIVER
- Save as a new version (increment the number); never overwrite.
- Add a line to the Revision Log.
- Give me: the mechanism summary, the rows added, the cells linked, inputs I still need to fill, the hand-check, and the EPS/target bridge.

---

## B. The HSY reference, row by row (Revenue Build tab)

Columns: D–G = 1Q–4Q-24, H = FY-2024, I–L = 1Q–4Q-25, M = FY-2025, N–Q = 1Q–4Q-26 (Q is the first estimate), R = FY-2026, S–V, W = FY-2027, X–AA, AB = FY-2028, AC–AE = FY-2029–31.
Row 5 = period label, row 6 = period end date, row 7 = "A"/"E". Named ranges: `Scenario`, `ScenarioList`.

Segment outputs (top of the tab), NA Confectionery:
- r11 Price realization = `OFFSET(Q12,MATCH(Scenario,ScenarioList,0)-1,0)`, with r12–14 Bull/Base/Bear = `=Q103/Q104/Q105` (pulled from the engine block below).
- r15 Volume / mix = OFFSET over r16–18 = `=Q118/Q119/Q120`.
- r19 organic = price + volume; r22 growth; r23 net sales = prior-year quarter × (1 + growth). FY % columns are sales-weighted: `=IFERROR((N11*I23+O11*J23+P11*K23+Q11*L23)/(I23+J23+K23+L23),"")`.

PRICE GIVE-BACK engine ("NA CONFECTIONERY UNIT ECONOMICS", r87–120):
- r90 underlying price (input), r91 hedged cocoa cost YoY (input), r92 cocoa share of COGS (input).
- r93 savings $ = `-'P&L'!L11*Q92*Q91` (last year's same-quarter COGS × share × change).
- r94 reinvestment share with r95–97 Bull/Base/Bear (Base input; Bull/Bear = Base ∓ 0.05).
- r98–101 price reinvestment % of sales = `-savings × reinvest% ÷ last year's sales` per scenario.
- r102–105 segment price = underlying + reinvestment impact (Bull/Base/Bear) → feeds r12–14.
- r108 elasticity = average of reported volume/price ratios; r109–112 elasticity-driven volume = elasticity × price.
- r113–116 SNAP impact (from the SNAP engine r154–156); r117–120 total volume = elasticity volume + SNAP impact → feeds r16–18.

SNAP RESTRICTIONS engine ("SNAP CANDY-RESTRICTION SCHEDULE", r122–156):
- r123 base pool = `=$M$23` (FY-2025 segment sales); r124 SNAP share of spend (input); r125–128 purchase reduction Bull/Base/Bear; r129 shift to cash (input).
- r130 period months = `IF(LEFT(Q$5,2)="FY",12,3)`; r131 period start = `EOMONTH(Q$6,-Q130)+1`.
- r133–146 state table: col D = rule start date, col E = population share; per period `=MAX(0,Q$6-MAX(Q$131,$D133)+1)/(Q$6-Q$131+1)` = % of the period in force.
- r147 population-weighted share = `SUMPRODUCT($E$133:$E$146,Q133:Q146)`; r148 same for the year-ago period.
- r149–152 lost sales = pool × share × spend × reduction × (1 − shift) × months/12.
- r153–156 YoY volume impact = `-pool × (share − year-ago share) × … ÷ last year's quarter sales` (only the INCREASE in affected share).

RECIPE/INGREDIENT COST engine ("GROSS MARGIN BUILD", r158–176):
- r159–161 freight share/inflation and other inflation (inputs); r162–165 recipe-change cost $mm/yr Bull/Base/Bear; r166 productivity $mm/yr; r167 tariff refund lap; r168 volume factor = sales growth ex price.
- r169–172 adjusted COGS = `IF(L$7="A",'P&L'!L11,L171)*Q168*(1+Q91*Q92+Q159*Q160+Q161)+((Q164-N(L164))-Q166)*3/12+Q167` → the run-rate enters only as the YoY step-up × 3/12 per quarter. FY = sum of quarters.
- r173–176 adjusted gross margin = 1 − COGS ÷ sales.

Read the workbook with openpyxl to see exact formulas, formats (blue font on yellow inputs, grouped rows) and comments.

---

## C. How this works in Agent World

- Conversation first: answer step 1 (mechanism, chain, inputs, timing) and ask what's unclear. Build only after Jack confirms or answers.
- Start from the newest version of the company's model in its folder: the highest `<SYM>_Model_vN.xlsx`, else `<SYM>_Thesis.xlsx`, else `<SYM>_Operating_Model.xlsx`. Never edit that file; save the result as the next number, `<SYM>_Model_v<N+1>.xlsx` (the first catalyst version is v2; v1 is the base model).
- Scripts go in `models/<SYM>/work/`. Use openpyxl and keep the model's styles (copy fonts, fills, number formats and borders from neighbouring rows). Insert rows with care: re-point every formula that moves, or append the engine block below the last used row of Revenue Build, which avoids shifting anything.
- Catalyst engines are the exception to the "no cell comments" rule: each filled FACT carries its source and date in a cell comment, as Jack asks. Assumption cells stay empty.
- Revision Log: add a row to the "Revision Log" tab (create it after the last tab if the workbook has none: Date | Version | Change | Rows | By).
- Checks: run `.venv/bin/python -I engine/qa.py models/<SYM>/<file> --catalyst` (must print "ok": true; it fails on any filled yellow input without a source comment). For the switched-off check and the bridge, write temporary copies in work/ (input = 0 vs. as built), calculate them with `engine/recalc.py`, and compare revenue, gross margin, EPS and price target. Delete the temporary copies; never leave check rows in the delivered file.
- Deliver in chat exactly what section 6 lists. Also write the same summary to `models/<SYM>/catalysts.md` (append a dated section) and add one line to the company's hive dossier under "Model inputs" naming the new version.
