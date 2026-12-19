"""Calculates an .xlsx with LibreOffice (headless) and reports formula errors.

The file you deliver is left untouched (Excel recalculates it on open). A
calculated copy is written next to it as <name>.calc.xlsx for checks.

Usage: python recalc.py <file.xlsx> [timeout_seconds]
Prints JSON: {"calculated": path, "total_errors": n, "errors": {"Sheet!A1": "#DIV/0!"}}
"""
import json, os, shutil, subprocess, sys, tempfile
import openpyxl

ERRORS = ("#DIV/0!", "#N/A", "#NAME?", "#NULL!", "#NUM!", "#REF!", "#VALUE!", "Err:")


def soffice():
    for c in (os.environ.get("SOFFICE"), "/Applications/LibreOffice.app/Contents/MacOS/soffice",
              shutil.which("soffice"), shutil.which("libreoffice")):
        if c and os.path.exists(c):
            return c
    sys.exit("LibreOffice not found. Install it with: brew install --cask libreoffice")


def calculate(path, timeout=180):
    """Returns the path of a calculated copy."""
    path = os.path.abspath(path)
    out = tempfile.mkdtemp(prefix="aw-calc-")
    profile = os.path.join(tempfile.gettempdir(), "agentworld-lo-profile")   # keeps your own LibreOffice settings untouched
    subprocess.run([soffice(), "--headless", "--norestore", "--nologo", f"-env:UserInstallation=file://{profile}",
                    "--convert-to", "xlsx", "--outdir", out, path], timeout=timeout, capture_output=True)
    made = os.path.join(out, os.path.basename(path))
    if not os.path.exists(made):
        sys.exit(f"LibreOffice could not calculate {path}")
    dest = path[:-5] + ".calc.xlsx"
    shutil.move(made, dest)
    shutil.rmtree(out, ignore_errors=True)
    return dest


def errors(calculated):
    wb = openpyxl.load_workbook(calculated, data_only=True)
    found = {}
    for ws in wb:
        for row in ws.iter_rows():
            for c in row:
                if isinstance(c.value, str) and c.value.startswith(ERRORS):
                    found[f"{ws.title}!{c.coordinate}"] = c.value
    return found


def recalc(path, timeout=180):
    calc = calculate(path, timeout)
    found = errors(calc)
    return {"calculated": calc, "total_errors": len(found), "errors": dict(list(found.items())[:50])}


if __name__ == "__main__":
    print(json.dumps(recalc(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 180)))
