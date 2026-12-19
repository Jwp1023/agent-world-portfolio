"""HSY-specific Revenue Build and P&L.  Hershey reports each segment's net sales change as
price realization + volume/mix (= organic, constant currency) + acquisitions/divestitures + FX,
so the forecast is built the same way.  P&L is on the adjusted (non-GAAP) basis used in the BAM tab."""
from engine import (Sheet, scen_block, BLUE, BLACK, GREEN, PURPLE, NUM, PCT, EPS, BPS, font, F_INPUT)


def build_revenue(wb, cfg, tl):
    sh = Sheet(wb, "Revenue Build", cfg, tl, "Revenue Build")
    BK = cfg.BACKUP_SHEET
    blank = getattr(cfg, "BLANK_FORECAST_INPUTS", False)
    seeds = (lambda d: {}) if blank else (lambda d: d or {})
    R = lambda k, p: f"{p.col}{sh.R[k]}"

    def bk(lab, row):
        return tl.bkref(BK, lab, row)

    def prior(p, key, bam_row):
        """Same period prior year: own row if in timeline, else BAM tab."""
        pp, lab = tl.py(p)
        return R(key, pp) if pp else bk(lab, bam_row)

    def link(row):
        return lambda p: (f"={bk(p.label, row)}", GREEN)

    def fy_weighted(comp, ns_key, ns_row):
        """FY growth contribution = quarterly contributions weighted by prior-year quarterly net sales."""
        def f(p):
            qs = tl.quarters(p)
            num = "+".join(f"{R(comp, q)}*{prior(q, ns_key, ns_row)}" for q in qs)
            den = "+".join(prior(q, ns_key, ns_row) for q in qs)
            return (f'=IFERROR(({num})/({den}),"")', BLACK)
        return f

    def single(key, row, ns_key, ns_row):
        def f(p):
            if p.actual:
                return link(row)(p)
            if p.kind == "FY":
                return fy_weighted(key, ns_key, ns_row)(p)
            v = None if blank else cfg.REV_SEEDS.get(key, {}).get(p.label)
            return (v, BLUE)
        return f

    segs = cfg.SEGMENTS
    # ---------------- layout
    sh.section("NET SALES BY SEGMENT (price + volume/mix + acquisitions + FX, as reported)")
    for s in segs:
        k = s["key"]
        sh.sub(s["name"])
        for d in ("px", "vol"):
            for x in ("", "_bull", "_base", "_bear"):
                sh.reserve(f"{k}_{d}{x}")
        for d in ("org", "acq", "fx", "g", "ns", None, "2yr") + (("elas",) if s.get("elas") else ()) + ("mix",):
            sh.blank() if d is None else sh.reserve(f"{k}_{d}")
        sh.blank()
    sh.section("TOTAL NET SALES")
    for kk in ("t_ns", "t_g", None, "t_px", "t_vol", "t_org", "t_acq", "t_fx", None, "t_2yr", "t_elas"):
        sh.blank() if kk is None else sh.reserve(kk)
    sh.blank()
    sh.section("COMPANY GUIDANCE & CONSENSUS")
    for kk in ("g_ns", "g_org", "g_vs", None, "c_ns", "c_diff", "c_pct"):
        sh.blank() if kk is None else sh.reserve(kk)

    # ---------------- segments
    for s in segs:
        k, rows = s["key"], s["rows"]
        nsk, nsr = f"{k}_ns", rows["ns"]

        def fyw(comp, nsk=nsk, nsr=nsr):
            return fy_weighted(comp, nsk, nsr)

        for d, lab in (("px", "Price realization"), ("vol", "Volume / mix")):
            def hist(p, d=d, rows=rows, k=k):
                if p.actual:
                    return link(rows[d])(p)
                return fyw(f"{k}_{d}")(p)
            scen_block(sh, f"{k}_{d}", lab, hist, hist, seeds(cfg.REV_SEEDS.get(f"{k}_{d}")), indent=1)

        def org(p, k=k, rows=rows):
            if p.actual:
                return link(rows["org"])(p)
            if p.kind == "FY":
                return fyw(f"{k}_org")(p)
            return (f"={R(k+'_px', p)}+{R(k+'_vol', p)}", BLACK)
        sh.line(f"{k}_org", "Organic, constant-currency growth", org, fmt=PCT, indent=1, bold=False, sub=False,
                top_border=True)
        sh.line(f"{k}_acq", "Acquisitions / divestitures", single(f"{k}_acq", rows["acq"], nsk, nsr), fmt=PCT, indent=1)
        sh.line(f"{k}_fx", "Foreign currency", single(f"{k}_fx", rows["fx"], nsk, nsr), fmt=PCT, indent=1)

        def g(p, k=k, nsk=nsk, nsr=nsr):
            if p.actual or p.kind == "FY":
                return (f'=IFERROR({R(nsk, p)}/{prior(p, nsk, nsr)}-1,"")', BLACK)
            return (f"={R(k+'_org', p)}+N({R(k+'_acq', p)})+N({R(k+'_fx', p)})", BLACK)
        sh.line(f"{k}_g", "Net sales growth YoY", g, fmt=PCT, indent=1, sub=False, bold=True)

        def ns(p, k=k, nsk=nsk, nsr=nsr):
            if p.kind == "FY":
                qs = tl.quarters(p)
                return (f"=SUM({R(nsk, qs[0])}:{R(nsk, qs[3])})", BLACK)
            if p.actual:
                return link(nsr)(p)
            return (f"={prior(p, nsk, nsr)}*(1+{R(k+'_g', p)})", BLACK)
        sh.line(nsk, f"Net sales - {s['name']}", ns, bold=True)

        def two(p, k=k, rows=rows):
            pp, lab = tl.py(p)
            py = R(f"{k}_org", pp) if pp else bk(lab, rows["org"])
            return (f'=IFERROR((1+{R(k+"_org", p)})*(1+{py})-1,"")', BLACK)
        sh.line(f"{k}_2yr", "Organic growth, 2-year stack", two, fmt=PCT, indent=1)
        if s.get("elas"):
          sh.line(f"{k}_elas", "Volume / price (x)", lambda p, k=k:
                (f'=IFERROR({R(k+"_vol", p)}/{R(k+"_px", p)},"")', BLACK), fmt='0.00x_);(0.00x);"-"_)', indent=1,
                sub=True)
        sh.line(f"{k}_mix", "% of total net sales", lambda p, nsk=nsk:
                (f'=IFERROR({R(nsk, p)}/{R("t_ns", p)},"")', BLACK), fmt=PCT, indent=1)

    # ---------------- totals
    T = cfg.TOTAL_ROWS
    keys = [s["key"] for s in segs]
    sh.line("t_ns", "Total net sales", lambda p: ("=" + "+".join(R(k + "_ns", p) for k in keys), BLACK),
            bold=True, top_border=True)
    sh.line("t_g", "YoY growth", lambda p: (f'=IFERROR({R("t_ns", p)}/{prior(p, "t_ns", T["ns"])}-1,"")', BLACK),
            fmt=PCT, indent=1, sub=False, bold=True)

    def contrib(d):
        def f(p):
            if p.actual:
                return link(T[d])(p)
            if p.kind == "FY":
                return fy_weighted(f"t_{d}", "t_ns", T["ns"])(p)
            num = "+".join(f"N({R(f'{s["key"]}_{d}', p)})*{prior(p, s['key'] + '_ns', s['rows']['ns'])}" for s in segs)
            den = "+".join(prior(p, s["key"] + "_ns", s["rows"]["ns"]) for s in segs)
            return (f'=IFERROR(({num})/({den}),"")', BLACK)
        return f
    for d, lab in (("px", "Price realization"), ("vol", "Volume / mix"), ("org", "Organic, constant-currency growth"),
                   ("acq", "Acquisitions / divestitures"), ("fx", "Foreign currency")):
        sh.line(f"t_{d}", lab, contrib(d), fmt=PCT, indent=1)

    def t2(p):
        pp, lab = tl.py(p)
        py = R("t_org", pp) if pp else bk(lab, T["org"])
        return (f'=IFERROR((1+{R("t_org", p)})*(1+{py})-1,"")', BLACK)
    sh.line("t_2yr", "Organic growth, 2-year stack", t2, fmt=PCT, indent=1)
    sh.line("t_elas", "Volume / price (x)", lambda p: (f'=IFERROR({R("t_vol", p)}/{R("t_px", p)},"")', BLACK),
            fmt='0.00x_);(0.00x);"-"_)', indent=1, sub=True)

    # ---------------- guidance & consensus
    G = cfg.GUIDANCE

    def guide(key):
        def f(p):
            v = G.get(key, {}).get(p.label)
            return (v, "HB") if v is not None else None
        return f
    sh.line("g_ns", G["ns_label"], guide("ns"), fmt=PCT)
    sh.line("g_org", G["org_label"], guide("org"), fmt=PCT)
    sh.line("g_vs", "Model vs. guidance - net sales growth (bps)", lambda p:
            (f'=IFERROR(({R("t_g", p)}-{R("g_ns", p)})*10000,"")', BLACK) if p.label in G.get("ns", {}) else None,
            fmt=BPS, indent=1)
    sh.line("c_ns", "Consensus net sales", lambda p: None if p.actual else ("FactSet Input", PURPLE))
    sh.line("c_diff", "Mine vs. consensus ($)", lambda p: None if p.actual else
            (f'=IF(ISNUMBER({R("c_ns", p)}),{R("t_ns", p)}-{R("c_ns", p)},"")', BLACK))
    sh.line("c_pct", "Mine vs. consensus (%)", lambda p: None if p.actual else
            (f'=IF(ISNUMBER({R("c_ns", p)}),{R("t_ns", p)}/{R("c_ns", p)}-1,"")', BLACK), fmt=PCT)
    return sh




# --------------------------------------------------------------------------- P&L (adjusted basis)
def build_pnl(wb, cfg, tl, rb, ss=None):
    sh = Sheet(wb, "P&L", cfg, tl, "Income Statement (adjusted, non-GAAP)")
    BK, B = cfg.BACKUP_SHEET, cfg.BACKUP_ROWS
    blank = getattr(cfg, "BLANK_FORECAST_INPUTS", False)
    R = lambda k, p: f"{p.col}{sh.R[k]}"

    def bk(p, row, neg=False):
        r = tl.bkref(BK, p.label, row)
        return f"=-{r}" if neg else f"={r}"

    def fysum(key):
        return lambda p: (f"=SUM({R(key, tl.quarters(p)[0])}:{R(key, tl.quarters(p)[3])})", BLACK)

    def flow(key, hist, fc):
        def f(p):
            if p.kind == "FY":
                return fysum(key)(p)
            if p.actual:
                return hist(p)
            return fc(p)
        return f

    sh.section("INCOME STATEMENT")
    for k in ("sales", "cogs", "gp", None, "sga", "oi", None, "da", "ebitda", None, "int_exp", "int_inc", "oth",
              "pti", "tax", "ni", None, "shares", "eps"):
        sh.blank() if k is None else sh.reserve(k)
    sh.blank()
    sh.section("MARGIN & COST DRIVERS")
    sh.reserve("r_g")
    for k in ("gm", "sga_p"):
        for x in ("", "_bull", "_base", "_bear"):
            sh.reserve(k + x)
    for k in ("gm_bps", "sga_bps", "om", "om_bps", "da_p", "ebitda_m", "tax_r", "nm", "eps_g"):
        sh.reserve(k)
    sh.blank()
    SEG = getattr(cfg, "SEG_INCOME", None)
    if SEG:
        sh.section("SEGMENT INCOME (as reported; history only)")
        for s in cfg.SEGMENTS:
            for x in ("si", "sm", "sm_bps"):
                sh.reserve(f"{s['key']}_{x}")
        for k in ("si_tot", "corp", "corp_p"):
            sh.reserve(k)
        sh.blank()
    sh.section("COMPANY GUIDANCE & CONSENSUS")
    for k in ("g_eps_lo", "g_eps_hi", "g_eps_vs") + tuple(x[0] for x in cfg.GUIDANCE.get("pl_extra", [])) + (None, "c_gm", "c_gm_bps", "c_ebit", "c_ebit_pct", "c_eps", "c_eps_pct"):
        sh.blank() if k is None else sh.reserve(k)

    sh.line("sales", "Net sales", lambda p: (f"='Revenue Build'!{p.col}{rb.R['t_ns']}", GREEN), bold=True)
    sh.line("cogs", "Cost of sales (adjusted)", lambda p: (f"={R('sales', p)}-{R('gp', p)}", BLACK), indent=1)
    sh.line("gp", "Adjusted gross profit", flow("gp", lambda p: (bk(p, B["gp"]), GREEN),
            lambda p: (f"={R('sales', p)}*{R('gm', p)}", BLACK)), bold=True, top_border=True)
    sh.line("sga", "Selling, marketing & administrative (adjusted)", flow("sga", lambda p: (bk(p, B["sga"]), GREEN),
            lambda p: (f"={R('sales', p)}*{R('sga_p', p)}", BLACK)), indent=1)
    sh.line("oi", "Adjusted operating profit", lambda p: (f"={R('gp', p)}-{R('sga', p)}", BLACK), bold=True,
            top_border=True)
    DA = cfg.DA_HIST
    sh.line("da", "Depreciation & amortization", flow("da", lambda p: (DA.get(p.label), BLUE),
            lambda p: (f"='{ss.name}'!{p.col}{ss.R['da']}", GREEN)), indent=1)
    sh.line("ebitda", "Adjusted EBITDA", lambda p: (f"={R('oi', p)}+{R('da', p)}", BLACK), bold=True)
    sh.line("int_exp", "Interest expense", flow("int_exp", lambda p: (bk(p, B["int_exp"]), GREEN),
            lambda p: (f"='{ss.name}'!{p.col}{ss.R['int_exp']}", GREEN)), indent=1)
    sh.line("int_inc", "Interest income", flow("int_inc", lambda p: (bk(p, B["int_inc"], neg=True), GREEN),
            lambda p: (f"='{ss.name}'!{p.col}{ss.R['int_inc']}", GREEN)), indent=1)
    sh.line("oth", "Other (income) expense, net", flow("oth", lambda p: (bk(p, B["oth"]), GREEN),
            lambda p: (None if blank else cfg.OTH_SEED.get(p.label), BLUE)), indent=1)
    sh.line("pti", "Adjusted pretax income", lambda p:
            (f"={R('oi', p)}-{R('int_exp', p)}+{R('int_inc', p)}-{R('oth', p)}", BLACK), bold=True, top_border=True)
    sh.line("tax", "Adjusted income taxes", flow("tax", lambda p: (f"={R('pti', p)}-{R('ni', p)}", BLACK),
            lambda p: (f"={R('pti', p)}*{R('tax_r', p)}", BLACK)), indent=1)

    def ni(p):
        if p.kind == "FY":
            return fysum("ni")(p)
        if p.actual:
            return (bk(p, B["ni"]), GREEN)
        return (f"={R('pti', p)}-{R('tax', p)}", BLACK)
    sh.line("ni", "Adjusted net income", ni, bold=True, top_border=True)

    def shares(p):
        if p.kind == "FY":
            qs = tl.quarters(p)
            return (f"=AVERAGE({R('shares', qs[0])}:{R('shares', qs[3])})", BLACK)
        if p.actual:
            return (bk(p, B["shares"]), GREEN)
        return (f"='{ss.name}'!{p.col}{ss.R['sh_dil']}", GREEN)
    sh.line("shares", "Diluted shares (mm)", shares)
    sh.line("eps", "Adjusted diluted EPS", lambda p: (f'=IFERROR({R("ni", p)}/{R("shares", p)},"")', BLACK),
            fmt=EPS, bold=True)

    # ---- drivers
    def growth(key):
        def f(p):
            pp, lab = tl.py(p)
            prev = R(key, pp) if pp else None
            if prev is None:
                br = {"sales": B["sales"], "eps": B["eps"]}.get(key)
                prev = tl.bkref(BK, lab, br) if br else None
            return (f'=IFERROR({R(key, p)}/{prev}-1,"")', BLACK) if prev else None
        return f

    def ratio(num):
        return lambda p: (f'=IFERROR({R(num, p)}/{R("sales", p)},"")', BLACK)

    def bps(key, num, bam_num=None):
        def f(p):
            pp, lab = tl.py(p)
            if pp:
                prev = R(key, pp)
            elif bam_num:
                prev = f"({tl.bkref(BK, lab, bam_num)}/{tl.bkref(BK, lab, B['sales'])})"
            else:
                return None
            return (f'=IFERROR(({R(key, p)}-{prev})*10000,"")', BLACK)
        return f

    sh.line("r_g", "Net sales growth YoY", growth("sales"), fmt=PCT)
    S = {} if blank else cfg.MARGIN_SEEDS
    scen_block(sh, "gm", "Adjusted gross margin", ratio("gp"), ratio("gp"), S.get("gm", {}), indent=0)
    scen_block(sh, "sga_p", "SM&A % of net sales", ratio("sga"), ratio("sga"), S.get("sga_p", {}), indent=0)
    sh.line("gm_bps", "Gross margin change YoY (bps)", bps("gm", "gp", B["gp"]), fmt=BPS, indent=1)
    sh.line("sga_bps", "SM&A % change YoY (bps)", bps("sga_p", "sga", B["sga"]), fmt=BPS, indent=1)
    sh.line("om", "Adjusted operating margin", ratio("oi"), fmt=PCT, bold=True)
    sh.line("om_bps", "Operating margin change YoY (bps)", bps("om", "oi", B["oi"]), fmt=BPS, indent=1)
    sh.line("da_p", "D&A % of net sales", ratio("da"), fmt=PCT)
    sh.line("ebitda_m", "Adjusted EBITDA margin", ratio("ebitda"), fmt=PCT)

    def tax_r(p):
        if p.actual or p.kind == "FY":
            return (f'=IFERROR({R("tax", p)}/{R("pti", p)},0)', BLACK)
        return (None if blank else cfg.TAX_SEED.get(p.label), BLUE)
    sh.line("tax_r", "Adjusted effective tax rate", tax_r, fmt=PCT)
    sh.line("nm", "Adjusted net margin", ratio("ni"), fmt=PCT)
    sh.line("eps_g", "Adjusted EPS growth YoY", growth("eps"), fmt=PCT)

    if SEG:
        def full_year(p):
            return all(q.actual for q in tl.quarters(p))

        def seg_val(field):
            def f(p):
                if p.kind == "FY":
                    return fysum(f"{field}")(p) if full_year(p) else None
                if p.kind != "Q" or not p.actual:
                    return None
                v = SEG.get(p.label, {}).get(field[:-3] if field.endswith("_si") else field)
                return (round(v, 3), BLUE) if v is not None else None
            return f
        for s in cfg.SEGMENTS:
            k = s["key"]
            sh.line(f"{k}_si", f"Segment income - {s['name']}", seg_val(f"{k}_si"))

            def marg(p, k=k):
                if not p.actual and not (p.kind == "FY" and full_year(p)):
                    return None
                if p.kind == "FY" and not full_year(p):
                    return None
                return (f'=IFERROR({R(k+"_si", p)}/\'Revenue Build\'!{p.col}{rb.R[k+"_ns"]},"")', BLACK)
            sh.line(f"{k}_sm", "Segment income margin", marg, fmt=PCT, indent=1)

            def mbps(p, k=k):
                pp, _ = tl.py(p)
                if pp is None or marg(p) is None:
                    return None
                return (f'=IFERROR(({R(k+"_sm", p)}-{R(k+"_sm", pp)})*10000,"")', BLACK)
            sh.line(f"{k}_sm_bps", "Margin change YoY (bps)", mbps, fmt=BPS, indent=2)
        sh.line("si_tot", "Total segment income", lambda p: (("=" + "+".join(R(s["key"] + "_si", p) for s in cfg.SEGMENTS),
                BLACK) if (p.actual and p.kind == "Q") or (p.kind == "FY" and full_year(p)) else None), bold=True,
                top_border=True)
        sh.line("corp", "Unallocated corporate expense", seg_val("corp"), indent=1)
        sh.line("corp_p", "Unallocated corporate % of net sales", lambda p: (f'=IFERROR({R("corp", p)}/{R("sales", p)},"")',
                BLACK) if (p.actual and p.kind == "Q") or (p.kind == "FY" and full_year(p)) else None, fmt=PCT, indent=1)

    G = cfg.GUIDANCE
    gv = lambda k: (lambda p: (G[k][p.label], "HB") if p.label in G.get(k, {}) else None)
    sh.line("g_eps_lo", G["eps_lo_label"], gv("eps_lo"), fmt=EPS)
    sh.line("g_eps_hi", G["eps_hi_label"], gv("eps_hi"), fmt=EPS)
    sh.line("g_eps_vs", "Model vs. guidance midpoint (%)", lambda p:
            (f'=IFERROR({R("eps", p)}/AVERAGE({R("g_eps_lo", p)},{R("g_eps_hi", p)})-1,"")', BLACK)
            if p.label in G.get("eps_lo", {}) else None, fmt=PCT, indent=1)
    for key, lab, vals, fmt, model in G.get("pl_extra", []):
        sh.line(key, lab, (lambda vals: lambda p: (vals[p.label], "HB") if p.label in vals else None)(vals), fmt=fmt)
    est = lambda f: (lambda p: None if p.actual else f(p))
    sh.line("c_gm", "Consensus adjusted gross margin", est(lambda p: ("FactSet Input", PURPLE)), fmt=PCT)
    sh.line("c_gm_bps", "Mine vs. consensus GM (bps)", est(lambda p:
            (f'=IF(ISNUMBER({R("c_gm", p)}),({R("gm", p)}-{R("c_gm", p)})*10000,"")', BLACK)), fmt=BPS)
    sh.line("c_ebit", "Consensus adjusted operating profit", est(lambda p: ("FactSet Input", PURPLE)))
    sh.line("c_ebit_pct", "Mine vs. consensus operating profit (%)", est(lambda p:
            (f'=IF(ISNUMBER({R("c_ebit", p)}),{R("oi", p)}/{R("c_ebit", p)}-1,"")', BLACK)), fmt=PCT)
    sh.line("c_eps", "Consensus adjusted EPS", est(lambda p: ("FactSet Input", PURPLE)), fmt=EPS)
    sh.line("c_eps_pct", "Mine vs. consensus EPS (%)", est(lambda p:
            (f'=IF(ISNUMBER({R("c_eps", p)}),{R("eps", p)}/{R("c_eps", p)}-1,"")', BLACK)), fmt=PCT)
    return sh
