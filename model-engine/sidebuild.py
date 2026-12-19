"""Unit / same-store-sales side build (consumer names). Sits at the top of the Revenue Build and DRIVES
total revenue; reported segments (mode "mix") are then allocated as total x historical mix (DOCN structure).

Config:
SIDE_BUILD = dict(
    type="units", title="RESTAURANT BUILD (DRIVES TOTAL REVENUE)", unit="restaurants",
    sss_split=True,                       # traffic x ticket disclosed?
    hist=dict(open={}, close={}, end={}, sss={}, traffic={}, ticket={}, slm={}, cost={}, beg_first=None),
    store_rev=dict(data={} or None, bk_row=None),   # store revenue history: filing data or BAM row; None = total
    other=True,                           # other revenue line (franchise / royalty / e-commerce)
    seeds=dict(open={}, sss={}, traffic={}, ticket={}, prod={}, close={}, oth_g={}, slm={}, cost={}),
)
"""
from engine import BLUE, BLACK, GREEN, NUM, PCT, DOL, scen_block

KEYS = ["sb_beg", "sb_open", "sb_open_bull", "sb_open_base", "sb_open_bear", "sb_close", "sb_end", "sb_avg",
        "sb_ug"]


def reserve(sh, cfg):
    sb = cfg.SIDE_BUILD
    sh.section(sb.get("title", "UNIT BUILD (DRIVES TOTAL REVENUE)"))
    sh.sub("Unit roll-forward")
    for k in KEYS:
        sh.reserve(k)
    sh.blank()
    sh.sub("Same-store sales")
    drivers = ["sb_trf", "sb_tkt"] if sb.get("sss_split") else []
    for d in drivers + ["sb_sss"]:
        sh.reserve(d)
        if d != "sb_sss" or not sb.get("sss_split"):
            for s in ("bull", "base", "bear"):
                sh.reserve(f"{d}_{s}")
    sh.blank()
    sh.sub("Revenue")
    for k in ("sb_rps", "sb_auv", "sb_prod", "sb_prod_bull", "sb_prod_base", "sb_prod_bear", "sb_exist", "sb_new",
              "sb_srev", "sb_srev_g"):
        sh.reserve(k)
    if sb.get("other", True):
        for k in ("sb_oth", "sb_oth_g"):
            sh.reserve(k)
    sh.reserve("sb_total"); sh.reserve("sb_total_g")
    sh.blank()
    sh.sub("Unit economics")
    for k in ("sb_slm", "sb_slp", "sb_cost", "sb_coc", "sb_pay", "sb_capex"):
        sh.reserve(k)
    sh.blank()


def write(sh, cfg, tl, h):
    """h: helpers from build_revenue (py_ref, yoy, fysum, bk, seeds_for)."""
    sb = cfg.SIDE_BUILD
    H, S = sb.get("hist", {}), sb.get("seeds", {})
    seeds_for, py_ref, yoy, fysum, bk = h["seeds_for"], h["py_ref"], h["yoy"], h["fysum"], h["bk"]
    o = lambda k, p: f"{p.col}{sh.R[k]}"
    days = lambda p: "91.25" if p.kind == "Q" else "365"

    def data(key, scale=1.0):
        d = H.get(key, {})

        def f(p):
            v = d.get(p.label)
            return (v * scale if isinstance(v, (int, float)) else v, BLUE) if v is not None else None
        return f

    def prior_bal(p, key):
        if p.kind == "Q":
            pp = tl.prev_q(p)
        else:
            pp = tl.by_label.get(f"FY-{p.year - 1}")
        return f"{pp.col}{sh.R[key]}" if pp else None

    def single(key, fmt=PCT):                       # forecast single input
        def f(p):
            v = S.get(key, {}).get(p.label) if not cfg.BLANK_FORECAST_INPUTS else None
            return (v, BLUE)
        return f

    unit = sb.get("unit", "units")
    U = unit.capitalize()
    UNITF = '#,##0_);(#,##0);"-"_)'

    # ---------------- unit roll-forward
    def beg(p):
        if p.kind == "FY":
            return (f"={tl.quarters(p)[0].col}{sh.R['sb_beg']}", BLACK)
        pb = prior_bal(p, "sb_end")
        if pb:
            return (f"={pb}", BLACK)
        v = H.get("beg_first")
        return (v, BLUE) if v is not None else None
    sh.line("sb_beg", f"Beginning {unit}", beg, fmt=UNITF)

    def open_hist(p):
        return fysum("sb_open")(p) if p.kind == "FY" else data("open")(p)
    scen_block(sh, "sb_open", f"New {unit} opened", open_hist, fysum("sb_open"), seeds_for(S.get("open", {})),
               fmt=UNITF, indent=1)

    def close(p):
        if p.kind == "FY":
            return fysum("sb_close")(p)
        return data("close")(p) if p.actual else single("close", UNITF)(p)
    sh.line("sb_close", f"{U} closed", close, fmt=UNITF, indent=1)

    def end(p):
        if p.kind == "FY":
            return (f"={tl.quarters(p)[3].col}{sh.R['sb_end']}", BLACK)
        if p.actual:
            return data("end")(p) or (f"={o('sb_beg', p)}+{o('sb_open', p)}-N({o('sb_close', p)})", BLACK)
        return (f"={o('sb_beg', p)}+N({o('sb_open', p)})-N({o('sb_close', p)})", BLACK)
    sh.line("sb_end", f"Ending {unit}", end, fmt=UNITF, bold=True, top_border=True)

    def avg(p):
        if p.kind == "FY":
            qs = tl.quarters(p)
            return (f"=AVERAGE({qs[0].col}{sh.R['sb_avg']}:{qs[3].col}{sh.R['sb_avg']})", BLACK)
        return (f'=IFERROR(AVERAGE({o("sb_beg", p)},{o("sb_end", p)}),"")', BLACK)
    sh.line("sb_avg", f"Average {unit} in period", avg, fmt='#,##0.0_);(#,##0.0);"-"_)', indent=1)
    sh.line("sb_ug", "Unit growth YoY", yoy("sb_end"), fmt=PCT, indent=1)

    # ---------------- same-store sales
    def sss_fy_fcst(p):                             # prior-year-sales-weighted average of quarterly SSS
        qs = tl.quarters(p)
        num = "+".join(f"N({q.col}{sh.R['sb_sss']})*{py_ref(q, 'sb_srev')}" for q in qs)
        den = "+".join(py_ref(q, "sb_srev") for q in qs)
        return (f'=IFERROR(({num})/({den}),"")', BLACK)

    if sb.get("sss_split"):
        for k, lab, dk in (("sb_trf", "Traffic (transactions) YoY", "traffic"),
                           ("sb_tkt", "Average check / price-mix YoY", "ticket")):
            scen_block(sh, k, lab, data(dk), lambda p: None, seeds_for(S.get(dk, {})), indent=1)

        def sss(p):
            if p.actual:
                return data("sss")(p)
            if p.kind == "FY":
                return sss_fy_fcst(p)
            return (f'=(1+{o("sb_trf", p)})*(1+{o("sb_tkt", p)})-1', BLACK)
        sh.line("sb_sss", "Same-store sales growth", sss, fmt=PCT, bold=True)
    else:
        scen_block(sh, "sb_sss", "Same-store sales growth", data("sss"), sss_fy_fcst, seeds_for(S.get("sss", {})),
                   indent=0)

    # ---------------- revenue
    sr = sb.get("store_rev", {}) or {}
    srdata, srbk = sr.get("data"), sr.get("bk_row")
    nsrow = cfg.BACKUP_ROWS["net_sales"]

    sh.line("sb_rps", f"Revenue per average {unit[:-1] if unit.endswith('s') else unit} (period)", lambda p:
            (f'=IFERROR({o("sb_srev", p)}/{o("sb_avg", p)},"")', BLACK), fmt='#,##0.000_);(#,##0.000);"-"_)', indent=1)
    sh.line("sb_auv", "Average unit volume (AUV), annualized", lambda p:
            (f'=IFERROR({o("sb_rps", p)}*365/{days(p)},"")', BLACK), fmt='#,##0.000_);(#,##0.000);"-"_)', indent=1)
    scen_block(sh, "sb_prod", "New-unit productivity (% of system AUV)", data("prod"), lambda p: None,
               seeds_for(S.get("prod", {})), indent=1)

    def exist(p):
        if p.actual:
            return None
        if p.kind == "FY":
            return fysum("sb_exist")(p)
        return (f"={py_ref(p, 'sb_srev')}*(1+{o('sb_sss', p)})", BLACK)
    sh.line("sb_exist", "Revenue from existing units (prior year x (1 + SSS))", exist, indent=1)

    def new(p):
        if p.actual:
            return None
        if p.kind == "FY":
            return fysum("sb_new")(p)
        return (f"=({o('sb_avg', p)}-{py_ref(p, 'sb_avg')})*{py_ref(p, 'sb_rps')}*(1+{o('sb_sss', p)})"
                f"*N({o('sb_prod', p)})", BLACK)
    sh.line("sb_new", "Revenue from net new units", new, indent=1)

    def srev(p):
        if p.kind == "FY":
            return fysum("sb_srev")(p)
        if p.actual:
            if srdata:
                v = srdata.get(p.label)
                return (v, BLUE) if v is not None else None
            return (f"={bk(p, srbk or nsrow)}", GREEN)
        return (f"={o('sb_exist', p)}+{o('sb_new', p)}", BLACK)
    sh.line("sb_srev", sb.get("store_rev_label", "Store revenue"), srev, bold=True, top_border=True)
    sh.line("sb_srev_g", "YoY growth", yoy("sb_srev"), fmt=PCT, indent=1)

    other = sb.get("other", True)
    if other:
        def oth(p):
            if p.kind == "FY":
                return fysum("sb_oth")(p)
            if p.actual:
                return (f"={bk(p, nsrow)}-{o('sb_srev', p)}", BLACK)
            return (f"={py_ref(p, 'sb_oth')}*(1+N({o('sb_oth_g', p)}))", BLACK)
        sh.line("sb_oth", sb.get("other_label", "Other revenue"), oth, indent=1)

        def oth_g(p):
            if p.actual or p.kind == "FY":
                return yoy("sb_oth")(p)
            return single("oth_g")(p)
        sh.line("sb_oth_g", "YoY growth", oth_g, fmt=PCT, indent=2)
    sh.line("sb_total", "Total revenue", lambda p:
            (f"={o('sb_srev', p)}" + (f"+{o('sb_oth', p)}" if other else ""), BLACK), bold=True, top_border=True)
    sh.line("sb_total_g", "YoY growth", yoy("sb_total", nsrow), fmt=PCT, indent=1)

    # ---------------- unit economics
    def slm(p):
        if p.actual:
            return data("slm")(p)
        if p.kind == "FY":
            return None
        return single("slm")(p)
    sh.line("sb_slm", sb.get("slm_label", "Store-level margin"), slm, fmt=PCT)
    sh.line("sb_slp", "Store-level profit per unit, annualized", lambda p:
            (f'=IF(ISNUMBER({o("sb_slm", p)}),{o("sb_auv", p)}*{o("sb_slm", p)},"")', BLACK), fmt='#,##0.000_);(#,##0.000);"-"_)', indent=1)

    def cost(p):
        if p.actual:
            return data("cost")(p)
        if p.kind == "FY":
            return None
        return single("cost")(p)
    sh.line("sb_cost", "Build cost per new unit", cost, fmt='#,##0.000_);(#,##0.000);"-"_)')
    sh.line("sb_coc", "Cash-on-cash return, new unit", lambda p:
            (f'=IF(AND(ISNUMBER({o("sb_prod", p)}),ISNUMBER({o("sb_slm", p)}),ISNUMBER({o("sb_cost", p)})),'
             f'{o("sb_auv", p)}*{o("sb_prod", p)}*{o("sb_slm", p)}/{o("sb_cost", p)},"")', BLACK),
            fmt=PCT, indent=1)
    sh.line("sb_pay", "Payback (years)", lambda p:
            (f'=IFERROR(1/{o("sb_coc", p)},"")', BLACK), fmt='0.0" yrs"', indent=1)

    def capex(p):
        if p.kind == "FY":
            return fysum("sb_capex")(p)
        return (f'=IF(ISNUMBER({o("sb_cost", p)}),{o("sb_open", p)}*{o("sb_cost", p)},"")', BLACK)
    sh.line("sb_capex", "New-unit capex (openings x build cost)", capex, indent=1)
