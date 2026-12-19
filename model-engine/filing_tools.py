"""Reads tables out of the filing text files (filings/*.txt, cells separated by " | ").

Use it instead of writing a parser for each company, and instead of printing
big chunks of filings: every line printed stays in your context and is paid
for again on each later turn.

Command line (run from your folder):
  .venv/bin/python -I engine/filing_tools.py table <file> "<heading regex>" [--occ N] [--rows 80]
      The table after the Nth line matching the heading (0 = first; table-of-contents hits
      usually come first, so try --occ 1 if you land in the contents). One line per row:
      "line# label | v1 | v2 ...", numbers parsed ((1,234) -> -1234, - -> 0).
  .venv/bin/python -I engine/filing_tools.py grep <file> "<regex>" [--max 20] [--width 220]
      Matching lines with line numbers, clipped.
  .venv/bin/python -I engine/filing_tools.py lines <file> <from> <to> [--width 220]
      A few lines by number, clipped (same numbers as filings/INDEX.md and the Read tool).

In Python (sys.path.insert(0, "engine") first):
  from filing_tools import rows, get, section, q4
  get(path, anchor_regex, label_regex)   -> list of numbers in the first matching row after the anchor
  section(path, anchor_regex, stop_regex) -> [(label, [numbers])] from the anchor to the stop row
  q4(full_year, nine_months)              -> Q4 = FY - 9M (None if either is missing)
"""
import re
import sys

NUM = re.compile(r"^\(?-?\$?[\d,]*\.?\d+\)?%?$")
DASHES = ("—", "-", "–", "—%")
_cache = {}


def num(tok):
    tok = tok.strip()
    if tok in DASHES:
        return 0.0
    if NUM.match(tok):
        neg = tok.startswith("(") or tok.startswith("-")
        v = float(tok.strip("()$%-").replace(",", ""))
        return -v if neg else v
    return None


def rows(path):
    """Logical rows (line#, label, values, raw). A label-only line is joined to a following value-only line."""
    if path in _cache:
        return _cache[path]
    with open(path, encoding="utf-8", errors="ignore") as fh:
        raw = [(i + 1, l.strip()) for i, l in enumerate(fh)]
    raw = [(n, l) for n, l in raw if l]
    out, i = [], 0
    while i < len(raw):
        n, l = raw[i]
        if "|" not in l and i + 1 < len(raw) and re.match(r"^(\$|\(?[\d,.]+\)?\s*\||—\s*\||\(?[\d,.]+\)?$)", raw[i + 1][1]):
            l = l + " | " + raw[i + 1][1]
            i += 1
        parts = [p.strip() for p in l.split("|")]
        vals = []
        for t in parts[1:]:
            if t in ("", "$", "%"):
                continue
            v = num(t)
            vals.append(v if v is not None else t)
        out.append((n, parts[0], vals, l))
        i += 1
    _cache[path] = out
    return out


def _anchor(R, anchor, occ):
    rx = re.compile(anchor, re.I)
    hits = [k for k, (_, _, _, l) in enumerate(R) if rx.search(l)]
    return hits[occ] if len(hits) > occ else None


def get(path, anchor, label, occ=0, aocc=0, window=140):
    """Numbers in the occ-th row whose label matches, within `window` rows after the aocc-th anchor."""
    R = rows(path)
    a = _anchor(R, anchor, aocc)
    if a is None:
        return None
    k = 0
    lab_rx = re.compile(label, re.I)
    for _, lab, vals, _ in R[a + 1:a + 1 + window]:
        if lab_rx.match(lab) and any(isinstance(v, float) for v in vals):
            if k == occ:
                return [v if isinstance(v, float) else None for v in vals]
            k += 1
    return None


def section(path, anchor, stop, aocc=0, limit=400):
    R = rows(path)
    a = _anchor(R, anchor, aocc)
    if a is None:
        return []
    out, stop_rx = [], re.compile(stop, re.I)
    for _, lab, vals, _ in R[a + 1:a + 1 + limit]:
        out.append((lab, [v if isinstance(v, float) else None for v in vals]))
        if stop_rx.match(lab):
            break
    return out


def q4(full_year, nine_months):
    if full_year is None or nine_months is None:
        return None
    return full_year - nine_months


def _fmt(v):
    if isinstance(v, float):
        return str(int(v)) if v.is_integer() else f"{v:g}"
    return str(v)


def _opt(args, name, default):
    if name in args:
        k = args.index(name)
        return type(default)(args[k + 1])
    return default


def main(argv):
    if len(argv) < 3:
        print(__doc__)
        return 1
    cmd, path, args = argv[0], argv[1], argv[2:]
    width = _opt(args, "--width", 220)
    if cmd == "table":
        R = rows(path)
        a = _anchor(R, args[0], _opt(args, "--occ", 0))
        if a is None:
            print("Heading not found.")
            return 1
        for n, lab, vals, raw in R[a:a + 1 + _opt(args, "--rows", 80)]:
            text = f"{lab} | " + " | ".join(_fmt(v) for v in vals) if vals else lab
            print(f"{n} {text}"[:width])
    elif cmd == "grep":
        rx, mx, shown = re.compile(args[0], re.I), _opt(args, "--max", 20), 0
        with open(path, encoding="utf-8", errors="ignore") as fh:
            for n, l in enumerate(fh, 1):
                if rx.search(l):
                    print(f"{n} {l.strip()}"[:width])
                    shown += 1
                    if shown >= mx:
                        print(f"(stopped at {mx} matches; narrow the pattern)")
                        break
    elif cmd == "lines":
        lo, hi = int(args[0]), int(args[1])
        with open(path, encoding="utf-8", errors="ignore") as fh:
            for n, l in enumerate(fh, 1):
                if n > hi:
                    break
                if n >= lo and l.strip():
                    print(f"{n} {l.strip()}"[:width])
    else:
        print(__doc__)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
