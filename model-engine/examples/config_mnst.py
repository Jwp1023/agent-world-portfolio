"""MNST dry-run config.  On case day: copy this file, re-map rows to the new BAM tab, swap KPI/segments."""
import openpyxl

BAM_PATH = "/mnt/user-data/uploads/18baf3c4-BAM_Catalyst_Case_Study_Model.xlsx"
COMPANY, TICKER = "Monster Beverage Corporation", "MNST"
BACKUP_SHEET, BACKUP_HEADER_ROW = "MNST (Backup)", 5
FIRST_YEAR, LAST_ACTUAL = 2023, (2026, 1)
QUARTERLY_THROUGH, ANNUAL_THROUGH = 2027, 2030
BASIS = "Adjusted - BAM tab strips one-offs from opex/tax"

# BAM-tab row map (case day: this is the main thing to re-map)
BACKUP_ROWS = dict(us=9, intl=10, net_sales=11, gp=13, dist=14, sell=15, sbc=16, oga=17,
                   opex=18, da=20, int=22, pti=23, tax=24, ni=25, shares=27)
# ---------------------------------------------------------------- historical values for seeds
_v = openpyxl.load_workbook(BAM_PATH, data_only=True)[BACKUP_SHEET]
_cols = {_v.cell(BACKUP_HEADER_ROW, c).value: c for c in range(1, _v.max_column + 1)}


def H(label, row):
    x = _v.cell(row, _cols[label]).value
    return float(x) if isinstance(x, (int, float)) else None


L4Q = ["2Q-25", "3Q-25", "4Q-25", "1Q-26"]
P4Q = ["2Q-24", "3Q-24", "4Q-24", "1Q-25"]
FC_Q = ["2Q-26", "3Q-26", "4Q-26", "1Q-27", "2Q-27", "3Q-27", "4Q-27"]
FC_A = ["FY-2028", "FY-2029", "FY-2030"]


def ttm_growth(row):
    return sum(H(l, row) for l in L4Q) / sum(H(l, row) for l in P4Q) - 1


# Final version: set True -> every forecast input cell left blank (highlighted) for the user's view
BLANK_FORECAST_INPUTS = False

# ---------------------------------------------------------------- segments (= BAM tab revenue rows)
# MNST discloses regional net sales in $ only (no regional volume/price) -> mode "growth".
_SEG = [("us", "United States", 9), ("can", "Canada", 96), ("emea", "EMEA", 97),
        ("apac", "Asia Pacific", 98), ("latam", "Latin America & Caribbean", 99)]
FADE = {"26": 0.80, "27": 0.65, "FY-2028": 0.55, "FY-2029": 0.45, "FY-2030": 0.40}
G_SPREAD = 0.03          # Bull/Bear = Base +/- 3 pts


def _fade(lab):
    return FADE[lab] if lab.startswith("FY") else FADE[lab[-2:]]


def _growth_seeds(g):
    out = {}
    for lab in FC_Q + FC_A:
        b = round(max(g * _fade(lab), 0.03), 3)
        out[lab] = (round(b + G_SPREAD, 3), b, round(b - G_SPREAD, 3))
    return out


# Starting values for the dry run = assumptions used in the BAM example model (Assumptions tab).
_A = openpyxl.load_workbook(BAM_PATH, data_only=True)["Assumptions"]
_YRCOL = {2026: 3, 2027: 6, 2028: 9}          # Bull col; Base +1; Bear +2


def _bbb(row, year, scale=None):
    c = _YRCOL[min(year, 2028)]
    v = [float(_A.cell(row, c + i).value) for i in range(3)]
    if scale:
        v = [x * y for x, y in zip(v, scale)]
    return tuple(round(x, 4) for x in v)


def _yr(lab):
    return int(lab[-4:]) if lab.startswith("FY") else 2000 + int(lab[-2:])


def _by_period(row, scale=None):
    return {lab: _bbb(row, _yr(lab), scale) for lab in FC_Q + FC_A}


def _const(row):
    v = tuple(round(float(_A.cell(row, 3 + i).value), 4) for i in range(3))
    return {lab: v for lab in FC_Q + FC_A}


def _app(row):                                    # regional applicability (Bull/Base/Bear, constant)
    return [float(_A.cell(row, 3 + i).value) for i in range(3)]


def _flrt(pen_row, can_row, app_row=None):
    return dict(pen=_by_period(pen_row, _app(app_row) if app_row else None), can=_const(can_row),
                pen_label="FLRT gross revenue (% of organic)", can_label="FLRT cannibalization (%)",
                inc_label="FLRT incremental net sales")


_OVL = {"us": _flrt(65, 76), "emea": _flrt(66, 77, 71), "latam": _flrt(67, 78, 72), "apac": _flrt(68, 79, 73)}
_GROW_ROW = {"us": 58, "can": 59, "emea": 60, "apac": 61, "latam": 62}
OVERLAY_TOTAL_LABEL = "Of which: FLRT incremental net sales"

SEGMENTS = [dict(key=k, name=n, backup_row=r, mode="growth", seeds=_by_period(_GROW_ROW[k]),
                 overlay=None) for k, n, r in _SEG]   # overlay off: thesis-specific

# ---------------------------------------------------------------- company-level volume x price (disclosed)
_SRC = "Source: FY2025 10-K, Item 7 (quarterly sales table); 1Q26 10-Q, Item 2"
_k = lambda d: {l: round(v / 1000, 3) for l, v in d.items()}      # thousands -> millions
_CASES = {"1Q-23": 182444, "2Q-23": 198406, "3Q-23": 203088, "4Q-23": 185303,
          "1Q-24": 211430, "2Q-24": 212194, "3Q-24": 219409, "4Q-24": 203630,
          "1Q-25": 213100, "2Q-25": 249336, "3Q-25": 258387, "4Q-25": 238132, "1Q-26": 274460}
_ALC_OTH = {"1Q-23": 50904, "2Q-23": 68384, "3Q-23": 49024, "4Q-23": 40037,
            "1Q-24": 61603, "2Q-24": 48567, "3Q-24": 45714, "4Q-24": 39995,
            "1Q-25": 40678, "2Q-25": 44379, "3Q-25": 39795, "4Q-25": 34904, "1Q-26": 32657 + 5260}
_PPC = {"1Q-23": 9.03, "2Q-23": 9.00, "3Q-23": 8.90, "4Q-23": 9.12, "1Q-24": 8.69, "2Q-24": 8.73,
        "3Q-24": 8.36, "4Q-24": 8.70, "1Q-25": 8.51, "2Q-25": 8.29, "3Q-25": 8.35, "4Q-25": 8.80,
        "1Q-26": 8.44}


def _flat(lo, base, hi):
    return {lab: (hi, base, lo) for lab in FC_Q + FC_A}


XCHECK = dict(
    title="ENERGY DRINK VOLUME & PRICING",
    other_label="Alcohol Brands & Other net sales", other_hist=_k(_ALC_OTH),
    other_seeds=_flat(-0.15, -0.10, -0.05),
    adj_label="Energy drink net sales",
    vol_label="Energy drink cases (mm, 192-oz equiv.)", vol_hist=_k(_CASES),
    vol_seeds={lab: (round(b + G_SPREAD, 3), b, round(b - G_SPREAD, 3)) for lab, b in
               ((l, round(max(0.15 * _fade(l), 0.03), 3)) for l in FC_Q + FC_A)},
    price_label="Avg. net sales per case ($)", price_reported=_PPC, source=_SRC,
)
DOMESTIC_KEY = "us"

# ---------------------------------------------------------------- margin / opex seeds
_ROW = dict(gm=13, dist_p=14, sell_p=15, sbc_p=16, oga_p=17)
_SPREAD = dict(gm=0.005, dist_p=-0.002, sell_p=-0.002, sbc_p=-0.001, oga_p=-0.002)  # bull direction


def _ratio(lab, row):
    return abs(H(lab, row)) / H(lab, 11)


def _same_q_py(lab):
    q, yy = lab.split("Q-")
    for y in (int(yy) - 1, int(yy) - 2):
        cand = f"{q}Q-{y:02d}"
        if cand in _cols and H(cand, 11) and H(cand, 13) and H(cand, 13) > 0:
            return cand
    return None


MARGIN_SEEDS = {}
for k, row in _ROW.items():
    d = {}
    for lab in FC_Q:
        b = round(_ratio(_same_q_py(lab), row), 4)
        d[lab] = (round(b + _SPREAD[k], 4), b, round(b - _SPREAD[k], 4))
    b = round(_ratio("FY-2025", row), 4)
    for lab in FC_A:
        d[lab] = (round(b + _SPREAD[k], 4), b, round(b - _SPREAD[k], 4))
    MARGIN_SEEDS[k] = d
MARGIN_NOTES = {"gm": "Base seed = same quarter last year; Bull/Bear +/-50 bps. Overwrite with thesis view",
                "dist_p": "Base seed = same quarter last year; Bull/Bear -/+20 bps"}

DA_SEED = round(sum(abs(H(l, 20)) for l in L4Q) / sum(H(l, 11) for l in L4Q), 4)
DA_NOTE = f"Seed = L4Q D&A / sales per BAM tab ({DA_SEED:.2%}). Stage 2: from PP&E schedule"
TAX_SEED = round(sum(abs(H(l, 24)) for l in L4Q) / sum(H(l, 23) for l in L4Q), 4)
TAX_NOTE = (f"Seed = L4Q effective tax rate per BAM tab ({TAX_SEED:.1%}); "
            "cross-check vs. FY25 10-K income tax note")

# ---------------------------------------------------------------- gross margin split (segment gross profit, 10-K / 10-Q)
# Alcohol Brands + Other segment gross profit ($000). 2023 quarters not reported by segment -> FY only.
# 2Q24 = 6M24 - 1Q24; 4Q = FY - 9M.
_GP_AO = {"1Q-24": 17773 + 1657, "2Q-24": (28293 + 3768) - (17773 + 1657), "3Q-24": 4728 + 2166,
          "4Q-24": (40723 + 7417) - (33020 + 5935), "1Q-25": 9267 + 1198, "2Q-25": 10736 + 1912,
          "3Q-25": 8315 + 2467, "4Q-25": (32417 + 6708) - (28319 + 5579), "1Q-26": 10510 + 1687,
          "FY-2023": 55248 + 7166}
GM_SPLIT = dict(
    a=dict(rb_key="x_adj", sales_label="Energy drinks", gp_label="Energy drinks", gm_label="Energy drinks GM %"),
    b=dict(rb_key="x_oth", sales_label="Alcohol Brands & Other", gp_label="Alcohol Brands & Other",
           gm_label="Alcohol Brands & Other GM %", gp_hist={k: round(v / 1000, 3) for k, v in _GP_AO.items()}),
)


def _seg_gm(lab, which):
    ns, gp = H(lab, 11), H(lab, 13)
    s_b = _k(_ALC_OTH)[lab]
    g_b = _GP_AO[lab] / 1000
    return (gp - g_b) / (ns - s_b) if which == "a" else g_b / s_b


def _seg_seeds(which, spread):
    d = {}
    for lab in FC_Q:
        q, yy = lab.split("Q-")
        src = f"{q}Q-{int(yy) - 1:02d}"
        if src not in _GP_AO or src == "1Q-26" and False:
            src = f"{q}Q-{int(yy) - 2:02d}"
        if lab == "1Q-27":
            src = "1Q-26"
        b = round(_seg_gm(src, which), 4)
        d[lab] = (round(b + spread, 4), b, round(b - spread, 4))
    fy = [f"{q}Q-25" for q in range(1, 5)]
    b = round(sum(_seg_gm(l, which) for l in fy) / 4, 4)
    for lab in FC_A:
        d[lab] = (round(b + spread, 4), b, round(b - spread, 4))
    return d


MARGIN_SEEDS["gm_a"] = _seg_seeds("a", 0.005)
MARGIN_SEEDS["gm_b"] = _seg_seeds("b", 0.02)

# ================================================================ STAGE 2 (schedules, balance sheet, cash flow)
import sys as _sys, os as _os
_sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__)))
import mnst_cf_data as _cfd

BS_ROW = dict(cash=122, ar=123, inv=124, prep=125, ptax=126, invest=128, ppe=129, dta=130, gi=131, oa=132,
              ap=136, accr=137, promo=138, drev_c=139, comp=140, itp=141, drev_lt=143, ol=144, debt=145, equity=147)
_R = BS_ROW
BS_LINES = [
    {"header": "Current assets"},
    dict(key="cash", label="Cash & short-term investments", row=_R["cash"], method="cash"),
    dict(key="ar", label="Accounts receivable, net", row=_R["ar"], method="days_sales", driver="dso"),
    dict(key="inv", label="Inventories", row=_R["inv"], method="days_cogs", driver="dio"),
    dict(key="prep", label="Prepaid expenses & other current assets", row=_R["prep"], method="days_sales", driver="dpp"),
    dict(key="ptax", label="Prepaid income taxes", row=_R["ptax"], method="flat"),
    dict(key="tca", label="Total current assets", total=["cash", "ar", "inv", "prep", "ptax"]),
    {"header": "_"},
    dict(key="invest", label="Investments", row=_R["invest"], method="flat"),
    dict(key="ppe", label="Property & equipment, net", row=_R["ppe"], method="ss:ppe_end"),
    dict(key="dta", label="Deferred income taxes", row=_R["dta"], method="flat"),
    dict(key="gi", label="Goodwill & intangible assets", row=_R["gi"], method="flat"),
    dict(key="oa", label="Other assets", row=_R["oa"], method="flat"),
    dict(key="ta", label="TOTAL ASSETS", total=["tca", "invest", "ppe", "dta", "gi", "oa"]),
    {"header": "_"},
    {"header": "#LIABILITIES & SHAREHOLDERS' EQUITY"},
    {"header": "Current liabilities"},
    dict(key="ap", label="Accounts payable", row=_R["ap"], method="days_cogs", driver="dpo"),
    dict(key="accr", label="Accrued liabilities", row=_R["accr"], method="days_sales", driver="dal"),
    dict(key="promo", label="Accrued promotional allowances", row=_R["promo"], method="days_sales", driver="dpa"),
    dict(key="drev_c", label="Deferred revenue", row=_R["drev_c"], method="flat"),
    dict(key="comp", label="Accrued compensation", row=_R["comp"], method="days_sales", driver="dcomp"),
    dict(key="itp", label="Income taxes payable & other", row=_R["itp"], method="flat"),
    dict(key="tcl", label="Total current liabilities", total=["ap", "accr", "promo", "drev_c", "comp", "itp"]),
    {"header": "_"},
    dict(key="drev_lt", label="Deferred revenue, non-current", row=_R["drev_lt"], method="flat"),
    dict(key="ol", label="Other liabilities", row=_R["ol"], method="flat"),
    dict(key="debt", label="Long-term debt", row=_R["debt"], method="ss:debt_end"),
    dict(key="tl", label="Total liabilities", total=["tcl", "drev_lt", "ol", "debt"]),
    {"header": "_"},
    dict(key="equity", label="Shareholders' equity", row=_R["equity"], method="ss:eq_end"),
    dict(key="tle", label="TOTAL LIABILITIES & EQUITY", total=["tl", "equity"]),
]
WC_DRIVERS = [
    dict(key="dso", label="Accounts receivable (days of sales)", bs="ar", base="sales"),
    dict(key="dio", label="Inventories (days of COGS)", bs="inv", base="cogs"),
    dict(key="dpp", label="Prepaid & other current assets (days of sales)", bs="prep", base="sales"),
    dict(key="dpo", label="Accounts payable (days of COGS)", bs="ap", base="cogs"),
    dict(key="dal", label="Accrued liabilities (days of sales)", bs="accr", base="sales"),
    dict(key="dpa", label="Accrued promotional allowances (days of sales)", bs="promo", base="sales"),
    dict(key="dcomp", label="Accrued compensation (days of sales)", bs="comp", base="sales"),
]
NWC_ASSETS, NWC_LIABS = ["ar", "inv", "prep"], ["ap", "accr", "promo", "comp"]

_d = lambda *k: ("data", list(k))
CF_SECTIONS = [
    ("OPERATING ACTIVITIES", [
        dict(key="ni", label="Net income (reported)", hist=("x", "ss", "rep_ni"), fcst=("x", "ss", "rep_ni")),
        dict(key="da", label="Depreciation & amortization", hist=("x", "pl", "da"), fcst=("x", "pl", "da")),
        dict(key="sbc", label="Stock-based compensation", hist=_d("SBC"), fcst=("x", "pl", "sbc")),
        dict(key="dtx", label="Deferred income taxes", hist=_d("DTX"), fcst=("bs", ["dta"], -1)),
        dict(key="imp", label="Impairments", hist=_d("IMP_GW", "IMP_PPE"), fcst=None),
        dict(key="onc", label="Other non-cash items", hist=_d("LEASE", "DISP", "BANG"), fcst=None),
        {"header": "Changes in operating assets & liabilities"},
        dict(key="d_ar", label="Accounts receivable", hist=_d("AR"), fcst=("bs", ["ar"], -1)),
        dict(key="d_inv", label="Inventories", hist=_d("INV"), fcst=("bs", ["inv"], -1)),
        dict(key="d_prep", label="Prepaid expenses & other assets", hist=_d("PREP"), fcst=("bs", ["prep", "oa"], -1)),
        dict(key="d_ptax", label="Prepaid income taxes", hist=_d("PTAX"), fcst=("bs", ["ptax"], -1)),
        dict(key="d_ap", label="Accounts payable", hist=_d("AP"), fcst=("bs", ["ap"], 1)),
        dict(key="d_accr", label="Accrued liabilities", hist=_d("ACCR"), fcst=("bs", ["accr"], 1)),
        dict(key="d_promo", label="Accrued promotional allowances", hist=_d("PROMO"), fcst=("bs", ["promo"], 1)),
        dict(key="d_comp", label="Accrued compensation", hist=_d("COMP"), fcst=("bs", ["comp"], 1)),
        dict(key="d_itp", label="Income taxes payable", hist=_d("ITP"), fcst=("bs", ["itp"], 1)),
        dict(key="d_ol", label="Other liabilities", hist=_d("OL"), fcst=("bs", ["ol"], 1)),
        dict(key="d_drev", label="Deferred revenue", hist=_d("DREV"), fcst=("bs", ["drev_c", "drev_lt"], 1)),
        dict(key="cfo", label="Cash from operating activities",
             total=["ni", "da", "sbc", "dtx", "imp", "onc", "d_ar", "d_inv", "d_prep", "d_ptax", "d_ap", "d_accr",
                    "d_promo", "d_comp", "d_itp", "d_ol", "d_drev"]),
    ]),
    ("INVESTING ACTIVITIES", [
        dict(key="capex", label="Capital expenditures", hist=_d("CAPEX"), fcst=("x", "ss", "capex", -1)),
        dict(key="intang", label="Additions to intangibles", hist=_d("INTANG"), fcst=("bs", ["gi"], -1)),
        dict(key="invest", label="Net (purchases) / sales of investments", hist=_d("SALES", "PURCH"),
             fcst=("bs", ["invest"], -1)),
        dict(key="acq", label="Acquisitions", hist=_d("ACQ"), fcst=None),
        dict(key="oinv", label="Other investing", hist=_d("PROC", "OTHA"), fcst=None),
        dict(key="cfi", label="Cash from investing activities", total=["capex", "intang", "invest", "acq", "oinv"]),
    ]),
    ("FINANCING ACTIVITIES", [
        dict(key="repo", label="Share repurchases", hist=("bam", 175), fcst=("x", "ss", "bb", -1)),
        dict(key="issue", label="Proceeds from stock issuance", hist=("bam", 173), fcst=("x", "ss", "eq_iss")),
        dict(key="debt", label="Net borrowings / (repayments)", hist=_d("STDEBT", "BORROW", "PAYCF", "ISSCOST"),
             fcst=("x", "ss", "debt_net")),
        dict(key="cff", label="Cash from financing activities", total=["repo", "issue", "debt"]),
    ]),
]
CF_Q = _cfd.quarterly()
CF_BEG = _cfd.BEG["2023"]
S2 = dict(GAAP_GP=_cfd.GAAP_GP, GAAP_OI=_cfd.GAAP_OI, GAAP_NI=_cfd.GAAP_NI)

# ---------------------------------------------------------------- Stage 2 starting values (from historicals)
_ACT = {l for l in _cols if isinstance(l, str) and (l[:2] in ("1Q", "2Q", "3Q", "4Q") or l.startswith("FY"))
        and (l.startswith("FY") and l <= "FY-2025" or l[-2:] in ("23", "24", "25") or l == "1Q-26")}


def _bal(lab, row):
    return H(lab, row) if not lab.startswith("FY") else H(f"4Q-{lab[-2:]}", row)


def _days(lab):
    return 365.0 if lab.startswith("FY") else 91.25


def _src(lab):
    if lab.startswith("FY"):
        return "FY-2025"
    if lab == "1Q-27":
        return "1Q-26"
    q, yy = lab.split("Q-")
    return f"{q}Q-{int(yy) - 1:02d}" if f"{q}Q-{int(yy) - 1:02d}" in _ACT else f"{q}Q-{int(yy) - 2:02d}"


_sales = lambda l: H(l, 11)
_cogs = lambda l: H(l, 11) - H(l, 13)
S2_SEEDS = {}
for _w in WC_DRIVERS:
    _base = _sales if _w["base"] == "sales" else _cogs
    S2_SEEDS[_w["key"]] = {l: round(_bal(_src(l), BS_ROW[_w["bs"]]) / _base(_src(l)) * _days(_src(l)), 1)
                           for l in FC_Q + FC_A}
S2_SEEDS["capex_p"] = {l: round(abs(H(_src(l), 168)) / _sales(_src(l)), 4) for l in FC_Q + FC_A}
S2_SEEDS["da_p"] = {l: round(abs(H(_src(l), 20)) / _sales(_src(l)), 4) for l in FC_Q + FC_A}
_prevq = {"2Q-25": "1Q-25", "3Q-25": "2Q-25", "4Q-25": "3Q-25", "1Q-26": "4Q-25"}
_y = sum(H(l, 22) / (H(_prevq[l], 122) + (H(_prevq[l], 128) or 0)) * 4 for l in L4Q) / 4
S2_SEEDS["yield"] = {l: round(_y, 4) for l in FC_Q + FC_A}
_bb = sum(-H(l, 175) for l in L4Q)
_fcf = sum((CF_Q[l]["CFO"] + CF_Q[l]["CAPEX"]) / 1000 for l in L4Q)
S2_SEEDS["bb_pct"] = {l: round(_bb / _fcf, 3) for l in FC_Q + FC_A}
_iss = sum(H(l, 173) for l in L4Q)
S2_SEEDS["eq_iss"] = {**{l: round(_iss / 4, 1) for l in FC_Q}, **{l: round(_iss, 1) for l in FC_A}}

# Stage 2 forecast mode: "hist_avg" (MNST dry run) or "blank" (case day / practice ticker)
S2_FORECAST = "hist_avg"
S2_MEDIAN_KEYS = ["bb_pct"]          # 2Q24 $3.7bn tender offer distorts a simple average
LAST_ACTUAL_LABEL = "1Q-26"
CAPEX_GUIDE = dict(by_period={l: 62.5 for l in ("2Q-26", "3Q-26", "4Q-26", "1Q-27")})
BUYBACK_AUTH = dict(label="1Q-26", value=400.0)
_CG = "1Q26 10-Q: capital expenditures expected to be less than $250.0mm through 3/31/27. Spread evenly over 2Q26-1Q27."
S2_NOTES = [("capex", l, _CG) for l in ("2Q-26", "3Q-26", "4Q-26", "1Q-27")] + [
    ("bb_auth", "1Q-26", "1Q26 10-Q: approximately $400.0mm remaining under repurchase authorizations as of 5/6/26.")]

# Share counts from the statements of stockholders' equity (thousands). Q4 = FY - 9M.
# 1Q24/2Q24/3Q24 10-Qs (2023 comparatives), 3Q25 10-Q (2025 and 2024), FY2025 10-K (FY23-FY25), 1Q26 10-Q.
SHARES_REPO = {"1Q-23": 1688, "2Q-23": 8, "3Q-23": 7294, "4Q-23": 11933 - 1688 - 8 - 7294,
               "1Q-24": 2151, "2Q-24": 58778, "3Q-24": 11299, "4Q-24": 72229 - 2151 - 58778 - 11299,
               "1Q-25": 302, "2Q-25": 0, "3Q-25": 428, "4Q-25": 1543 - 302 - 0 - 428, "1Q-26": 1793}
SHARES_ISS = {"1Q-23": 3704, "2Q-23": 877, "3Q-23": 229, "4Q-23": 8904 - 3704 - 877 - 229,
              "1Q-24": 2278, "2Q-24": 460, "3Q-24": 369, "4Q-24": 3737 - 2278 - 460 - 369,
              "1Q-25": 2366, "2Q-25": 1255, "3Q-25": 1027, "4Q-25": 6577 - 2366 - 1255 - 1027, "1Q-26": 1596}

# ================================================================ STAGE 3 (valuation)
VAL = dict(
    market=dict(
        px=dict(value=46.46, note="Close of $46.46 on 11/13/26 (YCharts)."),
        hi52=dict(value=50.17, note="52-week high as of 9/18/26 (Motley Fool)."),
        lo52=dict(value=31.51, note="52-week low as of 9/18/26 (Motley Fool)."),
        beta_raw=dict(value=0.45, note="5-year monthly beta (Yahoo Finance)."),
    ),
    split=dict(value=2.0, note="2-for-1 stock split effective 8/11/26 (3Q26 earnings release, Form 8-K)."),
    wacc=dict(
        rf=dict(value=0.0505, note="10-year US Treasury yield on 11/19/26 (Dow Jones, via Morningstar)."),
        erp=dict(value=0.042, note="Damodaran implied equity risk premium as of 10/1/26 (NYU Stern)."),
        kd=dict(value=None, note="No debt outstanding at 1Q26."),
    ),
    g=dict(value=0.03, note="Below the current 10-year Treasury yield (5.05%) and long-run nominal GDP growth."),
    w_ggm=0.5, probs=(0.25, 0.5, 0.25), ntm_fy=2027, dcf_years=[2026, 2027, 2028, 2029, 2030],
    bridge_years=[2026, 2027], snapshot_years=[2024, 2025, 2026, 2027, 2028, 2029, 2030],
    comps=[("Monster Beverage", "MNST", True), ("Celsius Holdings", "CELH", False),
           ("Keurig Dr Pepper", "KDP", False), ("Coca-Cola", "KO", False), ("PepsiCo", "PEP", False)],
)
