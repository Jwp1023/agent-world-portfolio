"""Stage 3: Valuation tab (market data, WACC, DCF with Gordon growth + exit multiple, sensitivities, P/E,
comps, scenario price targets, football field) and the full Summary tab."""
import datetime
from openpyxl.styles import Alignment, Border, Side
from openpyxl.comments import Comment
from openpyxl.chart import BarChart, Reference
from openpyxl.utils import get_column_letter as CL
from engine import (font, BLUE, BLACK, GREEN, PURPLE, WHITE, NAVY, F_HDR, F_SEC, F_INPUT, F_PURP,
                    NUM, PCT, EPS, DOL)

MULT = '0.0"x"'
BPS = '#,##0" bps";(#,##0" bps");"-"'
DATEF = "mm/dd/yyyy"
THIN = Side(style="thin", color="808080")


class V:
    """Free-form sheet writer with named cells."""

    def __init__(self, ws, cfg):
        self.ws, self.cfg, self.N = ws, cfg, {}

    def put(self, cell, value, fmt=None, color=BLACK, bold=False, fill=None, italic=False, name=None, size=9,
            align=None):
        c = self.ws[cell]
        c.value = value
        c.font = font(color=color, bold=bold, italic=italic, size=size)
        if fmt:
            c.number_format = fmt
        if fill is False:
            c.fill = F_INPUT.__class__()
        elif fill is not None:
            c.fill = fill
        elif color == BLUE:
            c.fill = F_INPUT
        elif color == PURPLE:
            c.fill = F_PURP
        if align:
            c.alignment = Alignment(horizontal=align)
        if name:
            self.N[name] = cell
        return c

    def inp_formula(self, cell, value, fmt, name=None):          # formula-based assumption (black on yellow)
        return self.put(cell, value, fmt, BLACK, fill=F_INPUT, name=name)

    def section(self, row, text, c1=2, c2=20):
        self.ws.cell(row, c1, text).font = font(bold=True, color=NAVY, size=10)
        for c in range(c1, c2 + 1):
            self.ws.cell(row, c).fill = F_SEC

    def note(self, cell, text):
        self.ws[cell].comment = Comment(text, "Note")
        self.ws[cell].comment.width, self.ws[cell].comment.height = 320, 90

    def ref(self, name, absolute=True):
        c = self.N[name]
        if not absolute:
            return c
        col = "".join(ch for ch in c if ch.isalpha())
        row = "".join(ch for ch in c if ch.isdigit())
        return f"${col}${row}"


def X(sh, key, label, tl):
    p = tl.by_label[label]
    return f"'{sh.name}'!{p.col}{sh.R[key]}"


# --------------------------------------------------------------------------- Valuation
def build_valuation(wb, cfg, tl, rb, pl, ss, bs, cf, scen_values=None):
    ws = wb["Valuation"]
    ws.sheet_view.showGridLines = False
    v = V(ws, cfg)
    for col, w in {"A": 2, "B": 42, "C": 13, "D": 13, "E": 13, "F": 13, "G": 13, "H": 13, "I": 13, "J": 13,
                   "K": 12, "L": 12, "M": 12, "N": 12, "O": 12, "P": 12, "Q": 12, "R": 12, "S": 12}.items():
        ws.column_dimensions[col].width = w
    v.put("B1", f"{cfg.COMPANY} ({cfg.TICKER})", bold=True, size=12)
    v.put("B2", "Valuation", bold=True, size=10)
    v.put("B3", "$ in millions, except per-share data", italic=True)
    v.put("B4", '="Scenario: "&Scenario', bold=True, color="C00000")
    LA = cfg.LAST_ACTUAL_LABEL
    VC = cfg.VAL
    fy = lambda y: f"FY-{y}"

    # ---------------- MARKET DATA & SHARE BASIS
    r = 6
    v.section(r, "MARKET DATA & SHARE BASIS", 2, 7)
    r += 1
    for c, t in zip("CDE", ("Used", "Live (Stocks)", "Manual")):
        v.put(f"{c}{r}", t, bold=True, align="center")
    r += 1
    v.put(f"B{r}", "Ticker (select cell D, then Data > Stocks)")
    v.put(f"D{r}", cfg.TICKER, bold=True, align="center", name="tkr")
    r += 1
    mk = VC["market"]
    for key, label, field, fmt in (("px", "Current share price ($)", "Price", DOL),
                                   ("hi52", "52-week high ($)", "52 week high", DOL),
                                   ("lo52", "52-week low ($)", "52 week low", DOL),
                                   ("beta_raw", "Beta (raw)", "Beta", "0.00")):
        v.put(f"B{r}", label)
        v.put(f"D{r}", f'=IFERROR(_FV({v.ref("tkr")},"{field}"),"")', fmt)
        man = mk[key]
        v.put(f"E{r}", man["value"], fmt, BLUE)
        v.note(f"E{r}", man["note"])
        v.put(f"C{r}", f'=IF(ISNUMBER(D{r}),D{r},E{r})', fmt, bold=(key == "px"), name=key)
        r += 1
    v.put(f"B{r}", "Valuation date")
    v.inp_formula(f"C{r}", "=TODAY()", DATEF, name="vdate")
    r += 1
    v.put(f"B{r}", "Share split factor since last reported share count")
    v.put(f"C{r}", VC["split"]["value"], "0.0", BLUE, name="split")
    v.note(f"C{r}", VC["split"]["note"])
    r += 1
    v.put(f"B{r}", f"Diluted shares, last reported ({LA}, mm)")
    v.put(f"C{r}", f"={X(ss, 'sh_dil', LA, tl)}", NUM, GREEN, name="sh_rep")
    r += 1
    v.put(f"B{r}", "Diluted shares, split-adjusted (mm)")
    v.put(f"C{r}", f"={v.ref('sh_rep')}*{v.ref('split')}", NUM, name="sh")
    r += 1
    v.put(f"B{r}", "Market capitalization")
    v.put(f"C{r}", f"={v.ref('px')}*{v.ref('sh')}", NUM, name="mcap")
    r += 1
    v.put(f"B{r}", f"(+) Cash & investments ({LA})")
    v.put(f"C{r}", f"={X(bs, 'cash', LA, tl)}" + (f"+{X(bs, 'invest', LA, tl)}" if 'invest' in bs.R else ""), NUM, GREEN, name="cashinv")
    r += 1
    v.put(f"B{r}", f"(-) Debt ({LA})")
    v.put(f"C{r}", f"={X(bs, 'debt', LA, tl)}", NUM, GREEN, name="debt")
    r += 1
    v.put(f"B{r}", "Net cash / (net debt)")
    v.put(f"C{r}", f"={v.ref('cashinv')}-{v.ref('debt')}", NUM, name="netcash")
    r += 1
    v.put(f"B{r}", "Enterprise value", bold=True)
    v.put(f"C{r}", f"={v.ref('mcap')}-{v.ref('netcash')}", NUM, bold=True, name="ev")
    r += 2

    # ---------------- PRICE TARGET SUMMARY (selected scenario) — filled after DCF/P&E cells exist
    pt_row = r
    v.section(r, "PRICE TARGET  (selected scenario)", 2, 7)
    r += 9

    # ---------------- WACC
    v.section(r, "WEIGHTED AVERAGE COST OF CAPITAL", 2, 7)
    r += 1
    w = VC["wacc"]
    v.put(f"B{r}", "Risk-free rate (10-year US Treasury)")
    v.put(f"C{r}", w["rf"]["value"], PCT, BLUE, name="rf"); v.note(f"C{r}", w["rf"]["note"]); r += 1
    v.put(f"B{r}", "Beta (raw)")
    v.put(f"C{r}", f"={v.ref('beta_raw')}", "0.00", name="b_raw"); r += 1
    v.put(f"B{r}", "Beta (adjusted: 0.67 x raw + 0.33)")
    v.put(f"C{r}", f"=0.67*{v.ref('b_raw')}+0.33", "0.00", name="b_adj")
    v.note(f"C{r}", "Blume-adjusted beta (Bloomberg convention).")
    r += 1
    v.put(f"B{r}", "Equity risk premium")
    v.put(f"C{r}", w["erp"]["value"], PCT, BLUE, name="erp"); v.note(f"C{r}", w["erp"]["note"]); r += 1
    v.put(f"B{r}", "Cost of equity", bold=True)
    v.put(f"C{r}", f"={v.ref('rf')}+{v.ref('b_adj')}*{v.ref('erp')}", PCT, bold=True, name="ke"); r += 1
    v.put(f"B{r}", "Pre-tax cost of debt")
    v.put(f"C{r}", w["kd"]["value"], PCT, BLUE, name="kd"); v.note(f"C{r}", w["kd"]["note"]); r += 1
    v.put(f"B{r}", f"Tax rate ({fy(VC['ntm_fy'])}E effective)")
    v.put(f"C{r}", f"={X(pl, 'tax_r', fy(VC['ntm_fy']), tl)}", PCT, GREEN, name="tax"); r += 1
    v.put(f"B{r}", "After-tax cost of debt")
    v.put(f"C{r}", f"=N({v.ref('kd')})*(1-{v.ref('tax')})", PCT, name="kd_at"); r += 1
    v.put(f"B{r}", "Equity / total capital")
    v.put(f"C{r}", f"={v.ref('mcap')}/({v.ref('mcap')}+{v.ref('debt')})", PCT, name="we"); r += 1
    v.put(f"B{r}", "Debt / total capital")
    v.put(f"C{r}", f"=1-{v.ref('we')}", PCT, name="wd"); r += 1
    v.put(f"B{r}", "WACC", bold=True)
    v.put(f"C{r}", f"={v.ref('we')}*{v.ref('ke')}+{v.ref('wd')}*{v.ref('kd_at')}", PCT, bold=True, name="wacc")
    r += 2

    # ---------------- DCF
    v.section(r, "DISCOUNTED CASH FLOW  (unlevered free cash flow)", 2, 7)
    r += 1
    years = VC["dcf_years"]
    cols = [CL(3 + i) for i in range(len(years))]
    v.put(f"B{r}", "Fiscal year", bold=True)
    for c, y in zip(cols, years):
        v.put(f"{c}{r}", f"{fy(y)}E", bold=True, align="center")
    r += 1
    rows = {}

    def drow(key, label, fn, fmt=NUM, bold=False, color=BLACK):
        nonlocal r
        v.put(f"B{r}", label, bold=bold)
        for c, y in zip(cols, years):
            val = fn(c, y)
            v.put(f"{c}{r}", val, fmt, color, bold=bold)
        rows[key] = r
        r += 1

    drow("end", "Period end", lambda c, y: f"=DATE({y},12,31)", DATEF)
    drow("rev", "Net sales", lambda c, y: f"={X(pl, 'sales', fy(y), tl)}", color=GREEN)
    drow("ebitda", "EBITDA", lambda c, y: f"={X(pl, 'ebitda', fy(y), tl)}", color=GREEN)
    drow("ebit", "EBIT (operating income)", lambda c, y: f"={X(pl, 'oi', fy(y), tl)}", color=GREEN)
    drow("taxes", "(-) Taxes on EBIT", lambda c, y: f"={c}{rows['ebit']}*{X(pl, 'tax_r', fy(y), tl)}")
    drow("nopat", "NOPAT", lambda c, y: f"={c}{rows['ebit']}-{c}{rows['taxes']}", bold=True)
    drow("da", "(+) D&A", lambda c, y: f"={X(pl, 'da', fy(y), tl)}", color=GREEN)
    drow("capex", "(-) Capital expenditures", lambda c, y: f"={X(ss, 'capex', fy(y), tl)}", color=GREEN)
    drow("dnwc", "(-) Increase in net working capital", lambda c, y: f"={X(ss, 'd_nwc', fy(y), tl)}", color=GREEN)
    drow("ufcf", "Unlevered free cash flow", lambda c, y:
         f"={c}{rows['nopat']}+{c}{rows['da']}-{c}{rows['capex']}-{c}{rows['dnwc']}", bold=True)
    drow("frac", "Share of year after valuation date", lambda c, y:
         f"=MAX(0,MIN(1,({c}{rows['end']}-{v.ref('vdate')})/365))", PCT)
    drow("ufcf_v", "UFCF received after valuation date", lambda c, y: f"={c}{rows['ufcf']}*{c}{rows['frac']}")
    drow("t", "Years from valuation date", lambda c, y: f"=MAX(0,({c}{rows['end']}-{v.ref('vdate')})/365)", "0.00")
    drow("df", "Discount factor", lambda c, y: f"=1/(1+{v.ref('wacc')})^{c}{rows['t']}", "0.000")
    drow("pv", "PV of UFCF", lambda c, y: f"={c}{rows['ufcf_v']}*{c}{rows['df']}", bold=True)
    c0, cN = cols[0], cols[-1]
    rng = lambda k: f"${c0}${rows[k]}:${cN}${rows[k]}"
    last = lambda k: f"${cN}${rows[k]}"
    r += 1
    v.put(f"B{r}", "Sum of PV of UFCF"); v.put(f"C{r}", f"=SUM({rng('pv')})", NUM, name="sum_pv"); r += 2

    # Gordon growth
    v.put(f"B{r}", "Perpetuity growth (Gordon growth) method", bold=True)
    v.put(f"E{r}", "Exit multiple method", bold=True); r += 1
    g0 = r
    v.put(f"B{r}", "Terminal growth rate")
    v.put(f"C{r}", VC["g"]["value"], PCT, BLUE, name="g"); v.note(f"C{r}", VC["g"]["note"])
    fb = VC.get("fallback", {})
    v.put(f"E{r - 1}", f"Consensus {fy(VC['ntm_fy'])}E EBITDA")
    v.put(f"F{r - 1}", "FactSet Input", NUM, PURPLE, name="c_ebitda")
    v.put(f"E{r}", f"Exit EV / EBITDA multiple")
    m_fb = fb.get("m")
    v.inp_formula(f"F{r}", (f"=IFERROR({v.ref('ev')}/{v.ref('c_ebitda')},{m_fb:.2f})" if m_fb else
                            f"={v.ref('ev')}/{X(pl, 'ebitda', fy(VC['ntm_fy']), tl)}"), MULT, name="m")
    v.note(f"F{r}", "Current EV / consensus NTM EBITDA (FactSet), held constant.")
    r += 1
    v.put(f"B{r}", "Terminal value")
    v.put(f"C{r}", f"={last('ufcf')}*(1+{v.ref('g')})/({v.ref('wacc')}-{v.ref('g')})", NUM, name="tv_g")
    v.put(f"E{r}", "Terminal value")
    v.put(f"F{r}", f"={last('ebitda')}*{v.ref('m')}", NUM, name="tv_m"); r += 1
    v.put(f"B{r}", "PV of terminal value")
    v.put(f"C{r}", f"={v.ref('tv_g')}*{last('df')}", NUM, name="pvtv_g")
    v.put(f"E{r}", "PV of terminal value")
    v.put(f"F{r}", f"={v.ref('tv_m')}*{last('df')}", NUM, name="pvtv_m"); r += 1
    v.put(f"B{r}", "Enterprise value")
    v.put(f"C{r}", f"={v.ref('sum_pv')}+{v.ref('pvtv_g')}", NUM, name="ev_g")
    v.put(f"E{r}", "Enterprise value")
    v.put(f"F{r}", f"={v.ref('sum_pv')}+{v.ref('pvtv_m')}", NUM, name="ev_m"); r += 1
    v.put(f"B{r}", "(+) Net cash")
    v.put(f"C{r}", f"={v.ref('netcash')}", NUM); v.put(f"E{r}", "(+) Net cash")
    v.put(f"F{r}", f"={v.ref('netcash')}", NUM); r += 1
    v.put(f"B{r}", "Equity value")
    v.put(f"C{r}", f"={v.ref('ev_g')}+{v.ref('netcash')}", NUM, name="eq_g")
    v.put(f"E{r}", "Equity value")
    v.put(f"F{r}", f"={v.ref('ev_m')}+{v.ref('netcash')}", NUM, name="eq_m"); r += 1
    v.put(f"B{r}", "Implied value per share ($)", bold=True)
    v.put(f"C{r}", f"={v.ref('eq_g')}/{v.ref('sh')}", DOL, bold=True, name="ps_g")
    v.put(f"E{r}", "Implied value per share ($)", bold=True)
    v.put(f"F{r}", f"={v.ref('eq_m')}/{v.ref('sh')}", DOL, bold=True, name="ps_m"); r += 1
    v.put(f"B{r}", "Terminal value % of EV")
    v.put(f"C{r}", f"={v.ref('pvtv_g')}/{v.ref('ev_g')}", PCT)
    v.put(f"E{r}", "Terminal value % of EV")
    v.put(f"F{r}", f"={v.ref('pvtv_m')}/{v.ref('ev_m')}", PCT); r += 1
    v.put(f"B{r}", "Implied exit EV / EBITDA")
    v.put(f"C{r}", f"={v.ref('tv_g')}/{last('ebitda')}", MULT)
    v.put(f"E{r}", "Implied perpetuity growth")
    v.put(f"F{r}", f"=({v.ref('tv_m')}*{v.ref('wacc')}-{last('ufcf')})/({v.ref('tv_m')}+{last('ufcf')})", PCT)
    r += 2
    v.put(f"B{r}", "Weight on perpetuity growth method")
    v.put(f"C{r}", VC["w_ggm"], PCT, BLUE, name="w_g"); r += 1
    v.put(f"B{r}", "Blended DCF value per share ($)", bold=True)
    v.put(f"C{r}", f"={v.ref('w_g')}*{v.ref('ps_g')}+(1-{v.ref('w_g')})*{v.ref('ps_m')}", DOL, bold=True,
          name="ps_dcf")
    r += 2

    # ---------------- SENSITIVITIES
    v.section(r, "SENSITIVITY ANALYSIS  (value per share, $)", 2, 14)
    r += 1
    pv_expr = lambda wc: f"SUMPRODUCT({rng('ufcf_v')},(1+{wc})^(-{rng('t')}))"

    def table(r0, c0i, title, col_hdr_label, col_vals, tv_fn, col_fmt):
        v.put(f"{CL(c0i)}{r0}", title, bold=True)
        v.put(f"{CL(c0i)}{r0 + 1}", f"WACC \\ {col_hdr_label}", italic=True)
        for j, cv in enumerate(col_vals):
            v.put(f"{CL(c0i + 1 + j)}{r0 + 1}", cv, col_fmt, bold=True, align="center")
        cells = []
        for i, dw in enumerate((-0.01, -0.005, 0, 0.005, 0.01)):
            rr = r0 + 2 + i
            v.put(f"{CL(c0i)}{rr}", f"={v.ref('wacc')}+{dw}", PCT, bold=True)
            for j in range(len(col_vals)):
                wc = f"${CL(c0i)}{rr}"
                hc = f"{CL(c0i + 1 + j)}${r0 + 1}"
                f = (f"=IFERROR(({pv_expr(wc)}+({tv_fn(wc, hc)})*(1+{wc})^(-{last('t')})+{v.ref('netcash')})"
                     f"/{v.ref('sh')},\"\")")
                cell = f"{CL(c0i + 1 + j)}{rr}"
                v.put(cell, f, DOL, bold=(i == 2 and j == 2))
                cells.append(cell)
        return f"{CL(c0i + 1)}{r0 + 2}:{CL(c0i + len(col_vals))}{r0 + 6}"

    g_hdr = [f"={v.ref('g')}+{d}" for d in (-0.01, -0.005, 0, 0.005, 0.01)]
    m_hdr = [f"={v.ref('m')}+{d}" for d in (-4, -2, 0, 2, 4)]
    sens_g = table(r, 2, "Perpetuity growth method", "growth", g_hdr,
                   lambda wc, hc: f"{last('ufcf')}*(1+{hc})/({wc}-{hc})", PCT)
    sens_m = table(r, 9, "Exit multiple method", "multiple", m_hdr,
                   lambda wc, hc: f"{last('ebitda')}*{hc}", MULT)
    v.N["sens_g"], v.N["sens_m"] = sens_g, sens_m
    r += 9

    # ---------------- P/E
    v.section(r, "P/E MULTIPLE  (cross-check)", 2, 7)
    r += 1
    nf, hf = fy(VC["ntm_fy"]), fy(VC["ntm_fy"] + 1)
    v.put(f"B{r}", f"{nf}E diluted EPS, split-adjusted (next 12 months)")
    v.put(f"C{r}", f"={X(pl, 'eps', nf, tl)}/{v.ref('split')}", EPS, name="eps_ntm"); r += 1
    v.put(f"B{r}", "Consensus next-12-month EPS, split-adjusted")
    v.put(f"C{r}", "FactSet Input", EPS, PURPLE, name="c_eps"); r += 1
    v.put(f"B{r}", "Current P/E on my next-12-month EPS")
    v.put(f"C{r}", f"={v.ref('px')}/{v.ref('eps_ntm')}", MULT, name="pe_cur"); r += 1
    v.put(f"B{r}", "Target P/E")
    pe_fb = VC.get("fallback", {}).get("pe")
    v.inp_formula(f"C{r}", (f"=IFERROR({v.ref('px')}/{v.ref('c_eps')},{pe_fb:.2f})" if pe_fb else
                            f"={v.ref('pe_cur')}"), MULT, name="pe_tgt")
    v.note(f"C{r}", "Current price / consensus NTM EPS (FactSet), held constant.")
    r += 1
    v.put(f"B{r}", "5-year average forward P/E")
    v.put(f"C{r}", "FactSet Input", MULT, PURPLE, name="pe_5y"); r += 1
    v.put(f"B{r}", f"{hf}E diluted EPS, split-adjusted (EPS at 12-month horizon)")
    v.put(f"C{r}", f"={X(pl, 'eps', hf, tl)}/{v.ref('split')}", EPS, name="eps_fwd"); r += 1
    v.put(f"B{r}", "P/E implied value per share ($)", bold=True)
    v.put(f"C{r}", f"={v.ref('pe_tgt')}*{v.ref('eps_fwd')}", DOL, bold=True, name="ps_pe")
    r += 2

    # ---------------- COMPS
    v.section(r, "COMPARABLE COMPANIES  (purple = pull from FactSet; select each ticker, then Data > Stocks)", 2, 19)
    r += 1
    hdr = ["Company", "Ticker", "Price ($)", "Market cap", "Net debt", "Enterprise value", "LTM sales",
           "NTM sales", "Sales growth", "LTM EBITDA", "NTM EBITDA", "LTM EBITDA margin", "NTM EBITDA margin",
           "Margin trend", "NTM EPS ($)", "EV / NTM sales", "EV / NTM EBITDA", "NTM P/E"]
    for j, h in enumerate(hdr):
        c = ws.cell(r, 2 + j, h)
        c.font = font(bold=True, color=WHITE); c.fill = F_HDR
        c.alignment = Alignment(horizontal="center", wrap_text=True)
    ws.row_dimensions[r].height = 26
    r += 1
    comp_rows = []
    for name, tkr, is_self in VC["comps"]:
        rr = r
        cell = lambda j: f"{CL(2 + j)}{rr}"
        v.put(cell(0), name, bold=is_self)
        v.put(cell(1), tkr, align="center", bold=is_self)
        v.put(cell(2), f'=IFERROR(_FV({cell(1)},"Price"),"")', DOL)
        v.put(cell(3), f'=IFERROR(_FV({cell(1)},"Market cap")/1000000,"")', NUM)
        for j in (4, 6, 7, 9, 10, 14):
            v.put(cell(j), "FactSet Input", NUM if j != 14 else EPS, PURPLE)
        L = lambda j: f"{CL(2 + j)}{rr}"
        v.put(cell(5), f'=IFERROR({L(3)}+{L(4)},"")', NUM)
        v.put(cell(8), f'=IFERROR({L(7)}/{L(6)}-1,"")', PCT)
        v.put(cell(11), f'=IFERROR({L(9)}/{L(6)},"")', PCT)
        v.put(cell(12), f'=IFERROR({L(10)}/{L(7)},"")', PCT)
        v.put(cell(13), f'=IFERROR(({L(12)}-{L(11)})*10000,"")', BPS)
        v.put(cell(15), f'=IFERROR({L(5)}/{L(7)},"")', MULT)
        v.put(cell(16), f'=IFERROR({L(5)}/{L(10)},"")', MULT)
        v.put(cell(17), f'=IFERROR({L(2)}/{L(14)},"")', MULT)
        if not is_self:
            comp_rows.append(rr)
        r += 1
    p0, p1 = comp_rows[0], comp_rows[-1]
    r += 1
    stat_cols = [8, 11, 12, 13, 15, 16, 17]
    for lab, fn in (("High", "MAX"), ("Low", "MIN"), ("Mean", "AVERAGE"), ("Median", "MEDIAN")):
        v.put(f"B{r}", f"Peer {lab.lower()}", bold=(lab == "Median"))
        for j in stat_cols:
            colL = CL(2 + j)
            fmt = PCT if j in (8, 11, 12) else (BPS if j == 13 else MULT)
            v.put(f"{colL}{r}", f'=IFERROR({fn}({colL}{p0}:{colL}{p1}),"")', fmt, bold=(lab == "Median"))
        if lab == "Median":
            v.N["med_row"] = r
        r += 1
    r += 1
    pe_col, ev_col = CL(2 + 17), CL(2 + 16)
    pe_rng, ev_rng = f"${pe_col}${p0}:${pe_col}${p1}", f"${ev_col}${p0}:${ev_col}${p1}"
    nebitda = X(pl, "ebitda", nf, tl)
    v.put(f"B{r}", "Implied value per share - peer median NTM P/E ($)")
    v.put(f"C{r}", f'=IFERROR(MEDIAN({pe_rng})*{v.ref("eps_ntm")},"")', DOL, name="ps_cpe"); r += 1
    v.put(f"B{r}", "Implied value per share - peer median EV / NTM EBITDA ($)")
    v.put(f"C{r}", f'=IFERROR((MEDIAN({ev_rng})*{nebitda}+{v.ref("netcash")})/{v.ref("sh")},"")', DOL,
          name="ps_cev")
    r += 2

    # ---------------- SCENARIO PRICE TARGETS (hardcoded)
    v.section(r, "SCENARIO PRICE TARGETS  (hardcoded - re-run each scenario and paste values after changing inputs)",
              2, 10)
    r += 1
    sh_hdr = ["Scenario", "Probability", f"{nf}E net sales", f"{nf}E EPS (split-adj.)", "DCF - perpetuity",
              "DCF - exit multiple", "DCF - blended (PT)", "P/E method", "Upside / (downside)"]
    for j, h in enumerate(sh_hdr):
        c = ws.cell(r, 2 + j, h); c.font = font(bold=True, color=WHITE); c.fill = F_HDR
        c.alignment = Alignment(horizontal="center", wrap_text=True)
    ws.row_dimensions[r].height = 26
    r += 1
    scen_rows = {}
    for s, prob in zip(("Bull", "Base", "Bear"), VC["probs"]):
        vals = (scen_values or {}).get(s, {})
        v.put(f"B{r}", s, bold=True)
        v.put(f"C{r}", prob, PCT, BLUE)
        for j, k, fmt in ((3, "rev", NUM), (4, "eps", EPS), (5, "ps_g", DOL), (6, "ps_m", DOL), (7, "ps_dcf", DOL),
                          (8, "ps_pe", DOL)):
            val = vals.get(k)
            c = v.put(f"{CL(1 + j)}{r}", round(val, 4) if isinstance(val, float) else val, fmt, BLUE, fill=False)
            c.fill = F_INPUT.__class__()          # hardcoded output: blue text, no yellow fill
        v.put(f"J{r}", f'=IFERROR(H{r}/{v.ref("px")}-1,"")', PCT)
        scen_rows[s] = r
        r += 1
    rb_, rbase, rbear = scen_rows["Bull"], scen_rows["Base"], scen_rows["Bear"]
    v.put(f"B{r}", "Probability-weighted price target ($)", bold=True)
    v.put(f"H{r}", f"=SUMPRODUCT(C{rb_}:C{rbear},H{rb_}:H{rbear})", DOL, bold=True, name="pt_w")
    v.put(f"J{r}", f'=IFERROR(H{r}/{v.ref("px")}-1,"")', PCT, bold=True); r += 1
    v.put(f"B{r}", "Upside / downside skew (bull upside / bear downside)")
    v.put(f"H{r}", f'=IF(OR(H{rb_}<={v.ref("px")},H{rbear}>={v.ref("px")}),"n/a",'
                   f'(H{rb_}-{v.ref("px")})/({v.ref("px")}-H{rbear}))', '0.0"x"', name="skew", align="right")
    r += 1
    v.put(f"B{r}", "Probabilities sum to")
    v.put(f"C{r}", f"=SUM(C{rb_}:C{rbear})", PCT)
    v.N.update({"sc_bull": rb_, "sc_base": rbase, "sc_bear": rbear})
    r += 2

    # ---------------- FOOTBALL FIELD
    v.section(r, "FOOTBALL FIELD  (value per share, $)", 2, 10)
    r += 1
    for j, h in enumerate(["Method", "Low", "High", "Range"]):
        c = ws.cell(r, 2 + j, h); c.font = font(bold=True, color=WHITE); c.fill = F_HDR
    r += 1
    ff0 = r
    ff = [("52-week trading range", f"={v.ref('lo52')}", f"={v.ref('hi52')}"),
          ("DCF - perpetuity growth (sensitivity range)", f"=MIN({sens_g})", f"=MAX({sens_g})"),
          ("DCF - exit multiple (sensitivity range)", f"=MIN({sens_m})", f"=MAX({sens_m})"),
          ("P/E method (target P/E +/- 2.0x)", f"=({v.ref('pe_tgt')}-2)*{v.ref('eps_fwd')}",
           f"=({v.ref('pe_tgt')}+2)*{v.ref('eps_fwd')}"),
          ("Comps - NTM P/E (peer 25th-75th pct.)", f'=IFERROR(QUARTILE({pe_rng},1)*{v.ref("eps_ntm")},"")',
           f'=IFERROR(QUARTILE({pe_rng},3)*{v.ref("eps_ntm")},"")'),
          ("Comps - EV / NTM EBITDA (peer 25th-75th pct.)",
           f'=IFERROR((QUARTILE({ev_rng},1)*{nebitda}+{v.ref("netcash")})/{v.ref("sh")},"")',
           f'=IFERROR((QUARTILE({ev_rng},3)*{nebitda}+{v.ref("netcash")})/{v.ref("sh")},"")'),
          ("Scenario price targets (bear - bull)", f"=H{rbear}", f"=H{rb_}")]
    for lab, lo, hi in ff:
        v.put(f"B{r}", lab)
        v.put(f"C{r}", lo, DOL); v.put(f"D{r}", hi, DOL)
        v.put(f"E{r}", f'=IFERROR(D{r}-C{r},"")', DOL)
        r += 1
    ff1 = r - 1
    v.put(f"B{r}", "Current share price ($)", italic=True)
    v.put(f"C{r}", f"={v.ref('px')}", DOL, italic=True)
    chart = BarChart()
    chart.type, chart.grouping, chart.overlap = "bar", "stacked", 100
    chart.title = "Valuation football field ($ / share)"
    data = Reference(ws, min_col=3, max_col=3, min_row=ff0, max_row=ff1)
    data2 = Reference(ws, min_col=5, max_col=5, min_row=ff0, max_row=ff1)
    cats = Reference(ws, min_col=2, min_row=ff0, max_row=ff1)
    chart.add_data(data, titles_from_data=False)
    chart.add_data(data2, titles_from_data=False)
    chart.set_categories(cats)
    s0, s1 = chart.series
    s0.graphicalProperties.noFill = True
    s0.graphicalProperties.line.noFill = True
    s1.graphicalProperties.solidFill = "1F3864"
    chart.legend = None
    chart.roundedCorners = False
    chart.x_axis.delete = False
    chart.y_axis.delete = False
    chart.y_axis.majorGridlines = None
    chart.x_axis.scaling.orientation = "maxMin"
    chart.title.overlay = False
    chart.height, chart.width = 8, 18
    ws.add_chart(chart, f"G{ff0 - 1}")

    # ---------------- PRICE TARGET summary block (top)
    rr = pt_row + 1
    for lab, val, fmt, nm, bold in (
            ("DCF - perpetuity growth ($)", f"={v.ref('ps_g')}", DOL, None, False),
            ("DCF - exit multiple ($)", f"={v.ref('ps_m')}", DOL, None, False),
            ("Price target - blended DCF ($)", f"={v.ref('ps_dcf')}", DOL, "pt", True),
            ("Upside / (downside) to current price", f"={v.ref('ps_dcf')}/{v.ref('px')}-1", PCT, "up", True),
            ("P/E cross-check ($)", f"={v.ref('ps_pe')}", DOL, None, False),
            ("Comps cross-check - peer median P/E ($)", f"={v.ref('ps_cpe')}", DOL, None, False),
            ("Probability-weighted price target ($)", f"={v.ref('pt_w')}", DOL, None, False)):
        v.put(f"B{rr}", lab, bold=bold)
        v.put(f"C{rr}", val, fmt, bold=bold, name=nm)
        rr += 1
    v.put(f"E{pt_row + 1}", "Horizon: 12 months", italic=True)
    ws.freeze_panes = "C6"
    return v


# --------------------------------------------------------------------------- Summary
def build_summary(wb, cfg, tl, rb, pl, ss, bs, cf, v):
    ws = wb["Summary"]
    S = V(ws, cfg)
    for col, w in {"B": 40, "C": 12, "D": 12, "E": 12, "F": 12, "G": 12, "H": 12, "I": 12, "J": 12, "K": 30}.items():
        ws.column_dimensions[col].width = w
    VR = lambda n: f"Valuation!{v.ref(n)}"
    VC = cfg.VAL
    # legend moves to the right of the scenario control
    for r in range(10, 16):
        for c in range(2, 5):
            ws.cell(r, c).value = None
            ws.cell(r, c).fill = F_INPUT.__class__()
    S.put("H4", "LEGEND", bold=True, color=NAVY, size=10)
    for i, (a, b, col, fill) in enumerate((("Blue / yellow", "Input or assumption", BLUE, F_INPUT),
                                           ("Black / yellow", "Formula-based assumption", BLACK, F_INPUT),
                                           ("Black", "Formula", BLACK, None), ("Green", "Link to another tab", GREEN, None),
                                           ("Purple", "FactSet Input", PURPLE, F_PURP))):
        c = S.put(f"H{5 + i}", a, color=col, bold=True, fill=fill if fill else F_INPUT.__class__())
        S.put(f"I{5 + i}", b)
    r = 11
    S.section(r, "INVESTMENT SUMMARY", 2, 6); r += 1
    items = [("Ticker", cfg.TICKER, None, BLACK), ("Current share price ($)", f"={VR('px')}", DOL, GREEN),
             ("Valuation date", f"={VR('vdate')}", DATEF, GREEN),
             ("Recommendation (Long / Short)", None, None, BLUE),
             ("Price target - blended DCF, selected scenario ($)", f"={VR('pt')}", DOL, GREEN),
             ("Upside / (downside)", f"={VR('up')}", PCT, GREEN),
             ("Probability-weighted price target ($)", f"={VR('pt_w')}", DOL, GREEN),
             ("Upside / downside skew", f"={VR('skew')}", '0.0"x"', GREEN), ("Horizon", "12 months", None, BLACK)]
    for lab, val, fmt, col in items:
        S.put(f"B{r}", lab, bold=lab.startswith("Price target"))
        S.put(f"C{r}", val, fmt, col, bold=lab.startswith("Price target"), align="right")
        r += 1
    r += 1
    S.section(r, "SCENARIO PRICE TARGETS", 2, 6); r += 1
    for j, h in enumerate(["Scenario", "Probability", "Price target", "Upside", f"FY-{VC['ntm_fy']}E EPS"]):
        c = ws.cell(r, 2 + j, h); c.font = font(bold=True, color=WHITE); c.fill = F_HDR
    r += 1
    for s in ("Bull", "Base", "Bear"):
        sr = v.N[f"sc_{s.lower()}"]
        S.put(f"B{r}", s, bold=True)
        S.put(f"C{r}", f"=Valuation!C{sr}", PCT, GREEN)
        S.put(f"D{r}", f"=Valuation!H{sr}", DOL, GREEN)
        S.put(f"E{r}", f"=Valuation!J{sr}", PCT, GREEN)
        S.put(f"F{r}", f"=Valuation!E{sr}", EPS, GREEN)
        r += 1
    r += 1
    S.section(r, "VALUATION SUMMARY  ($ / share)", 2, 6); r += 1
    for lab, n in (("DCF - perpetuity growth", "ps_g"), ("DCF - exit multiple", "ps_m"),
                   ("DCF - blended", "ps_dcf"), ("P/E method", "ps_pe"),
                   ("Comps - peer median P/E", "ps_cpe"), ("Comps - peer median EV / EBITDA", "ps_cev")):
        S.put(f"B{r}", lab); S.put(f"C{r}", f"={VR(n)}", DOL, GREEN); r += 1
    S.put(f"B{r}", "WACC / terminal growth / exit multiple")
    S.put(f"C{r}", f"={VR('wacc')}", PCT, GREEN); S.put(f"D{r}", f"={VR('g')}", PCT, GREEN)
    S.put(f"E{r}", f"={VR('m')}", MULT, GREEN); r += 2

    # consensus bridge
    yrs = VC["bridge_years"]
    S.section(r, "CONSENSUS BRIDGE  (my estimates vs. Street)", 2, 6); r += 1
    S.put(f"B{r}", "Metric", bold=True)
    for j, y in enumerate(yrs):
        S.put(f"{CL(3 + j)}{r}", f"FY-{y}E", bold=True, align="center")
    r += 1
    for lab, mine, cons, fmt, diff in (
            ("My net sales", (rb, "t_ns"), None, NUM, None), ("Consensus net sales", (rb, "c_ns"), True, NUM, None),
            ("   Variance", None, None, PCT, ("ns", rb, "c_pct")),
            ("My gross margin", (pl, "gm"), None, PCT, None), ("Consensus gross margin", (pl, "c_gm"), True, PCT, None),
            ("   Variance (bps)", None, None, BPS, ("gm", pl, "c_gm_bps")),
            ("My diluted EPS (pre-split)", (pl, "eps"), None, EPS, None),
            ("Consensus EPS", (pl, "c_eps"), True, EPS, None),
            ("   Variance", None, None, PCT, ("eps", pl, "c_eps_pct"))):
        S.put(f"B{r}", lab, italic=lab.startswith("   "))
        for j, y in enumerate(yrs):
            cell = f"{CL(3 + j)}{r}"
            if diff:
                S.put(cell, f"={X(diff[1], diff[2], f'FY-{y}', tl)}", fmt, GREEN, italic=True)
            else:
                sh, k = mine
                S.put(cell, f"={X(sh, k, f'FY-{y}', tl)}", fmt, PURPLE if cons else GREEN,
                      fill=F_PURP if cons else None)
        r += 1
    r += 1

    # output snapshot (annual)
    snap = VC["snapshot_years"]
    S.section(r, "OUTPUT SNAPSHOT", 2, 2 + len(snap)); r += 1
    S.put(f"B{r}", "Fiscal year", bold=True)
    for j, y in enumerate(snap):
        p = tl.by_label[f"FY-{y}"]
        S.put(f"{CL(3 + j)}{r}", f"FY-{y}{'A' if p.actual else 'E'}", bold=True, align="center")
    r += 1
    snap_rows = {}

    def srow(key, lab, fn, fmt, bold=False, italic=False):
        nonlocal r
        S.put(f"B{r}", lab, bold=bold, italic=italic)
        for j, y in enumerate(snap):
            val = fn(y, j)
            if val is not None:
                S.put(f"{CL(3 + j)}{r}", val, fmt, GREEN if str(val).startswith("='") else BLACK, bold=bold,
                      italic=italic)
        snap_rows[key] = r
        r += 1
    F = lambda y: f"FY-{y}"
    srow("rev", "Net sales", lambda y, j: f"={X(pl, 'sales', F(y), tl)}", NUM, bold=True)
    srow("rev_g", "   Growth", lambda y, j: f"={X(pl, 'r_g', F(y), tl)}", PCT, italic=True)
    srow("gm", "Gross margin", lambda y, j: f"={X(pl, 'gm', F(y), tl)}", PCT)
    srow("ebitda", "EBITDA", lambda y, j: f"={X(pl, 'ebitda', F(y), tl)}", NUM, bold=True)
    srow("ebitda_m", "   EBITDA margin", lambda y, j: f"={X(pl, 'ebitda_m', F(y), tl)}", PCT, italic=True)
    srow("om", "Operating margin", lambda y, j: f"={X(pl, 'om', F(y), tl)}", PCT)
    srow("inc", "Incremental operating margin", lambda y, j: None if j == 0 else
         f"=IFERROR(({X(pl, 'oi', F(y), tl)}-{X(pl, 'oi', F(snap[j - 1]), tl)})/"
         f"({X(pl, 'sales', F(y), tl)}-{X(pl, 'sales', F(snap[j - 1]), tl)}),\"\")", PCT)
    srow("eps", "Diluted EPS (pre-split)", lambda y, j: f"={X(pl, 'eps', F(y), tl)}", EPS, bold=True)
    srow("eps_g", "   Growth", lambda y, j: f"={X(pl, 'eps_g', F(y), tl)}", PCT, italic=True)
    srow("fcf", "Free cash flow", lambda y, j: f"={X(cf, 'fcf', F(y), tl)}", NUM, bold=True)
    srow("fcf_m", "   FCF margin", lambda y, j: f"={X(cf, 'fcf_m', F(y), tl)}", PCT, italic=True)
    srow("bb", "Share repurchases", lambda y, j: f"={X(ss, 'bb', F(y), tl)}", NUM)
    srow("nc", "Net cash / (net debt)", lambda y, j:
         f"={X(bs, 'cash', F(y), tl)}" + (f"+{X(bs, 'invest', F(y), tl)}" if 'invest' in bs.R else "") + f"-{X(bs, 'debt', F(y), tl)}", NUM)
    ws.freeze_panes = "A10"
