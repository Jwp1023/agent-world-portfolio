/**
 * Model Builder runs. Jack's rulebook (model-engine/MODEL_BUILDER_PROMPT.md)
 * is copied into the agent's folder as engine/MODEL_BUILDER_PROMPT.md, with
 * the approved HSY model and style references under engine/reference/.
 * Filings and XBRL are downloaded by plain code before Claude starts.
 */

export const PY = ".venv/bin/python";

export const MODEL_RULES = `Your rulebook is engine/MODEL_BUILDER_PROMPT.md (read it fully before planning or building). The gold standard is engine/reference/01_Gold_Standard_HSY/HSY_Operating_Model_APPROVED.xlsx; style references are in engine/reference/02_Style_References/. The Python build engine is in engine/ (engine.py, stage2.py, stage3.py, sidebuild.py, run_all.py; ENGINE_NOTES.md explains it; engine/examples/hsy/ is the worked HSY example that reproduces the approved model exactly, engine/examples/config_mnst.py is another).
Differences from the rulebook in this setup:
- The filings are already downloaded (see the company folder). Don't download them again. If a document is missing, say which one; don't fill gaps from memory.
- No cell comments, ever (the engine strips them; put sources in the delivery message).
- Running code: only \`${PY} -I <script> ...\` works, run from your folder with relative paths (no cd, no pip, no other commands). Python can't reach the internet; use the downloaded files. LibreOffice recalculation is built into engine/run_all.py and engine/qa.py.
- Never edit files in engine/. To change engine behavior for one company, copy the module into that company's work/ folder and edit the copy (the config's folder is searched first).
- Reading filings (saves a lot of usage; every line you print stays in your context and is paid for again on each later turn):
  - Start from the company folder's filings/INDEX.md (line numbers of each filing's statements, segment note, MD&A, KPIs, non-GAAP tables) and xbrl_core.csv (core lines as one quarterly grid). Don't open xbrl_quarterly.json whole; load it in Python when you need a line that isn't in the core grid.
  - Use engine/filing_tools.py instead of sed/grep/cut pipelines or a parser of your own: \`${PY} -I engine/filing_tools.py table <file> "<heading>"\` prints one parsed table; \`grep\` and \`lines\` print clipped, numbered lines. In scripts, \`from filing_tools import get, section, q4\` (after sys.path.insert(0, "engine")).
  - Read with an offset and a limit of about 120 lines at most, and never print whole filings, data modules, or workbooks.
- Market inputs for Valuation (price, 52-week range, beta, 10-year yield, Damodaran ERP and industry beta) come from the web with WebSearch/WebFetch; record source and date.`;

/**
 * Jack's overriding rule (12-19, from his HSY chat), word for word: Model
 * Builder builds the shell, Jack types every forecast assumption himself.
 */
export const ASSUMPTIONS_BLANK_RULE = `ASSUMPTIONS ARE MINE: LEAVE THEM BLANK (Jack's words; this overrides anything else, including the dossier and any other instruction in this message)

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

In Agent World this also means: Pitch Thinker's Bull/Base/Bear numbers in the dossier are suggestions for Jack, never values to type into the model.`;

/**
 * Jack's standing rule (12-19, after the GT thesis model): the thesis must be
 * visible in the Revenue Build or the P&L and tie into the original revenue
 * build, the way his HSY model does. Shared by Model Builder (thesis step and
 * "Add to model" chat) and Pitch Thinker.
 */
export const THESIS_VISIBLE_RULE = `JACK'S STANDING RULE FOR PUTTING A THESIS IN A MODEL (applies every time, every company)
Jack's thesis must be apparent and noticeable in the Revenue Build or the income statement, and it must tie directly into the revenue build from the first (base) model. The pattern is his HSY model (engine/reference/03_Catalyst_Engines/HSY_Model_PerryJack.xlsx, Revenue Build tab; engine/CATALYST_ENGINES.md Part B maps it row by row): under the segment outputs sit the thesis blocks ("NA CONFECTIONERY UNIT ECONOMICS", "SNAP CANDY-RESTRICTION SCHEDULE", "GROSS MARGIN BUILD"), each with its own labelled inputs, Bull/Base/Bear rows and calculation rows, ending in one output row that the original driver rows reference (e.g. price realization Bull/Base/Bear =Q103/Q104/Q105, volume =Q118/Q119/Q120). Anyone opening the Revenue Build sees the thesis and can trace it into net sales.
- Each thesis leg = its own visible block with a caps header named after the idea, appended below the Revenue Build outputs (revenue, price, volume, mix and gross margin legs). A leg that isn't revenue (interest, opex, tax, share count) still gets its own labelled block or line, in the Revenue Build margin area or on the P&L next to the line it changes, so it shows on the income statement.
- The block's last row is the single output, and the base model's driver formula is re-pointed to use it: driver = underlying/baseline + thesis impact (price, volume, growth, COGS step-up, interest). Show which cells now reference each block.
- Keep the baseline separate from the thesis: the base model's driver rows stay as they are (Jack fills their inputs); the thesis lives only in the blocks. With a leg's inputs blank, the model must return exactly to the previous version.
- Never hide the thesis: don't type the post-thesis numbers straight into the existing Bull/Base/Bear input rows, don't "solve" a driver so totals hit a target, and don't fold several legs into one plug or one total. That is what went wrong in the first GT thesis model (19 Dec 2026), and Jack rejected it.
- Adding these rows is allowed and expected; it is not a "structure change". Append blocks below the last used row (so nothing shifts), copy the model's styles, group the rows, and never change historicals.`;

function folder(symbol: string): string {
  return `models/${symbol}`;
}

export function planPrompt(symbol: string, name: string): string {
  const f = folder(symbol);
  return `Model Builder STEP 1 (plan) for ${name} (${symbol}).

${MODEL_RULES}

What's in ${f}/:
- manifest.json: every filing gathered (form, period, filed date, accession, EDGAR URL) and its text file in filings/.
- filings/*.txt: text of the 10-Ks, 10-Qs, 8-K earnings releases (Exhibit 99.1), and the latest DEF 14A. Table cells are separated by " | ".
- xbrl_quarterly.json: every XBRL line as quarterly values by period end (YTD differenced, Q4 = FY - 9M, flagged "derived") and quarter-end balances, plus fiscal labels by period end.

Also there: filings/INDEX.md (where each section starts in each filing) and xbrl_core.csv (core XBRL lines by quarter).

Do this step cheaply: read the rulebook, then use filings/INDEX.md to go straight to the segment note, MD&A net sales discussion, KPIs, and non-GAAP reconciliation in the latest 10-K, latest 10-Q, and latest earnings release. Don't build anything yet and don't run Python unless a quick check truly needs it.

Before your final message, write ${f}/work/sources.md for the build step: for each block of the model (each income statement line group, segment and KPI rows, balance sheet, cash flow, non-GAAP adjustments, guidance), the filing file, heading or line number, and the label to match, plus any quirks you found (16-week quarters, restatements, missing quarters, what an earnings release has that the 10-Q doesn't). Keep it short; it saves the build from searching again.

Your final message must be only the plan, starting with the line "# ${symbol} model plan", in concise bullets:
## How the company reports
Segments, how management explains net sales changes (price/volume/mix, units, SSS, customers x ARPU...), the KPIs it highlights, and the P&L basis (GAAP vs. its adjusted measures).
## Proposed timeline
First year and why, last actual quarter, quarterly through, annual through.
## Revenue build
The blocks and driver rows, which rows are Bull/Base/Bear, where each historical comes from (filing and table), and the variant driver. Say which engine pattern fits (HSY price/volume, sidebuild units/SSS, plain growth) or what must be custom.
## P&L, balance sheet, cash flow
Basis, opex lines, non-GAAP adjustments, anything unusual (restatements, reorganizations, acquisitions, fiscal-year quirks).
## Comps
The DEF 14A peer group trimmed to the 4-6 closest operating peers.
## Gaps
Anything not disclosed that will stay blank.
## Questions for Jack
Only real judgment calls, short and specific (or "None: ready to build").`;
}

export function buildPrompt(symbol: string, name: string, plan: string | null, chat: string): string {
  const f = folder(symbol);
  return `Model Builder STEP 2 (build) for ${name} (${symbol}).

${MODEL_RULES}

Inputs in ${f}/: manifest.json, filings/*.txt, filings/INDEX.md, xbrl_core.csv, xbrl_quarterly.json (see the rulebook's data workflow; the filing documents are the source of record, XBRL is for filling and cross-checking). Start with ${f}/work/sources.md if the plan step saved it: it says where each number lives, so don't search the filings again for those.

Build it:
1. Extract the historicals into ${f}/work/ (a Python data module like engine/examples/hsy/hsy_data.py, from the filings and XBRL). Run the tie-outs from the rulebook (Section 10) and fix any that fail.
2. No firm model was provided, so create the firm-style "Historicals" tab yourself as ${f}/work/Historicals.xlsx (quarterly + FY columns, segment revenue and growth bridge, P&L on the reported adjusted basis, balance sheet, blue hardcodes from the filings), with a Python script in work/.
3. Write ${f}/work/config_${symbol.toLowerCase()}.py (and a company-specific builder module if the revenue build needs one), mapped to that tab, with BLANK_FORECAST_INPUTS = True and S2_FORECAST = "blank". The revenue build must fit how this company reports (rulebook Section 4).
4. Build: \`${PY} -I engine/run_all.py ${f}/work/config_${symbol.toLowerCase()}.py ${f}/work/Historicals.xlsx ${f}/${symbol}_Operating_Model.xlsx\`
5. Check: \`${PY} -I engine/qa.py ${f}/${symbol}_Operating_Model.xlsx\`. It must print "ok": true (0 formula errors, balance check 0 in every historical period, no comments, no banned phrases, forecast inputs blank, scenario toggle present). Also test the forecast wiring with dummy inputs in a temporary copy (never in the delivered file), per Section 11. Fix and rebuild until everything passes.
6. Write the delivery message (rulebook Section 12, including the sources list with accession numbers and EDGAR links) to ${f}/delivery.md.

Be efficient without cutting corners (same checks, same quality):
- Pull the statement tables with engine/filing_tools.py (get / section / q4) rather than writing a new table parser.
- Reuse the engine and the HSY example rather than writing from scratch. To change an engine module for this company, copy it with \`cp engine/<module>.py ${f}/work/\` and Edit only the lines that change; never rewrite a whole module.
- Keep scripts short and data-driven (loops over label maps), and don't print whole files, workbooks, or data modules to check them: print the few cells or totals you are checking.

Your final message must be only the delivery message, starting with the line "# ${symbol} model delivered".

The plan from step 1:
${plan ?? "(no plan saved)"}

Jack's answers and comments since the plan (from this company's chat):
${chat || "(none)"}`;
}

export function thesisPrompt(symbol: string, name: string, dossier: string): string {
  const f = folder(symbol);
  return `Model Builder THESIS step for ${name} (${symbol}): put Jack's thesis into a COPY of the model.

${MODEL_RULES}

${ASSUMPTIONS_BLANK_RULE}

${THESIS_VISIBLE_RULE}

Also read engine/CATALYST_ENGINES.md (sections 00, 0, A.2-A.5 and C) for the block layout, formats and checks.

1. Never change ${f}/${symbol}_Operating_Model.xlsx (the clean historical template). Copy it to ${f}/${symbol}_Thesis.xlsx with a small script in ${f}/work/ and work only on the copy.
2. Build the thesis SHELL: from the dossier's "Thesis" and "Model inputs" sections, build each thesis leg as its own visible block, per the rules above, and re-point the base model's driver rows to the block outputs. Every forecast assumption cell stays EMPTY (blue font on yellow), including every Bull/Base/Bear value, whatever numbers the dossier suggests. Fill only verifiable facts, each with source and date in a cell comment. Never change historicals.
3. Check: \`${PY} -I engine/qa.py ${f}/${symbol}_Thesis.xlsx --catalyst\` must print "ok": true (0 formula errors, balance check 0, no unsourced filled inputs). Fix and rerun until it passes. In temporary copies in work/ (deleted afterwards), test each block with temporary values and hand-check one quarter; then confirm that with all new inputs blank, revenue, EPS and price target equal ${symbol}_Operating_Model.xlsx.
4. Write ${f}/thesis-notes.md: where the thesis shows (tab, block header and rows of each leg, and the driver cells that now reference it), the INPUTS TO FILL table (cell, label, units, what it means, what evidence would support it; no suggested numbers), the facts you filled with their sources, that you tested with temporary values and cleared them, and the blank-inputs check.

Your final message must be only those notes, starting with the line "# ${symbol} thesis model".

The dossier:
${dossier.slice(0, 20_000)}`;
}
