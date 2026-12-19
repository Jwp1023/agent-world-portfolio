"""Build -> run Bull/Base/Bear -> rebuild with hardcoded scenario price targets -> check.

Usage: python run_all.py <config.py> <firm_or_historicals.xlsx> <output.xlsx>
With blank forecast inputs the scenario price targets come out blank, which is expected.
"""
import json, os, sys
import openpyxl

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import engine  # noqa: E402
from recalc import recalc  # noqa: E402


def main(cfg, firm, out):
    sys.path.insert(0, os.path.dirname(os.path.abspath(cfg)))
    import importlib.util
    spec = importlib.util.spec_from_file_location("cfg_check", cfg)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    if getattr(mod, "BLANK_FORECAST_INPUTS", False):
        # Template with blank forecasts: scenario price targets stay blank until Jack fills inputs.
        engine.main(cfg, firm, out)
        result = recalc(out)
        print(json.dumps({"saved": out, "total_errors": result["total_errors"], "errors": result["errors"],
                          "calculated": result["calculated"]}, indent=1))
        return
    tmp = out.replace(".xlsx", "_tmp.xlsx")
    temps = [tmp]
    # Pass A: Base case -> fixed fallback multiples.
    ext = engine.main(cfg, firm, tmp)
    calc = recalc(tmp)["calculated"]
    temps.append(calc)
    d = openpyxl.load_workbook(calc, data_only=True)
    engine.FALLBACK = {"pe": d["Valuation"][ext["pe_cur"][1]].value, "m": d["Valuation"][ext["m"][1]].value}
    ext = engine.main(cfg, firm, tmp)
    vals = {}
    for s in ("Bull", "Base", "Bear"):
        wb = openpyxl.load_workbook(tmp)
        wb["Summary"]["D6"] = s
        p = tmp.replace("_tmp", f"_{s}")
        wb.save(p)
        calc = recalc(p)["calculated"]
        temps += [p, calc]
        d = openpyxl.load_workbook(calc, data_only=True)
        vals[s] = {k: d[sh][cell].value for k, (sh, cell) in ext.items()}
    engine.main(cfg, firm, out, scen_values=vals)
    result = recalc(out)
    for t in temps:
        if os.path.exists(t):
            os.remove(t)
    print(json.dumps({"saved": out, "scenarios": vals, "total_errors": result["total_errors"], "errors": result["errors"],
                      "calculated": result["calculated"]}, indent=1, default=str))


if __name__ == "__main__":
    main(*sys.argv[1:4])
