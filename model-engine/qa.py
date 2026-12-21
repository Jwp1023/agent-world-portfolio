"""Pre-delivery checks for a built model (Section 11 of MODEL_BUILDER_PROMPT.md).

Usage: python qa.py <model.xlsx>
Prints JSON with each check and "ok": true only if all pass.
"""
import json, os, re, sys
import openpyxl

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from recalc import recalc  # noqa: E402

BANNED = ["placeholder", "seed", "sanity check", "as disclosed", "per bam", "bam tab", "stage", "dummy", "test value", "todo"]
YELLOW = "FFF2CC"
# Forecast assumptions live on these tabs and must ship blank (valuation inputs on Valuation/Summary may be filled).
OPERATING = {"Revenue Build", "P&L", "Balance Sheet", "Cash Flow Statement", "Supporting Schedules"}


def is_yellow(c):
    rgb = c.fill.fgColor.rgb if c.fill and c.fill.fill_type == "solid" and c.fill.fgColor is not None else None
    return isinstance(rgb, str) and rgb[-6:].upper() == YELLOW


def main(path, thesis=False, catalyst=False):
    # --catalyst (or --thesis): a model version with thesis/catalyst engines. Jack's rule: assumptions
    # are his, so forecast inputs stay blank; a filled yellow input is allowed only as a sourced FACT
    # (source and date in its cell comment). Cell comments are allowed in this mode.
    catalyst = thesis or catalyst
    out = {"file": path}
    calc = recalc(path)
    out["formula_errors"] = calc["total_errors"]
    out["error_cells"] = calc["errors"]
    wb = openpyxl.load_workbook(path)
    vals = openpyxl.load_workbook(calc["calculated"], data_only=True)

    # Balance check = 0 in every historical (actual) column.
    bad = {}
    if "Balance Sheet" in wb.sheetnames:
        ws, wv = wb["Balance Sheet"], vals["Balance Sheet"]
        row = next((r for r in range(1, ws.max_row + 1) if "balance check" in str(ws.cell(r, 2).value or "").lower()), None)
        out["balance_check_row"] = row
        if row:
            for c in range(4, ws.max_column + 1):
                if ws.cell(7, c).value == "A":
                    v = wv.cell(row, c).value
                    if not isinstance(v, (int, float)) or abs(v) > 0.001:
                        bad[ws.cell(5, c).value or c] = v
    out["balance_check_failures"] = bad

    # Banned phrases in labels, comments, filled forecast inputs, outlines.
    phrases, comments, filled_inputs, grouped = [], 0, [], set()
    for ws in wb:
        if any(ws.column_dimensions[k].outlineLevel for k in ws.column_dimensions):
            grouped.add(ws.title)
        for r in ws.iter_rows():
            for c in r:
                if c.comment:
                    comments += 1
                v = c.value
                if isinstance(v, str) and not v.startswith("="):
                    low = v.lower()
                    for b in BANNED:
                        if re.search(rf"\b{re.escape(b)}\b", low):
                            phrases.append(f"{ws.title}!{c.coordinate}: {v[:60]}")
                if ws.title in OPERATING and is_yellow(c) and v is not None and not (isinstance(v, str) and v.startswith("=")) and not (catalyst and c.comment):
                    filled_inputs.append(f"{ws.title}!{c.coordinate}")
    out["banned_phrases"] = phrases[:30]
    out["cell_comments"] = comments
    # Yellow forecast inputs holding a typed value (in --catalyst mode: without a source comment). Must be empty.
    out["forecast_inputs_filled"] = filled_inputs[:30]
    out["sheets"] = wb.sheetnames
    out["quarters_grouped_on"] = sorted(grouped)
    out["scenario_toggle"] = "Scenario" in wb.defined_names and "ScenarioList" in wb.defined_names
    out["ok"] = (out["formula_errors"] == 0 and not bad and not phrases and (catalyst or comments == 0) and not filled_inputs
                 and out["scenario_toggle"] and bool(out.get("balance_check_row")))
    os.remove(calc["calculated"])
    print(json.dumps(out, indent=1, default=str))


if __name__ == "__main__":
    main(sys.argv[1], thesis="--thesis" in sys.argv[2:], catalyst="--catalyst" in sys.argv[2:])
