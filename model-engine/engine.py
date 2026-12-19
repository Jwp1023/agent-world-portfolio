"""Config-driven operating-model builder (Stage 1: Summary toggle, Revenue Build, P&L).

Usage: python -I engine.py <config.py> <bam_model.xlsx> <out.xlsx>
The BAM half-built tab is kept in the workbook; every historical is linked to it (Option A).
"""
import sys, importlib, importlib.util, datetime
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter as CL
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.comments import Comment

FONT = "Arial"
BLUE, BLACK, GREEN, PURPLE, WHITE = "0000FF", "000000", "008000", "7030A0", "FFFFFF"
NAVY = "1F3864"
F_HDR = PatternFill("solid", fgColor=NAVY)
F_EST = PatternFill("solid", fgColor="DDEBF7")
F_ACT = PatternFill("solid", fgColor="F2F2F2")
F_SEC = PatternFill("solid", fgColor="D9E1F2")
F_INPUT = PatternFill("solid", fgColor="FFF2CC")
F_PURP = PatternFill("solid", fgColor="EADCF4")
THIN = Side(style="thin", color="808080")

NUM = '#,##0.0_);(#,##0.0);"-"_)'
PCT = '0.0%_);(0.0%);"-"_)'
EPS = '$0.00_);($0.00);"-"_)'
DOL = '$#,##0.00_);($#,##0.00);"-"_)'
BPS = '#,##0" bps";(#,##0" bps");"-"'
FIRST_COL = 4            # periods start in column D
LABEL_COL = 2            # labels in column B


def font(color=BLACK, bold=False, italic=False, size=9):
    return Font(name=FONT, color=color, bold=bold, italic=italic, size=size)


# --------------------------------------------------------------------------- periods
class Period:
    def __init__(self, kind, year, q=None, actual=False):
        self.kind, self.year, self.q, self.actual = kind, year, q, actual
        yy = str(year)[2:]
        self.label = f"{q}Q-{yy}" if kind == "Q" else f"FY-{year}"
        self.col = None

    @property
    def est(self):
        return not self.actual


def build_periods(cfg):
    ly, lq = cfg.LAST_ACTUAL               # e.g. (2026, 1)
    out = []
    for y in range(cfg.FIRST_YEAR, cfg.QUARTERLY_THROUGH + 1):
        for q in range(1, 5):
            out.append(Period("Q", y, q, actual=(y, q) <= (ly, lq)))
        out.append(Period("FY", y, actual=(y, 4) <= (ly, lq)))
    for y in range(cfg.QUARTERLY_THROUGH + 1, cfg.ANNUAL_THROUGH + 1):
        out.append(Period("FYA", y, actual=False))
    for i, p in enumerate(out):
        p.col = CL(FIRST_COL + i)
    return out


class Timeline:
    def __init__(self, periods, backup_cols):
        self.P = periods
        self.by_label = {p.label: p for p in periods}
        self.bk = backup_cols                 # label -> backup column letter
        self.notes_col = CL(FIRST_COL + len(periods) + 1)
        self.hist_col = CL(FIRST_COL + len(periods) + 2)   # reference column

    def py(self, p):
        lab = (f"{p.q}Q-{str(p.year-1)[2:]}" if p.kind == "Q" else f"FY-{p.year-1}")
        return self.by_label.get(lab), lab

    def prev_q(self, p):
        y, q = (p.year, p.q - 1) if p.q > 1 else (p.year - 1, 4)
        return self.by_label.get(f"{q}Q-{str(y)[2:]}")

    def quarters(self, p):
        return [self.by_label[f"{q}Q-{str(p.year)[2:]}"] for q in range(1, 5)]

    def bkref(self, sheet, label, row):
        c = self.bk.get(label)
        return f"'{sheet}'!{c}{row}" if c else None


# --------------------------------------------------------------------------- sheet writer
class Sheet:
    def __init__(self, wb, name, cfg, tl, title):
        self.ws = wb.create_sheet(name)
        self.name, self.cfg, self.tl = name, cfg, tl
        ws = self.ws
        ws.sheet_view.showGridLines = False
        ws.column_dimensions["A"].width = 2
        ws.column_dimensions["B"].width = 46
        ws.column_dimensions["C"].width = 2
        for p in tl.P:
            ws.column_dimensions[p.col].width = 9.5
        ws["B1"] = f"{cfg.COMPANY} ({cfg.TICKER})"; ws["B1"].font = font(bold=True, size=12)
        ws["B2"] = title; ws["B2"].font = font(bold=True, size=10)
        ws["B3"] = getattr(cfg, "UNITS", "$ in millions, except per-share / per-case data"); ws["B3"].font = font(italic=True)
        ws["B4"] = '="Scenario: "&Scenario'; ws["B4"].font = font(bold=True, color="C00000")
        for r, txt in ((5, "Period"), (6, "Period end"), (7, "Actual / Estimate")):
            ws.cell(r, LABEL_COL, txt).font = font(bold=True, color=WHITE)
            for c in range(1, FIRST_COL + len(tl.P)):
                ws.cell(r, c).fill = F_HDR
        for p in tl.P:
            c5 = ws[f"{p.col}5"]; c5.value = p.label
            c6 = ws[f"{p.col}6"]
            mm = {1: 3, 2: 6, 3: 9, 4: 12}[p.q] if p.kind == "Q" else 12
            c6.value = getattr(cfg, "PERIOD_END", {}).get(p.label) or datetime.date(p.year, mm, 31 if mm in (3, 12) else 30)
            c6.number_format = "mm/dd/yy"
            c7 = ws[f"{p.col}7"]; c7.value = "A" if p.actual else "E"
            for c in (c5, c6, c7):
                c.font = font(bold=True, color=WHITE); c.alignment = Alignment(horizontal="center")
        ws.freeze_panes = f"{CL(FIRST_COL)}8"
        self.row = 9
        self.R = {}

    # layout helpers -----------------------------------------------------------
    def section(self, text):
        ws = self.ws
        ws.cell(self.row, LABEL_COL, text).font = font(bold=True, color=NAVY, size=10)
        for c in range(LABEL_COL, FIRST_COL + len(self.tl.P)):
            ws.cell(self.row, c).fill = F_SEC
        self.row += 1

    def sub(self, text):
        self.ws.cell(self.row, LABEL_COL, text).font = font(bold=True, italic=True)
        self.row += 1

    def blank(self, n=1):
        self.row += n

    def reserve(self, key):
        self.R[key] = self.row
        self.row += 1
        return self.R[key]

    def line(self, key, label, fn, fmt=NUM, bold=False, indent=0, note=None, outline=0,
             top_border=False, comment=None, sub=None):
        """fn(p) -> (value, color) or None. Writes one row across all periods."""
        r = self.R.get(key) or self.reserve(key)
        ws = self.ws
        lc = ws.cell(r, LABEL_COL, ("   " * indent) + label)
        if sub is None:
            sub = indent >= 1 and fmt == PCT and not label.strip() in ("Bull", "Base", "Bear")
        lc.font = font(bold=bold, italic=sub, size=8 if sub else 9)
        for p in self.tl.P:
            out = fn(p)
            if out is None:
                continue
            val, color = out
            is_in = color == "IN"                 # formula-driven assumption: black text, yellow fill
            if is_in:
                color = BLACK
            filed = color == "HB"                 # filed fact in a forecast column (e.g. guidance): blue, no fill
            if filed:
                color = BLUE
            c = ws[f"{p.col}{r}"]
            c.value = val
            c.number_format = fmt
            c.font = font(color=color, bold=bold, italic=sub, size=8 if sub else 9)
            c.alignment = Alignment(horizontal="right")
            if (color == BLUE and not p.actual and not filed) or is_in:   # yellow = forecast assumption
                c.fill = F_INPUT
            if color == PURPLE:
                c.fill = F_PURP
            if top_border:
                c.border = Border(top=THIN)
        # no cell comments / source notes by design
        if outline:
            ws.row_dimensions[r].outlineLevel = outline
        return r

    def ref(self, key, p, absolute_row=False):
        return f"{p.col}{self.R[key]}"

    def x(self, key, p):                      # cross-sheet ref
        return f"'{self.name}'!{p.col}{self.R[key]}"


def scen(sheet, key_active, p):
    """DAN-style selector: OFFSET from the Bull row by MATCH(Scenario)."""
    bull = sheet.R[key_active] + 1
    return f"=OFFSET({p.col}{bull},MATCH(Scenario,ScenarioList,0)-1,0)"


def scen_block(sh, key, label, hist_fn, fy_fn, seeds, fmt=PCT, note=None, indent=1, active_outline=0):
    """Active row + Bull/Base/Bear input rows.  seeds: dict label->(bull,base,bear)."""
    if key not in sh.R:
        sh.reserve(key)
        for s in ("bull", "base", "bear"):
            sh.reserve(f"{key}_{s}")

    def active(p):
        if p.actual:
            return hist_fn(p)
        if p.kind == "FY":
            return fy_fn(p)
        return (scen(sh, key, p), BLACK)
    sh.line(key, label, active, fmt=fmt, indent=indent, bold=False, outline=active_outline)
    for i, s in enumerate(("Bull", "Base", "Bear")):
        def inp(p, i=i):
            if p.actual or p.kind == "FY":
                return None
            v = seeds.get(p.label)
            return (v[i] if v else None, BLUE)
        sh.line(f"{key}_{s.lower()}", s, inp, fmt=fmt, indent=indent + 2, outline=1)


# --------------------------------------------------------------------------- Summary (Stage-1 stub)
def build_summary(wb, cfg):
    ws = wb.create_sheet("Summary")
    ws.sheet_view.showGridLines = False
    ws.column_dimensions["A"].width = 2; ws.column_dimensions["B"].width = 34
    ws["B1"] = f"{cfg.COMPANY} ({cfg.TICKER})"; ws["B1"].font = font(bold=True, size=12)
    ws["B2"] = "Summary"; ws["B2"].font = font(bold=True, size=10)
    ws["B4"] = "SCENARIO CONTROL"; ws["B4"].font = font(bold=True, color=NAVY, size=10)
    ws["B6"] = "Active scenario (select)"; ws["B6"].font = font(bold=True)
    ws["D6"] = "Base"; ws["D6"].font = font(color=BLUE, bold=True); ws["D6"].fill = F_INPUT
    ws["D6"].alignment = Alignment(horizontal="center")
    ws["F5"] = "Scenario list"; ws["F5"].font = font(italic=True)
    for i, s in enumerate(("Bull", "Base", "Bear")):
        ws.cell(6 + i, 6, s).font = font()
    dv = DataValidation(type="list", formula1="=$F$6:$F$8", allow_blank=False)
    ws.add_data_validation(dv); dv.add("D6")
    wb.defined_names["Scenario"] = DefinedName("Scenario", attr_text="Summary!$D$6")
    wb.defined_names["ScenarioList"] = DefinedName("ScenarioList", attr_text="Summary!$F$6:$F$8")
    ws["B10"] = "LEGEND"; ws["B10"].font = font(bold=True, color=NAVY, size=10)
    leg = [("Blue text / yellow fill", "Hardcoded input or scenario lever - edit these", BLUE, F_INPUT),
           ("Black text", "Formula - do not edit", BLACK, None),
           ("Green text", "Link to another tab", GREEN, None),
           ("Purple text / lilac fill", "FactSet Input - enter manually", PURPLE, F_PURP)]
    for i, (a, b, col, fill) in enumerate(leg):
        c = ws.cell(11 + i, 2, a); c.font = font(color=col, bold=True)
        if fill: c.fill = fill
        ws.cell(11 + i, 4, b).font = font()
    return ws


# --------------------------------------------------------------------------- Revenue Build
def build_revenue(wb, cfg, tl):
    """Segment build. mode 'growth' = Bull/Base/Bear YoY growth (no disclosed volume);
    mode 'pxvol' = volume x price/mix (only when the company discloses segment volume)."""
    sh = Sheet(wb, "Revenue Build", cfg, tl, "Revenue Build")
    BK = cfg.BACKUP_SHEET
    blank = getattr(cfg, "BLANK_FORECAST_INPUTS", False)

    def bk(p, row):
        return tl.bkref(BK, p.label, row)

    def py_ref(p, key, bk_row=None):
        pp, lab = tl.py(p)
        if pp:
            return f"{pp.col}{sh.R[key]}"
        return tl.bkref(BK, lab, bk_row) if bk_row else None

    def fysum(key):
        def f(p):
            qs = tl.quarters(p)
            return (f"=SUM({qs[0].col}{sh.R[key]}:{qs[3].col}{sh.R[key]})", BLACK)
        return f

    def yoy(key, bk_row=None):
        def f(p):
            prior = py_ref(p, key, bk_row)
            if prior is None:
                return ('=""', BLACK)
            c = f"{p.col}{sh.R[key]}"
            return (f'=IFERROR(IF(AND(ISNUMBER({c}),ISNUMBER({prior})),{c}/{prior}-1,""),"")', BLACK)
        return f

    def seeds_for(d):
        return {} if blank else d

    regions = cfg.SEGMENTS
    keys = [s["key"] for s in regions]
    seg_mode = {s["key"]: s["mode"] for s in regions}

    sbcfg = getattr(cfg, "SIDE_BUILD", None)
    if sbcfg:
        import sidebuild
        sidebuild.reserve(sh, cfg)

    # ---------------- reserve layout
    sh.section(getattr(cfg, "SEGMENT_TITLE", "NET SALES BY REGION"))
    for seg in regions:
        k = seg["key"]
        sh.sub(seg["name"])
        drivers = {"growth": ["g"], "pxvol": ["vol", "px"], "mix": []}[seg["mode"]]
        for d in drivers:
            sh.reserve(f"{k}_{d}")
            for s in ("bull", "base", "bear"):
                sh.reserve(f"{k}_{d}_{s}")
        ov = seg.get("overlay")
        if ov:
            for d in ("pen", "can"):
                sh.reserve(f"{k}_{d}")
                for s in ("bull", "base", "bear"):
                    sh.reserve(f"{k}_{d}_{s}")
            sh.reserve(f"{k}_base")
            sh.reserve(f"{k}_inc")
        sh.reserve(f"{k}_ns")
        sh.reserve(f"{k}_yoy")
        sh.reserve(f"{k}_mix")
        sh.blank()
    sh.section("TOTAL NET SALES")
    for kk in ("t_ns", "t_g", "t_inc", "t_intl", "t_intl_g"):
        if kk == "t_inc" and not any(s.get("overlay") for s in regions):
            continue
        sh.reserve(kk)
    sh.blank()
    xc = getattr(cfg, "XCHECK", None)
    if xc:
        sh.section(xc["title"])
        for kk in ("x_oth", "x_oth_g", "x_oth_g_bull", "x_oth_g_base", "x_oth_g_bear", "x_adj",
                   "x_cases", "x_cases_g", "x_cases_g_bull", "x_cases_g_base", "x_cases_g_bear",
                   "x_nspc", "x_nspc_g"):
            sh.reserve(kk)
        sh.blank()
    sh.section("CONSENSUS BRIDGE")
    for kk in ("c_ns", "c_diff", "c_pct"):
        sh.reserve(kk)

    # ---------------- segments
    for seg in regions:
        k, brow, ov = seg["key"], seg["backup_row"], seg.get("overlay")
        base_key = f"{k}_base" if ov else f"{k}_ns"     # the series organic growth compounds on
        ns_key = f"{k}_ns"

        if seg["mode"] == "mix":
            pass
        elif seg["mode"] == "growth":
            g = yoy(base_key, brow)
            scen_block(sh, f"{k}_g", "Organic growth YoY" if ov else "Net sales growth YoY", g, g,
                       seeds_for(seg["seeds"]), indent=1)
        else:
            vh = seg["vol_hist"]
            def vol_hist(p, vh=vh):
                v = vh.get(p.label)
                return (v, BLUE) if v is not None else ('=""', BLACK)
            def px_hist(p, k=k, brow=brow, base_key=base_key):
                v, gg = f"{p.col}{sh.R[k+'_vol']}", yoy(base_key, brow)(p)[0][1:]
                return (f'=IFERROR((1+{gg})/(1+{v})-1,"")', BLACK)
            def vol_fy(p, k=k, brow=brow, base_key=base_key):
                qs = tl.quarters(p)
                num = "+".join(f"{q.col}{sh.R[k+'_vol']}*{py_ref(q, base_key, brow)}" for q in qs)
                den = "+".join(f"{py_ref(q, base_key, brow)}" for q in qs)
                return (f'=IFERROR(({num})/({den}),"")', BLACK)
            scen_block(sh, f"{k}_vol", "Volume growth YoY", vol_hist, vol_fy,
                       seeds_for({l: d["vol"] for l, d in seg["seeds"].items()}))
            scen_block(sh, f"{k}_px", "Price / mix YoY", px_hist, px_hist,
                       seeds_for({l: d["px"] for l, d in seg["seeds"].items()}))

        if ov:
            none = lambda p: None
            scen_block(sh, f"{k}_pen", ov["pen_label"], none, none, seeds_for(ov["pen"]),
                       indent=2, active_outline=1)
            scen_block(sh, f"{k}_can", ov["can_label"], none, none, seeds_for(ov["can"]),
                       indent=2, active_outline=1)

        def organic(p, k=k, brow=brow, base_key=base_key):
            if p.kind == "FY":
                return fysum(base_key)(p)
            if p.actual:
                return (f"={bk(p, brow)}", GREEN)
            prior = py_ref(p, base_key, brow)
            if seg_mode[k] == "mix":
                return (f"={p.col}{sh.R['sb_total']}*{p.col}{sh.R[k+'_mix']}", BLACK)
            if seg_mode[k] == "growth":
                return (f"={prior}*(1+{p.col}{sh.R[k+'_g']})", BLACK)
            return (f"={prior}*(1+{p.col}{sh.R[k+'_vol']})*(1+{p.col}{sh.R[k+'_px']})", BLACK)

        if ov:
            sh.line(f"{k}_base", "Organic net sales", organic, indent=1)

            def inc(p, k=k):
                if p.actual:
                    return None
                if p.kind == "FY":
                    return fysum(f"{k}_inc")(p)
                b, pe, c = (f"{p.col}{sh.R[k+x]}" for x in ("_base", "_pen", "_can"))
                return (f"={b}*{pe}*(1-{c})", BLACK)
            sh.line(f"{k}_inc", ov["inc_label"], inc, indent=1)

            def ns(p, k=k):
                if p.kind == "FY":
                    return fysum(f"{k}_ns")(p)
                if p.actual:
                    return (f"={p.col}{sh.R[k+'_base']}", BLACK)
                return (f"={p.col}{sh.R[k+'_base']}+{p.col}{sh.R[k+'_inc']}", BLACK)
            sh.line(ns_key, f"Net sales - {seg['name']}", ns, bold=True, top_border=True)
        else:
            sh.line(ns_key, f"Net sales - {seg['name']}", organic, bold=True)
        sh.line(f"{k}_yoy", "YoY growth", yoy(ns_key, brow), fmt=PCT, indent=1)
        def mixf(p, k=k):
            calc = (f'=IFERROR({p.col}{sh.R[k+"_ns"]}/{p.col}{sh.R["t_ns"]},"")', BLACK)
            if seg_mode[k] != "mix" or p.actual or p.kind == "FY":
                return calc
            if blank:
                return (None, BLUE)
            last4 = [q for q in tl.P if q.actual and q.kind == "Q"][-4:]
            return ("=AVERAGE(" + ",".join(f"{q.col}{sh.R[k+'_mix']}" for q in last4) + ")", "IN")
        sh.line(f"{k}_mix", "% of total net sales" if seg_mode[k] != "mix" else
                "% of total net sales (mix assumption: last-4-quarter average)", mixf, fmt=PCT, indent=1)

    # ---------------- totals
    sh.line("t_ns", "Total net sales", lambda p:
            ("=" + "+".join(f"{p.col}{sh.R[k+'_ns']}" for k in keys), BLACK), bold=True, top_border=True)
    sh.line("t_g", "YoY growth", yoy("t_ns", cfg.BACKUP_ROWS["net_sales"]), fmt=PCT, indent=1)
    if sbcfg:
        sidebuild.write(sh, cfg, tl, dict(seeds_for=seeds_for, py_ref=py_ref, yoy=yoy, fysum=fysum, bk=bk))
    ov_keys = [s["key"] for s in regions if s.get("overlay")]
    if ov_keys:
        lab = getattr(cfg, "OVERLAY_TOTAL_LABEL", "Total incremental revenue")
        sh.line("t_inc", lab, lambda p: None if p.actual else
                ("=" + "+".join(f"{p.col}{sh.R[k+'_inc']}" for k in ov_keys), BLACK), indent=1)
    us = cfg.DOMESTIC_KEY
    sh.line("t_intl", "International net sales", lambda p:
            (f'={p.col}{sh.R["t_ns"]}-{p.col}{sh.R[us+"_ns"]}', BLACK), indent=1)
    sh.line("t_intl_g", "International YoY growth", yoy("t_intl", cfg.BACKUP_ROWS["intl"]), fmt=PCT, indent=2)

    def chk(p):
        if not p.actual:
            return None
        ref = bk(p, cfg.BACKUP_ROWS["net_sales"])
        return (f"=ROUND({p.col}{sh.R['t_ns']}-{ref},2)", BLACK) if ref else None


    # ---------------- company-level volume x price cross-check (disclosed data only)
    if xc:
        def grow_line(key, data, drv):
            def f(p):
                if p.kind == "FY":
                    return fysum(key)(p)
                if p.actual:
                    v = data.get(p.label)
                    return (v, BLUE) if v is not None else None
                prior = py_ref(p, key)
                return (f"={prior}*(1+{p.col}{sh.R[drv]})", BLACK)
            return f

        sh.line("x_oth", xc["other_label"], grow_line("x_oth", xc["other_hist"], "x_oth_g"), indent=0,
                comment=xc["source"])
        g = yoy("x_oth")
        scen_block(sh, "x_oth_g", "YoY growth", g, g, seeds_for(xc["other_seeds"]), indent=1)
        sh.line("x_adj", xc["adj_label"], lambda p:
                (f'=IF(ISNUMBER({p.col}{sh.R["x_oth"]}),{p.col}{sh.R["t_ns"]}-{p.col}{sh.R["x_oth"]},"")', BLACK),
                bold=True)
        sh.line("x_cases", xc["vol_label"], grow_line("x_cases", xc["vol_hist"], "x_cases_g"), bold=True,
                fmt='#,##0.0_);(#,##0.0);"-"_)', comment=xc["source"])
        g = yoy("x_cases")
        scen_block(sh, "x_cases_g", "Volume growth YoY", g, g, seeds_for(xc["vol_seeds"]), indent=1)
        sh.line("x_nspc", xc["price_label"], lambda p:
                (f'=IFERROR({p.col}{sh.R["x_adj"]}/{p.col}{sh.R["x_cases"]},"")', BLACK), fmt=DOL, bold=True,
)
        sh.line("x_nspc_g", "Price / mix YoY", yoy("x_nspc"), fmt=PCT, indent=1)

        def xchk(p):
            v = xc["price_reported"].get(p.label)
            if v is None or not p.actual:
                return None
            return (f"=ROUND({p.col}{sh.R['x_nspc']}-{v},2)", BLACK)


    # ---------------- consensus
    sh.line("c_ns", "Consensus net sales", lambda p: None if p.actual else ("FactSet Input", PURPLE))
    sh.line("c_diff", "Mine vs. consensus ($)", lambda p: None if p.actual else
            (f'=IF(ISNUMBER({p.col}{sh.R["c_ns"]}),{p.col}{sh.R["t_ns"]}-{p.col}{sh.R["c_ns"]},"")', BLACK))
    sh.line("c_pct", "Mine vs. consensus (%)", lambda p: None if p.actual else
            (f'=IF(ISNUMBER({p.col}{sh.R["c_ns"]}),{p.col}{sh.R["t_ns"]}/{p.col}{sh.R["c_ns"]}-1,"")', BLACK),
            fmt=PCT)
    for r in range(9, sh.row + 1):
        sh.ws.row_dimensions[r].height = 12.5
    sh.ws.sheet_properties.outlinePr.summaryBelow = False
    return sh


# --------------------------------------------------------------------------- P&L
def build_pnl(wb, cfg, tl, rb, ss=None):
    sh = Sheet(wb, "P&L", cfg, tl, "Income Statement")
    BK, B = cfg.BACKUP_SHEET, cfg.BACKUP_ROWS

    def bk(p, row, neg=False):
        r = tl.bkref(BK, p.label, row)
        return (f"=-{r}" if neg else f"={r}") if r else None

    def fysum(key):
        def f(p):
            qs = tl.quarters(p)
            return (f"=SUM({qs[0].col}{sh.R[key]}:{qs[3].col}{sh.R[key]})", BLACK)
        return f

    sh.section("INCOME STATEMENT")
    split = getattr(cfg, "GM_SPLIT", None)
    keys = (["sales"] + (["sales_a", "sales_b"] if split else []) + ["cogs", "gp"] +
            (["gp_a", "gp_b"] if split else []) + [None, "dist", "sell", "sbc", "oga", "opex", "oi", None,
            "da", "ebitda", None, "int", "pti", "tax", "ni", None, "shares", "eps"])
    for k in keys:
        if k is None:
            sh.blank()
        else:
            sh.reserve(k)
    sh.blank()
    sh.section("RATIOS & DRIVERS")
    for k in ["r_g"] + (["gm"] if split else []):
        sh.reserve(k)
    driver_keys = (["gm_a", "gm_b"] if split else ["gm"]) + ["dist_p", "sell_p", "sbc_p", "oga_p"]
    for k in driver_keys:
        sh.reserve(k)
        for s in ("bull", "base", "bear"):
            sh.reserve(f"{k}_{s}")
    for k in ["opex_p", "om", "da_p", "ebitda_m", "int_note", "tax_r", "nm", "eps_g"]:
        sh.reserve(k)
    sh.blank()
    sh.section("CONSENSUS COMPARISON")
    for k in ["c_gm", "c_gm_bps", "c_eps", "c_eps_pct"]:
        sh.reserve(k)


    def r(k, p):
        return f"{p.col}{sh.R[k]}"

    # --- lines
    sh.line("sales", "Net sales", lambda p: (f"='Revenue Build'!{p.col}{rb.R['t_ns']}", GREEN), bold=True)

    if split:
        A, Bb = split["a"], split["b"]
        sh.line("sales_a", A["sales_label"], lambda p:
                (f"='Revenue Build'!{p.col}{rb.R[A['rb_key']]}", GREEN), indent=1, sub=True)
        sh.line("sales_b", Bb["sales_label"], lambda p:
                (f"='Revenue Build'!{p.col}{rb.R[Bb['rb_key']]}", GREEN), indent=1, sub=True)

    def gp(p):
        if p.kind == "FY":
            return fysum("gp")(p)
        if p.actual:
            return (bk(p, B["gp"]), GREEN)
        if split:
            return (f"={r('gp_a',p)}+{r('gp_b',p)}", BLACK)
        return (f"={r('sales',p)}*{r('gm',p)}", BLACK)
    sh.line("cogs", "Cost of sales", lambda p: (f"={r('sales',p)}-{r('gp',p)}", BLACK))
    sh.line("gp", "Gross profit", gp, bold=True, top_border=True)
    if split:
        def gp_b(p):
            hist = Bb["gp_hist"]
            if p.actual:
                if p.kind == "FY":
                    qs = tl.quarters(p)
                    if all(q.label in hist for q in qs):
                        return fysum("gp_b")(p)
                    v = hist.get(p.label)
                    return (v, BLUE) if v is not None else None
                v = hist.get(p.label)
                return (v, BLUE) if v is not None else None
            if p.kind == "FY":
                return fysum("gp_b")(p)
            return (f"={r('sales_b',p)}*{r('gm_b',p)}", BLACK)

        def gp_a(p):
            if p.actual:
                return (f'=IF(ISNUMBER({r("gp_b",p)}),{r("gp",p)}-{r("gp_b",p)},"")', BLACK)
            if p.kind == "FY":
                return fysum("gp_a")(p)
            return (f"={r('sales_a',p)}*{r('gm_a',p)}", BLACK)
        sh.line("gp_a", A["gp_label"], gp_a, indent=1, sub=True)
        sh.line("gp_b", Bb["gp_label"], gp_b, indent=1, sub=True)

    def opex_line(key, drv, brow):
        def f(p):
            if p.kind == "FY":
                return fysum(key)(p)
            if p.actual:
                return (bk(p, brow, neg=True), GREEN)
            return (f"={r('sales',p)}*{r(drv,p)}", BLACK)
        return f
    sh.line("dist", "Distribution costs", opex_line("dist", "dist_p", B["dist"]), indent=1)
    sh.line("sell", "Selling expenses", opex_line("sell", "sell_p", B["sell"]), indent=1)
    sh.line("sbc", "Stock-based compensation", opex_line("sbc", "sbc_p", B["sbc"]), indent=1)
    sh.line("oga", "Other G&A", opex_line("oga", "oga_p", B["oga"]), indent=1,
            note="Hist = BAM tab (costs shown positive here; BAM tab shows negative)")
    sh.line("opex", "Total operating expenses", lambda p:
            (f"=SUM({r('dist',p)}:{r('oga',p)})", BLACK), top_border=True)
    sh.line("oi", "Operating income", lambda p: (f"={r('gp',p)}-{r('opex',p)}", BLACK), bold=True)

    def da(p):
        if p.kind == "FY":
            return fysum("da")(p)
        if p.actual:
            return (bk(p, B["da"], neg=True), GREEN)
        if ss is not None:
            return (f"='{ss.name}'!{p.col}{ss.R['da']}", GREEN)
        return (f"={r('sales',p)}*{r('da_p',p)}", BLACK)
    sh.line("da", "D&A", da, indent=1, note="Stage 2: links to PP&E schedule in Supporting Schedules")
    sh.line("ebitda", "EBITDA", lambda p: (f"={r('oi',p)}+{r('da',p)}", BLACK), bold=True)

    def intr(p):
        if p.kind == "FY":
            return fysum("int")(p)
        if p.actual:
            return (bk(p, B["int"]), GREEN)
        if ss is not None:
            return (f"='{ss.name}'!{p.col}{ss.R['int']}", GREEN)
        if p.kind == "FYA":
            pp, _ = tl.py(p)
            return (f"={r('int',pp)}", BLACK)
        return (f"={r('int',tl.prev_q(p))}", BLACK)
    sh.line("int", "Interest & other income, net", intr,
            note="Stage 1 placeholder = prior period; Stage 2 links to interest schedule (cash x yield)")
    sh.line("pti", "Pretax income", lambda p: (f"={r('oi',p)}+{r('int',p)}", BLACK), bold=True, top_border=True)

    def tax(p):
        if p.kind == "FY":
            return fysum("tax")(p)
        if p.actual:
            return (bk(p, B["tax"], neg=True), GREEN)
        return (f"={r('pti',p)}*{r('tax_r',p)}", BLACK)
    sh.line("tax", "Income tax expense", tax, indent=1)
    sh.line("ni", "Net income", lambda p: (f"={r('pti',p)}-{r('tax',p)}", BLACK), bold=True, top_border=True,
            note=f"Basis matches BAM tab ({cfg.BASIS})")

    def shares(p):
        if p.kind == "FY":
            qs = tl.quarters(p)
            return (f"=AVERAGE({qs[0].col}{sh.R['shares']}:{qs[3].col}{sh.R['shares']})", BLACK)
        if p.actual:
            return (bk(p, B["shares"]), GREEN)
        if ss is not None:
            return (f"='{ss.name}'!{p.col}{ss.R['sh_dil']}", GREEN)
        if p.kind == "FYA":
            return (f"={r('shares',tl.py(p)[0])}", BLACK)
        return (f"={r('shares',tl.prev_q(p))}", BLACK)
    sh.line("shares", "Diluted shares (mm)", shares,
            note="Stage 1 placeholder = prior period; Stage 2 links to share/buyback schedule")
    sh.line("eps", "Diluted EPS", lambda p: (f"=IFERROR({r('ni',p)}/{r('shares',p)},\"\")", BLACK),
            fmt=EPS, bold=True)

    # --- ratios
    def growth(key):
        def f(p):
            pp, _ = tl.py(p)
            if not pp:
                return None
            return (f'=IFERROR({r(key,p)}/{r(key,pp)}-1,"")', BLACK)
        return f
    sh.line("r_g", "Net sales growth YoY", growth("sales"), fmt=PCT)

    def ratio(num):
        return lambda p: (f'=IFERROR({r(num,p)}/{r("sales",p)},"")', BLACK)

    if split:
        sh.line("gm", "Gross margin %", ratio("gp"), fmt=PCT, bold=True)

    def seg_ratio(num, den):
        return lambda p: (f'=IFERROR({r(num,p)}/{r(den,p)},"")', BLACK)
    labels = {"gm": ("Gross margin %", "gp"), "dist_p": ("Distribution % of sales", "dist"),
              "sell_p": ("Selling % of sales", "sell"), "sbc_p": ("SBC % of sales", "sbc"),
              "oga_p": ("Other G&A % of sales", "oga")}
    if split:
        labels["gm_a"] = (A["gm_label"], None)
        labels["gm_b"] = (Bb["gm_label"], None)
    for k in driver_keys:
        lab, num = labels[k]
        note = None
        fn = ratio(num) if num else seg_ratio("gp_a" if k == "gm_a" else "gp_b",
                                              "sales_a" if k == "gm_a" else "sales_b")
        scen_block(sh, k, lab, fn, fn, {} if getattr(cfg, "BLANK_FORECAST_INPUTS", False) else cfg.MARGIN_SEEDS[k], note=note, indent=0)
    sh.line("opex_p", "Total opex % of sales", ratio("opex"), fmt=PCT)
    sh.line("om", "Operating margin", ratio("oi"), fmt=PCT, bold=True)

    def single_input(key, num_fn, seed, denom="sales"):
        def f(p):
            if p.actual or p.kind == "FY":
                return num_fn(p)
            return (None if getattr(cfg, "BLANK_FORECAST_INPUTS", False) else seed, BLUE)
        return f
    sh.line("da_p", "D&A % of sales", ratio("da"), fmt=PCT)
    sh.line("ebitda_m", "EBITDA margin", ratio("ebitda"), fmt=PCT)
    sh.line("int_note", "Interest & other % of sales", ratio("int"), fmt=PCT)
    sh.line("tax_r", "Effective tax rate", single_input("tax_r", lambda p:
            (f'=IFERROR({r("tax",p)}/{r("pti",p)},"")', BLACK), cfg.TAX_SEED), fmt=PCT, note=cfg.TAX_NOTE)
    sh.line("nm", "Net margin", ratio("ni"), fmt=PCT)
    sh.line("eps_g", "EPS growth YoY", growth("eps"), fmt=PCT)

    # --- consensus
    est = lambda f: (lambda p: None if p.actual else f(p))
    sh.line("c_gm", "Consensus gross margin %", est(lambda p: ("FactSet Input", PURPLE)), fmt=PCT)
    sh.line("c_gm_bps", "Mine vs. consensus GM (bps)", est(lambda p:
            (f'=IF(ISNUMBER({r("c_gm",p)}),({r("gm",p)}-{r("c_gm",p)})*10000,"")', BLACK)), fmt=BPS)
    sh.line("c_eps", "Consensus EPS", est(lambda p: ("FactSet Input", PURPLE)), fmt=EPS)
    sh.line("c_eps_pct", "Mine vs. consensus EPS (%)", est(lambda p:
            (f'=IF(ISNUMBER({r("c_eps",p)}),{r("eps",p)}/{r("c_eps",p)}-1,"")', BLACK)), fmt=PCT)

    # --- checks
    def chk(key, brow, neg):
        def f(p):
            if not p.actual or p.kind == "FY":
                return None
            ref = tl.bkref(BK, p.label, brow)
            return (f"=ROUND({r(key,p)}{'+' if neg else '-'}{ref},2)", BLACK)
        return f

    for rr in range(9, sh.row + 1):
        sh.ws.row_dimensions[rr].height = 12.5
    sh.ws.sheet_properties.outlinePr.summaryBelow = False
    return sh


def stub(wb, name, cfg, text):
    ws = wb.create_sheet(name)
    ws.sheet_view.showGridLines = False
    ws["B1"] = f"{cfg.COMPANY} ({cfg.TICKER})"; ws["B1"].font = font(bold=True, size=12)
    ws["B2"] = name; ws["B2"].font = font(bold=True, size=10)


# --------------------------------------------------------------------------- main
def main(cfg_path, bam_path, out_path, scen_values=None):
    spec = importlib.util.spec_from_file_location("cfg", cfg_path)
    cfg = importlib.util.module_from_spec(spec); spec.loader.exec_module(cfg)
    if globals().get("FALLBACK") and hasattr(cfg, "VAL"):
        cfg.VAL["fallback"] = FALLBACK
    wb = openpyxl.load_workbook(bam_path)
    for n in list(wb.sheetnames):
        if n != cfg.BACKUP_SHEET:
            del wb[n]
    for n in list(wb.defined_names.keys()):
        del wb.defined_names[n]
    bws = wb[cfg.BACKUP_SHEET]
    backup_cols = dict(getattr(cfg, "BACKUP_COLS", {}))
    for c in ([] if backup_cols else range(1, bws.max_column + 1)):
        v = bws.cell(cfg.BACKUP_HEADER_ROW, c).value
        if isinstance(v, str):
            backup_cols[v.strip()] = CL(c)
    periods = build_periods(cfg)
    tl = Timeline(periods, backup_cols)
    build_summary(wb, cfg)
    bmod = importlib.import_module(cfg.BUILDER) if getattr(cfg, "BUILDER", None) else None
    rb = (bmod.build_revenue if bmod else build_revenue)(wb, cfg, tl)
    import stage2
    ss = Sheet(wb, "Supporting Schedules", cfg, tl, "Supporting Schedules")
    bs = Sheet(wb, "Balance Sheet", cfg, tl, "Balance Sheet")
    cf = Sheet(wb, "Cash Flow Statement", cfg, tl, "Cash Flow Statement")
    ctx = stage2.Ctx(cfg, tl, rb, None, ss, bs, cf)
    stage2.reserve(ctx)
    pl = (bmod.build_pnl if bmod else build_pnl)(wb, cfg, tl, rb, ss=ss)
    ctx.pl = pl
    stage2.build(ctx)
    for sh in (rb, pl, ss, bs, cf):
        for rr in range(9, sh.row + 2):
            sh.ws.row_dimensions[rr].height = 12.5
        sh.ws.sheet_properties.outlinePr.summaryBelow = False
        sh.ws.sheet_properties.outlinePr.summaryRight = True
        for p in tl.P:
            if p.kind == "Q":
                sh.ws.column_dimensions[p.col].outlineLevel = 1
    import stage3
    wb.create_sheet("Valuation")
    v = stage3.build_valuation(wb, cfg, tl, rb, pl, ss, bs, cf, scen_values)
    stage3.build_summary(wb, cfg, tl, rb, pl, ss, bs, cf, v)
    fy = f"FY-{cfg.VAL['ntm_fy']}"
    extract = {"rev": ("P&L", f"{tl.by_label[fy].col}{pl.R['sales']}")}
    for k, n in (("pe_cur", "pe_cur"), ("m", "m"), ("eps", "eps_ntm"), ("ps_g", "ps_g"), ("ps_m", "ps_m"), ("ps_dcf", "ps_dcf"), ("ps_pe", "ps_pe")):
        extract[k] = ("Valuation", v.N[n])
    from openpyxl.comments import Comment as _C
    G = getattr(cfg, "GUIDANCE", None)
    if G and getattr(cfg, "KEEP_COMMENTS", False):
        for shx, keys in ((rb, ("g_ns", "g_org")), (pl, ("g_eps_lo", "g_eps_hi") + tuple(x[0] for x in G.get("pl_extra", [])))):
            for k in keys:
                if k in shx.R:
                    cc = shx.ws[f"{tl.by_label['FY-2026'].col}{shx.R[k]}"]
                    cc.comment = _C(G["src"], "Note"); cc.comment.width, cc.comment.height = 260, 60
    if cfg.VAL["split"]["value"] == 1:
        for n in ("Valuation", "Summary"):
            for row in wb[n].iter_rows():
                for cc in row:
                    if isinstance(cc.value, str) and not cc.value.startswith("="):
                        cc.value = (cc.value.replace(" (pre-split)", "").replace(", split-adjusted", "")
                                    .replace(" (split-adj.)", "").replace("My diluted EPS", "My adjusted diluted EPS"))
    for n in ("Valuation", "Summary"):          # blank-input template: show 0 instead of #DIV/0! until inputs are filled
        for row in wb[n].iter_rows():
            for cc in row:
                f_ = cc.value
                if isinstance(f_, str) and f_.startswith("=") and "/" in f_ and not f_.upper().startswith("=IFERROR(") \
                        and "_FV(" not in f_:
                    cc.value = f"=IFERROR({f_[1:]},0)"
    order = ["Summary", "Revenue Build", "P&L", "Balance Sheet", "Cash Flow Statement",
             "Valuation", "Supporting Schedules", cfg.BACKUP_SHEET]
    wb._sheets = [wb[n] for n in order]
    wb.active = 0
    if not getattr(cfg, "KEEP_COMMENTS", False):      # house rule: no cell comments; sources go in the delivery message
        for ws in wb:
            for row in ws.iter_rows():
                for cc in row:
                    if cc.comment:
                        cc.comment = None
    wb.calculation.fullCalcOnLoad = True               # Excel calculates everything when the file opens
    wb.save(out_path)
    print("saved", out_path)
    return extract


if __name__ == "__main__":
    main(*sys.argv[1:4])
