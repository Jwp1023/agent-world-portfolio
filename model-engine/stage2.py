"""Stage 2: Supporting Schedules, Balance Sheet, Cash Flow Statement.
Layout is reserved first (so every tab can reference every other), then formulas are written."""
from engine import (Sheet, BLUE, BLACK, GREEN, NUM, PCT, EPS, DOL, font, F_INPUT)
from openpyxl.comments import Comment

DAYS_Q, DAYS_Y = 91.25, 365


# --------------------------------------------------------------------------- helpers
class Ctx:
    def __init__(self, cfg, tl, rb, pl, ss, bs, cf):
        self.cfg, self.tl, self.rb, self.pl, self.ss, self.bs, self.cf = cfg, tl, rb, pl, ss, bs, cf
        self.BK = cfg.BACKUP_SHEET

    def x(self, sh, key, p):
        return f"'{sh.name}'!{p.col}{sh.R[key]}"

    def own(self, sh, key, p):
        return f"{p.col}{sh.R[key]}"

    def bk(self, label, row):
        return self.tl.bkref(self.BK, label, row)

    def prior(self, p):
        """Prior balance-sheet period (None -> must use BAM tab)."""
        tl = self.tl
        if p.kind == "Q":
            return tl.prev_q(p), (f"4Q-{str(p.year - 1)[2:]}" if p.q == 1 else None)
        pp = tl.by_label.get(f"FY-{p.year - 1}")
        return pp, f"4Q-{str(p.year - 1)[2:]}"

    def prior_ref(self, sh, key, p, bam_row=None):
        pp, bam_lab = self.prior(p)
        if pp:
            return f"'{sh.name}'!{pp.col}{sh.R[key]}" if sh is not None else None
        return self.bk(bam_lab, bam_row) if bam_row else "0"

    def q4(self, p):
        return self.tl.by_label[f"4Q-{str(p.year)[2:]}"]

    def days(self, p):
        return f"'{self.ss.name}'!{p.col}{self.ss.R['days']}"


def fysum(sh, key):
    def f(p, sh=sh):
        qs = sh.tl.quarters(p)
        return (f"=SUM({qs[0].col}{sh.R[key]}:{qs[3].col}{sh.R[key]})", BLACK)
    return f


def same_q_py(lab, actual_labels):
    if lab.startswith("FY"):
        return f"FY-{int(lab[-4:]) - 1}" if f"FY-{int(lab[-4:]) - 1}" in actual_labels else "FY-2025"
    q, yy = lab.split("Q-")
    for back in (1, 2):
        cand = f"{q}Q-{int(yy) - back:02d}"
        if cand in actual_labels:
            return cand
    return None


# --------------------------------------------------------------------------- reserve layout
def reserve(c):
    cfg, ss, bs, cf = c.cfg, c.ss, c.bs, c.cf
    # Supporting schedules (adjustments first)
    ss.section("NON-GAAP ADJUSTMENTS")
    for k in ("rep_gp", "adj_gp_a", "adj_gp", None, "rep_oi", "adj_gp_b", "adj_opex", "adj_oi", None,
              "rep_ni", "adj_pretax", "adj_oth", "adj_ni", None, "rep_eps", "adj_eps"):
        ss.blank() if k is None else ss.reserve(k)
    ss.blank()
    ss.section("WORKING CAPITAL")
    ss.reserve("days")
    for d in cfg.WC_DRIVERS:
        ss.reserve(d["key"])
    ss.reserve("nwc"); ss.reserve("d_nwc")
    ss.blank()
    ss.section("PP&E AND D&A")
    for k in ("ppe_beg", "capex", "da", "ppe_oth", "ppe_end", None, "capex_p", "da_p"):
        ss.blank() if k is None else ss.reserve(k)
    ss.blank()
    ss.section("DEBT AND INTEREST")
    _dk = (("debt_beg", "debt_net", "debt_end", None, "debt_rate", "int_exp", None, "ieb", "yield", "int_inc")
           if getattr(cfg, "INT_SPLIT", False) else
           ("debt_beg", "debt_net", "debt_end", "debt_rate", None, "ieb", "int", "yield"))
    for k in _dk:
        ss.blank() if k is None else ss.reserve(k)
    if getattr(cfg, "DIVIDENDS", False):
        ss.blank()
        ss.section("DIVIDENDS AND STOCK-BASED COMPENSATION")
        for k in ("dps", "div", "payout", None, "sbc_p", "sbc"):
            ss.blank() if k is None else ss.reserve(k)
    ss.blank()
    ss.section("SHARE COUNT AND BUYBACKS")
    for k in ("fcf", "bb_pct", "bb", "bb_auth", "bb_px", "bb_sh", "sh_iss", "sh_oth", "sh_dil"):
        ss.reserve(k)
    ss.blank()
    ss.section("SHAREHOLDERS' EQUITY")
    for k in ("eq_beg", "eq_ni", "eq_sbc", "eq_iss", "eq_bb") + (("eq_div",) if getattr(cfg, "DIVIDENDS", False)
              else ()) + ("eq_oth", "eq_end"):
        ss.reserve(k)

    # Balance sheet
    bs.section("ASSETS")
    for ln in cfg.BS_LINES:
        if ln.get("header"):
            h = ln["header"]
            bs.blank() if h == "_" else (bs.section(h[1:]) if h.startswith("#") else bs.sub(h))
            continue
        bs.reserve(ln["key"])
    bs.blank()
    bs.reserve("check")

    # Cash flow
    for sec, rows in cfg.CF_SECTIONS:
        cf.section(sec)
        for r in rows:
            if r.get("header"):
                cf.sub(r["header"])
                continue
            cf.reserve(r["key"])
        cf.blank()
    for k in ("fx", "net", "beg", "end", None, "fcf", "fcf_m", "fcf_conv"):
        cf.blank() if k is None else cf.reserve(k)


# --------------------------------------------------------------------------- Supporting Schedules
def write_ss(c):
    cfg, tl, ss, pl, bs, cf = c.cfg, c.tl, c.ss, c.pl, c.bs, c.cf
    D = cfg.S2
    o = lambda k, p: c.own(ss, k, p)
    PL = lambda k, p: c.x(pl, k, p)
    seeds = cfg.S2_SEEDS

    mode = getattr(cfg, "S2_FORECAST", "hist_avg")
    med = set(getattr(cfg, "S2_MEDIAN_KEYS", []))

    def inp(key):
        """Forecast assumption. hist_avg: average of the same quarter in every historical year
        (FY columns: average of historical FYs). blank: empty yellow cell for the user."""
        def f(p):
            if mode == "blank":
                return (None, BLUE)
            if p.kind == "FYA":
                src = [q for q in c.tl.P if q.actual and q.kind == "FY"]
            else:
                src = [q for q in c.tl.P if q.actual and q.kind == "Q" and q.q == p.q]
            fn = "MEDIAN" if key in med else "AVERAGE"
            return (f"=IFERROR({fn}(" + ",".join(f"{q.col}{ss.R[key]}" for q in src) + '),"")', "IN")
        return f

    def hist_or(hist_fn, fc_fn, fy_fn=None):
        def f(p):
            if p.actual:
                return hist_fn(p)
            if p.kind == "FY":
                return fy_fn(p) if fy_fn else None
            return fc_fn(p)
        return f

    def hd(data, scale=1000.0):
        def f(p):
            if p.kind == "FY":
                return None
            v = data.get(p.label)
            return (round(v / scale, 3), BLUE) if v is not None else None
        return f

    # ---- Non-GAAP adjustments: reported (filings) -> adjusted (BAM tab basis = P&L)
    def rep(k, data, adj_keys):
        def f(p):
            if p.kind == "FY":
                return fysum(ss, k)(p)
            if p.actual:
                return hd(data)(p)
            return ("=" + PL({"rep_gp": "gp", "rep_oi": "oi", "rep_ni": "ni"}[k], p)[0:] +
                    "".join(f"-{o(a, p)}" for a in adj_keys), BLACK)
        return f
    ss.line("rep_gp", "Reported gross profit", rep("rep_gp", D["GAAP_GP"], ["adj_gp_a"]))

    def adj(k, hist_formula):
        def f(p):
            if p.kind == "FY":
                return fysum(ss, k)(p)
            if p.actual:
                return (hist_formula(p), BLACK)
            v = seeds.get(k, {}).get(p.label)
            return (v, BLUE)
        return f
    ss.line("adj_gp_a", "Gross profit adjustments", adj("adj_gp_a", lambda p: f"={PL('gp', p)}-{o('rep_gp', p)}"),
            indent=1)
    ss.line("adj_gp", "Adjusted gross profit", lambda p: (f"={PL('gp', p)}", GREEN), bold=True, top_border=True)
    ss.line("rep_oi", "Reported operating income", rep("rep_oi", D["GAAP_OI"], ["adj_gp_b", "adj_opex"]))
    ss.line("adj_gp_b", "Gross profit adjustments", lambda p: (f"={o('adj_gp_a', p)}", BLACK), indent=1)
    ss.line("adj_opex", "Operating expense adjustments",
            adj("adj_opex", lambda p: f"={PL('oi', p)}-{o('rep_oi', p)}-{o('adj_gp_b', p)}"), indent=1)
    ss.line("adj_oi", "Adjusted operating income", lambda p: (f"={PL('oi', p)}", GREEN), bold=True, top_border=True)
    ss.line("rep_ni", "Reported net income", rep("rep_ni", D["GAAP_NI"], ["adj_pretax", "adj_oth"]))
    ss.line("adj_pretax", "Pre-tax operating adjustments",
            lambda p: (f"={o('adj_gp_b', p)}+{o('adj_opex', p)}", BLACK), indent=1)
    ss.line("adj_oth", "Other items & tax effect, net",
            adj("adj_oth", lambda p: f"={PL('ni', p)}-{o('rep_ni', p)}-{o('adj_pretax', p)}"), indent=1)
    ss.line("adj_ni", "Adjusted net income", lambda p: (f"={PL('ni', p)}", GREEN), bold=True, top_border=True)
    ss.line("rep_eps", "Reported diluted EPS", lambda p:
            (f'=IFERROR({o("rep_ni", p)}/{PL("shares", p)},"")', BLACK), fmt=EPS)
    ss.line("adj_eps", "Adjusted diluted EPS", lambda p: (f"={PL('eps', p)}", GREEN), fmt=EPS, bold=True)

    # ---- Working capital
    ss.line("days", "Days in period", lambda p: ("=365/4" if p.kind == "Q" else "=365", BLACK), fmt="0.00")
    for d in cfg.WC_DRIVERS:
        base = "sales" if d["base"] == "sales" else "cogs"

        def hist(p, d=d, base=base):
            bal = c.x(bs, d["bs"], p)
            return (f'=IFERROR({bal}/{PL(base, p)}*{o("days", p)},"")', BLACK)
        ss.line(d["key"], d["label"], hist_or(hist, inp(d["key"]), hist), fmt='0.0')
    def nwc(p):
        plus = "+".join(c.x(bs, k, p) for k in cfg.NWC_ASSETS)
        minus = "-".join(c.x(bs, k, p) for k in cfg.NWC_LIABS)
        return (f"={plus}-{minus}", BLACK)
    ss.line("nwc", "Net operating working capital", nwc, bold=True, top_border=True)

    def dnwc(p):
        if p.kind == "FY":
            pp = c.tl.by_label.get(f"FY-{p.year - 1}")
        else:
            pp, _ = c.prior(p)
        if not pp:
            return None
        return (f"={o('nwc', p)}-{pp.col}{ss.R['nwc']}", BLACK)
    ss.line("d_nwc", "Change in net working capital", dnwc, indent=1)

    # ---- PP&E
    def ppe_beg(p):
        return (f"={c.prior_ref(ss, 'ppe_end', p, cfg.BS_ROW['ppe'])}"
                if c.prior(p)[0] else f"={c.bk(c.prior(p)[1], cfg.BS_ROW['ppe'])}", BLACK)

    def ppe_beg_fy(p):
        return (f"={c.tl.quarters(p)[0].col}{ss.R['ppe_beg']}", BLACK)
    ss.line("ppe_beg", "Beginning PP&E, net", lambda p: ppe_beg_fy(p) if p.kind == "FY" else ppe_beg(p))
    guide = getattr(cfg, "CAPEX_GUIDE", {}) if mode != "blank" else {}
    gv = guide.get("by_period", {})

    def capex(p):
        if p.kind == "FY":
            return fysum(ss, "capex")(p)
        if p.actual:
            return (f"=-{c.x(cf, 'capex', p)}", GREEN)
        if p.label in gv:
            return (gv[p.label], BLUE)
        return (f"={PL('sales', p)}*{o('capex_p', p)}", BLACK)
    ss.line("capex", "Capital expenditures", capex, indent=1)
    ss.line("da", "Depreciation & amortization", lambda p: fysum(ss, "da")(p) if p.kind == "FY" else
            ((f"={PL('da', p)}", GREEN) if p.actual else (f"={PL('sales', p)}*{o('da_p', p)}", BLACK)),
            indent=1)
    ss.line("ppe_oth", "Other (incl. disposals, impairments, FX)", lambda p:
            fysum(ss, "ppe_oth")(p) if p.kind == "FY" else
            ((f"={o('ppe_end', p)}-{o('ppe_beg', p)}-{o('capex', p)}+{o('da', p)}", BLACK) if p.actual else None),
            indent=1)

    def ppe_end(p):
        if p.kind == "FY":
            return (f"={c.q4(p).col}{ss.R['ppe_end']}", BLACK)
        if p.actual:
            return (f"={c.bk(p.label, cfg.BS_ROW['ppe'])}", GREEN)
        return (f"={o('ppe_beg', p)}+{o('capex', p)}-{o('da', p)}+N({o('ppe_oth', p)})", BLACK)
    ss.line("ppe_end", "Ending PP&E, net", ppe_end, bold=True, top_border=True)
    _cr = lambda p: (f'=IFERROR({o("capex", p)}/{PL("sales", p)},"")', BLACK)
    ss.line("capex_p", "Capex % of sales", hist_or(_cr, lambda p: _cr(p) if p.label in gv else inp("capex_p")(p), _cr),
            fmt=PCT)
    ss.line("da_p", "D&A % of sales", hist_or(lambda p: (f'=IFERROR({o("da", p)}/{PL("sales", p)},"")', BLACK),
            inp("da_p"), lambda p: (f'=IFERROR({o("da", p)}/{PL("sales", p)},"")', BLACK)), fmt=PCT)

    # ---- Debt & interest
    drow = cfg.BS_ROW["debt"]

    def debt_beg(p):
        if p.kind == "FY":
            return (f"={c.tl.quarters(p)[0].col}{ss.R['debt_beg']}", BLACK)
        pp, lab = c.prior(p)
        return (f"={pp.col}{ss.R['debt_end']}" if pp else f"=N({c.bk(lab, drow)})", BLACK)
    ss.line("debt_beg", "Beginning debt", debt_beg)
    ss.line("debt_net", "Net borrowings / (repayments)", lambda p: fysum(ss, "debt_net")(p) if p.kind == "FY" else
            ((f"={o('debt_end', p)}-{o('debt_beg', p)}", BLACK) if p.actual else
             ((None if mode == "blank" else seeds.get("debt_net", {}).get(p.label)), BLUE)), indent=1)
    ss.line("debt_end", "Ending debt", lambda p: (f"={c.q4(p).col}{ss.R['debt_end']}", BLACK) if p.kind == "FY" else
            ((f"=N({c.bk(p.label, drow)})", GREEN) if p.actual else
             (f"={o('debt_beg', p)}+N({o('debt_net', p)})", BLACK)), bold=True, top_border=True)
    if not getattr(cfg, "INT_SPLIT", False):
        ss.line("debt_rate", "Interest rate on debt", lambda p: None if (p.actual or p.kind == "FY") else
                (seeds.get("debt_rate", {}).get(p.label), BLUE), fmt=PCT)

    inv_row = cfg.BS_ROW.get("invest")
    has_inv = "invest" in bs.R

    def ieb(p):
        if p.kind == "FY":
            return (f"={c.tl.quarters(p)[0].col}{ss.R['ieb']}", BLACK)
        pp, lab = c.prior(p)
        if pp:
            return (f"={c.x(bs, 'cash', pp)}" + (f"+{c.x(bs, 'invest', pp)}" if has_inv else ""), BLACK)
        return (f"={c.bk(lab, cfg.BS_ROW['cash'])}" + (f"+N({c.bk(lab, inv_row)})" if inv_row else ""), BLACK)

    if getattr(cfg, "INT_SPLIT", False):
        ss.line("debt_rate", "Interest rate on debt (annualized)", hist_or(
            lambda p: (f'=IFERROR({o("int_exp", p)}/{o("debt_beg", p)}*365/{o("days", p)},"")', BLACK),
            inp("debt_rate"), lambda p: (f'=IFERROR({o("int_exp", p)}/{o("debt_beg", p)},"")', BLACK)), fmt=PCT)
        ss.line("int_exp", "Interest expense", lambda p: fysum(ss, "int_exp")(p) if p.kind == "FY" else
                ((f"={PL('int_exp', p)}", GREEN) if p.actual else
                 (f"={o('debt_beg', p)}*N({o('debt_rate', p)})*{o('days', p)}/365", BLACK)), bold=True)
        ss.line("ieb", "Cash, beginning of period", ieb)
        ss.line("yield", "Yield on cash (annualized)", hist_or(
            lambda p: (f'=IFERROR({o("int_inc", p)}/{o("ieb", p)}*365/{o("days", p)},"")', BLACK), inp("yield"),
            lambda p: (f'=IFERROR({o("int_inc", p)}/{o("ieb", p)},"")', BLACK)), fmt=PCT)
        ss.line("int_inc", "Interest income", lambda p: fysum(ss, "int_inc")(p) if p.kind == "FY" else
                ((f"={PL('int_inc', p)}", GREEN) if p.actual else
                 (f"={o('ieb', p)}*N({o('yield', p)})*{o('days', p)}/365", BLACK)), bold=True)
    else:
        ss.line("ieb", "Cash & investments, beginning of period", ieb)

        def intr(p):
            if p.kind == "FY":
                return fysum(ss, "int")(p)
            if p.actual:
                return (f"={PL('int', p)}", GREEN)
            return (f"={o('ieb', p)}*{o('yield', p)}*{o('days', p)}/365-{o('debt_beg', p)}*N({o('debt_rate', p)})*"
                    f"{o('days', p)}/365", BLACK)
        ss.line("int", "Interest & other income, net", intr, bold=True)
        ss.line("yield", "Yield on cash & investments (annualized)", hist_or(
            lambda p: (f'=IFERROR({o("int", p)}/{o("ieb", p)}*365/{o("days", p)},"")', BLACK), inp("yield"),
            lambda p: (f'=IFERROR({o("int", p)}/{o("ieb", p)},"")', BLACK)), fmt=PCT)

    if getattr(cfg, "DIVIDENDS", False):
        ss.line("dps", "Dividends per share ($)", hist_or(
            lambda p: (f'=IFERROR({o("div", p)}/{PL("shares", p)},"")', BLACK), inp("dps"),
            lambda p: (f'=IFERROR({o("div", p)}/{PL("shares", p)},"")', BLACK)), fmt=DOL)
        ss.line("div", "Cash dividends paid", lambda p: fysum(ss, "div")(p) if p.kind == "FY" else
                ((f"=-{c.x(cf, 'div', p)}", GREEN) if p.actual else (f"={o('dps', p)}*{PL('shares', p)}", BLACK)))
        ss.line("payout", "Payout ratio (% of adjusted net income)", lambda p:
                (f'=IFERROR({o("div", p)}/{PL("ni", p)},"")', BLACK), fmt=PCT, indent=1)
        ss.line("sbc_p", "Stock-based compensation % of net sales", hist_or(
            lambda p: (f'=IFERROR({o("sbc", p)}/{PL("sales", p)},"")', BLACK), inp("sbc_p"),
            lambda p: (f'=IFERROR({o("sbc", p)}/{PL("sales", p)},"")', BLACK)), fmt=PCT)
        ss.line("sbc", "Stock-based compensation", lambda p: fysum(ss, "sbc")(p) if p.kind == "FY" else
                ((f"={c.x(cf, 'sbc', p)}", GREEN) if p.actual else (f"={PL('sales', p)}*N({o('sbc_p', p)})", BLACK)))

    # ---- Shares & buybacks
    ss.line("fcf", "Free cash flow", lambda p: (f"={c.x(cf, 'fcf', p)}", GREEN))
    ss.line("bb_pct", "Buybacks % of free cash flow", hist_or(
        lambda p: (f'=IFERROR({o("bb", p)}/{o("fcf", p)},"")', BLACK), inp("bb_pct"),
        lambda p: (f'=IFERROR({o("bb", p)}/{o("fcf", p)},"")', BLACK)), fmt=PCT)
    ss.line("bb", "Share repurchases ($)", lambda p: fysum(ss, "bb")(p) if p.kind == "FY" else
            ((f"=-{c.x(cf, 'repo', p)}", GREEN) if p.actual else
             (f"=MAX(0,{o('fcf', p)}*N({o('bb_pct', p)}))", BLACK)))
    auth = getattr(cfg, "BUYBACK_AUTH", None)

    def bb_auth(p):
        if not auth:
            return None
        if p.label == auth["label"]:
            return (auth["value"], BLUE)
        if p.actual or p.kind == "FY":
            return None
        pp = c.tl.prev_q(p) if p.kind == "Q" else c.tl.by_label[f"FY-{p.year - 1}"]
        if pp.kind == "FY":
            pp = c.q4(pp)
        return (f"=MAX(0,{pp.col}{ss.R['bb_auth']}-{o('bb', p)})", BLACK)
    ss.line("bb_auth", "Remaining repurchase authorization ($)", bb_auth, indent=1)
    ss.line("bb_px", "Average repurchase price ($)", lambda p: None if (p.actual or p.kind == "FY") else
            (seeds.get("bb_px", {}).get(p.label), BLUE), fmt=DOL)
    REPO_SH, ISS_SH = getattr(cfg, "SHARES_REPO", {}), getattr(cfg, "SHARES_ISS", {})

    def hist_sh(data):
        def f(p):
            v = data.get(p.label)
            return (round(v / 1000, 3), BLUE) if v is not None else None
        return f

    def prev_sh(p):
        if p.kind == "Q":
            pp = c.tl.prev_q(p)
            return f"{pp.col}{ss.R['sh_dil']}" if pp else c.bk(f"4Q-{str(p.year - 1)[2:]}", cfg.BACKUP_ROWS["shares"])
        return f"{c.tl.by_label[f'FY-{p.year - 1}'].col}{ss.R['sh_dil']}"

    ss.line("bb_sh", "Shares repurchased (mm)", lambda p: fysum(ss, "bb_sh")(p) if p.kind == "FY" else
            (hist_sh(REPO_SH)(p) if p.actual else (f'=IFERROR({o("bb", p)}/{o("bb_px", p)},0)', BLACK)), indent=1)
    ss.line("sh_iss", "Shares issued - options & stock awards (mm)", lambda p: fysum(ss, "sh_iss")(p)
            if p.kind == "FY" else (hist_sh(ISS_SH)(p) if p.actual else inp("sh_iss")(p)), indent=1)
    ss.line("sh_oth", "Weighted-average timing & other (mm)", lambda p: fysum(ss, "sh_oth")(p) if p.kind == "FY" else
            ((f"={o('sh_dil', p)}-{prev_sh(p)}+{o('bb_sh', p)}-{o('sh_iss', p)}", BLACK) if p.actual else
             (None, BLUE)), indent=1)

    def sh_dil(p):
        if p.kind == "FY":
            qs = c.tl.quarters(p)
            return (f"=AVERAGE({qs[0].col}{ss.R['sh_dil']}:{qs[3].col}{ss.R['sh_dil']})", BLACK)
        if p.actual:
            return (f"={PL('shares', p)}", GREEN)
        return (f"={prev_sh(p)}-N({o('bb_sh', p)})+N({o('sh_iss', p)})+N({o('sh_oth', p)})", BLACK)
    ss.line("sh_dil", "Diluted shares outstanding (mm)", sh_dil, bold=True, top_border=True)

    # ---- Equity roll-forward
    erow = cfg.BS_ROW["equity"]

    def eq_beg(p):
        if p.kind == "FY":
            return (f"={c.tl.quarters(p)[0].col}{ss.R['eq_beg']}", BLACK)
        pp, lab = c.prior(p)
        return (f"={pp.col}{ss.R['eq_end']}" if pp else f"={c.bk(lab, erow)}", BLACK)
    ss.line("eq_beg", "Beginning shareholders' equity", eq_beg)
    flow = lambda k, f: (lambda p: fysum(ss, k)(p) if p.kind == "FY" else f(p))
    ss.line("eq_ni", "Net income (reported)", flow("eq_ni", lambda p: (f"={o('rep_ni', p)}", BLACK)), indent=1)
    ss.line("eq_sbc", "Stock-based compensation", flow("eq_sbc", lambda p: (f"={c.x(cf, 'sbc', p)}", GREEN)), indent=1)
    ss.line("eq_iss", "Stock issuance", flow("eq_iss", lambda p: (f"={c.x(cf, 'issue', p)}", GREEN) if p.actual
            else inp("eq_iss")(p)), indent=1)
    ss.line("eq_bb", "Share repurchases", flow("eq_bb", lambda p: (f"=-{o('bb', p)}", BLACK)), indent=1)
    dv = getattr(cfg, "DIVIDENDS", False)
    if dv:
        ss.line("eq_div", "Dividends", flow("eq_div", lambda p: (f"=-{o('div', p)}", BLACK)), indent=1)
    ss.line("eq_oth", "Other (incl. OCI)", flow("eq_oth", lambda p:
            (f"={o('eq_end', p)}-{o('eq_beg', p)}-{o('eq_ni', p)}-{o('eq_sbc', p)}-{o('eq_iss', p)}-{o('eq_bb', p)}"
             + (f"-{o('eq_div', p)}" if dv else ""), BLACK) if p.actual else None), indent=1)

    def eq_end(p):
        if p.kind == "FY":
            return (f"={c.q4(p).col}{ss.R['eq_end']}", BLACK)
        if p.actual:
            return (f"={c.bk(p.label, erow)}", GREEN)
        return (f"={o('eq_beg', p)}+{o('eq_ni', p)}+{o('eq_sbc', p)}+N({o('eq_iss', p)})+{o('eq_bb', p)}"
                + (f"+{o('eq_div', p)}" if dv else "") + f"+N({o('eq_oth', p)})", BLACK)
    ss.line("eq_end", "Ending shareholders' equity", eq_end, bold=True, top_border=True)


# --------------------------------------------------------------------------- Balance Sheet
def write_bs(c):
    cfg, bs, ss, pl, cf = c.cfg, c.bs, c.ss, c.pl, c.cf
    o = lambda k, p: c.own(bs, k, p)
    for ln in cfg.BS_LINES:
        if ln.get("header"):
            continue
        k, m = ln["key"], ln.get("method")

        def f(p, ln=ln, k=k, m=m):
            if ln.get("total"):
                parts = ln["total"]
                return ("=" + "+".join(f"{p.col}{bs.R[x]}" for x in parts), BLACK)
            if p.kind == "FY":
                return (f"={c.q4(p).col}{bs.R[k]}", BLACK)
            if p.actual:
                return (f"=N({c.bk(p.label, ln['row'])})", GREEN)
            prior = c.prior_ref(bs, k, p)
            if m == "cash":
                return (f"={prior}+{c.x(cf, 'net', p)}", BLACK)
            if m == "flat":
                return (f"={prior}", BLACK)
            if m.startswith("days_"):
                base = "sales" if m == "days_sales" else "cogs"
                return (f"={c.x(ss, ln['driver'], p)}*{c.x(pl, base, p)}/{c.days(p)}", BLACK)
            if m == "debt_plug":
                return (f"={c.x(ss, 'debt_end', p)}-" + "-".join(f"{p.col}{bs.R[x]}" for x in ln["less"]), BLACK)
            if m.startswith("ss:"):
                return (f"={c.x(ss, m[3:], p)}", GREEN)
            raise ValueError(m)
        bs.line(k, ln["label"], f, bold=bool(ln.get("total")), top_border=bool(ln.get("total")),
                indent=0 if ln.get("total") else 1)
    bs.line("check", "Balance check (assets less liabilities & equity)",
            lambda p: (f"=ROUND({o('ta', p)}-{o('tle', p)},3)", BLACK))


# --------------------------------------------------------------------------- Cash Flow
def write_cf(c):
    cfg, cf, ss, pl, bs = c.cfg, c.cf, c.ss, c.pl, c.bs
    Q = cfg.CF_Q                                      # quarterly data, $000
    o = lambda k, p: c.own(cf, k, p)

    def hist_val(keys):
        def f(p):
            d = Q.get(p.label)
            if d is None:
                return None
            v = sum(d.get(x, 0) for x in keys)
            return (round(v / 1000, 3), BLUE)
        return f

    for sec, rows in cfg.CF_SECTIONS:
        for r in rows:
            if r.get("header"):
                continue
            k = r["key"]

            def f(p, r=r, k=k):
                if r.get("total"):
                    return ("=" + "+".join(f"{p.col}{cf.R[x]}" for x in r["total"]), BLACK)
                if p.kind == "FY":
                    return fysum(cf, k)(p)
                if p.actual:
                    h = r["hist"]
                    if h[0] == "data":
                        return hist_val(h[1])(p)
                    if h[0] == "bam":
                        return (f"={c.bk(p.label, h[1])}", GREEN)
                    if h[0] == "x":
                        sh = {"ss": ss, "pl": pl}[h[1]]
                        return (f"={c.x(sh, h[2], p)}", GREEN)
                fc = r["fcst"]
                if fc is None:
                    return None
                if fc[0] == "x":
                    sh = {"ss": ss, "pl": pl}[fc[1]]
                    sign = "-" if len(fc) > 3 and fc[3] == -1 else ""
                    return (f"={sign}{c.x(sh, fc[2], p)}", GREEN)
                if fc[0] == "bs":
                    sign = "-" if fc[2] == -1 else ""
                    terms = "+".join(f"({c.x(bs, b, p)}-{c.prior_ref(bs, b, p)})" for b in fc[1])
                    return (f"={sign}({terms})", BLACK)
                raise ValueError(fc)
            cf.line(k, r["label"], f, bold=bool(r.get("total")), top_border=bool(r.get("total")),
                    indent=0 if r.get("total") else 1)
    cf.line("fx", "Effect of exchange rates on cash", lambda p: fysum(cf, "fx")(p) if p.kind == "FY" else
            (hist_val(["FX"])(p) if p.actual else None))
    cf.line("net", "Net change in cash", lambda p:
            (f"={o('cfo', p)}+{o('cfi', p)}+{o('cff', p)}+N({o('fx', p)})", BLACK), bold=True, top_border=True)

    def beg(p):
        if p.kind == "FY":
            return (f"={c.tl.quarters(p)[0].col}{cf.R['beg']}", BLACK)
        pp, _ = c.prior(p)
        if pp:
            return (f"={pp.col}{cf.R['end']}", BLACK)
        return (round(cfg.CF_BEG / 1000, 3), BLUE)
    cf.line("beg", "Cash & equivalents, beginning of period", beg)
    cf.line("end", "Cash & equivalents, end of period", lambda p:
            (f"={c.q4(p).col}{cf.R['end']}", BLACK) if p.kind == "FY" else (f"={o('beg', p)}+{o('net', p)}", BLACK),
            bold=True)
    cf.line("fcf", "Free cash flow (CFO less capex)", lambda p: (f"={o('cfo', p)}+{o('capex', p)}", BLACK), bold=True)
    cf.line("fcf_m", "FCF margin", lambda p: (f'=IFERROR({o("fcf", p)}/{c.x(pl, "sales", p)},"")', BLACK),
            fmt=PCT, indent=1)
    cf.line("fcf_conv", "FCF conversion (FCF / reported net income)", lambda p:
            (f'=IFERROR({o("fcf", p)}/{o("ni", p)},"")', BLACK), fmt=PCT, indent=1)


def add_notes(c):
    for key, label, text in getattr(c.cfg, "S2_NOTES", []):
        if getattr(c.cfg, "S2_FORECAST", "hist_avg") == "blank" and label != c.cfg.LAST_ACTUAL_LABEL:
            continue
        p = c.tl.by_label[label]
        cell = c.ss.ws[f"{p.col}{c.ss.R[key]}"]
        cell.comment = Comment(text, "Note")
        cell.comment.width, cell.comment.height = 300, 80


def build(c):
    write_ss(c)
    add_notes(c)
    write_bs(c)
    write_cf(c)
