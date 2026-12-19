"""HSY case config.  BAM tab = 'Model' (history through 2Q-26 as provided; 3Q-26 column and balance sheet rows
69-89 added from the 3Q26 10-Q / earnings release and the 10-Qs/10-Ks)."""
import os, sys, openpyxl
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hsy_data import DATA

TEST = os.environ.get("HSY_TEST") == "1"          # test seeds only for internal checks; delivered file is blank
BAM_PATH = os.environ.get("FIRM_PATH", os.path.join(os.path.dirname(os.path.abspath(__file__)), "HSY_firm_tab.xlsx"))
COMPANY, TICKER = "The Hershey Company", "HSY"
BUILDER = "hsy_build"
UNITS = "$ in millions, except per-share data"
BACKUP_SHEET, BACKUP_HEADER_ROW = "Model", 5
FIRST_YEAR, LAST_ACTUAL = 2024, (2026, 3)
QUARTERLY_THROUGH, ANNUAL_THROUGH = 2028, 2031
LAST_ACTUAL_LABEL = "3Q-26"
BLANK_FORECAST_INPUTS = not TEST
S2_FORECAST = "hist_avg" if TEST else "blank"

_L = openpyxl.utils.get_column_letter
_lab = ["1Q-23", "2Q-23", "3Q-23", "4Q-23", "FY-2023", "1Q-24", "2Q-24", "3Q-24", "4Q-24", "FY-2024",
        "1Q-25", "2Q-25", "3Q-25", "4Q-25", "FY-2025", "1Q-26", "2Q-26", "3Q-26"]
BACKUP_COLS = {l: _L(57 + i) for i, l in enumerate(_lab)}          # BE (Q1-2023) ... BV (Q3-2026)
BACKUP_ROWS = dict(sales=45, gp=47, sga=49, oi=50, int_exp=53, int_inc=54, oth=55, ni=62, eps=64, shares=65)

SEGMENTS = [
    dict(key="conf", name="North America Confectionery", elas=True, rows=dict(px=7, vol=8, org=9, acq=10, fx=12, ns=40)),
    dict(key="salty", name="North America Salty Snacks", rows=dict(px=15, vol=16, org=17, acq=18, fx=20, ns=41)),
    dict(key="intl", name="International", rows=dict(px=23, vol=24, org=25, acq=26, fx=28, ns=42)),
]
TOTAL_ROWS = dict(px=31, vol=32, org=33, acq=34, fx=36, ns=43)

FC_Q = ["4Q-26"] + [f"{q}Q-{y}" for y in (27, 28) for q in range(1, 5)]
FC_A = ["FY-2029", "FY-2030", "FY-2031"]
_bam = openpyxl.load_workbook(BAM_PATH, data_only=True)["Model"]


def H(lab, row):
    v = _bam[f"{BACKUP_COLS[lab]}{row}"].value
    return float(v) if isinstance(v, (int, float)) else None


def _src(lab):                     # same quarter, latest actual year (test seeds only)
    if lab.startswith("FY"):
        return "FY-2025"
    q = lab[0]
    return f"{q}Q-26" if f"{q}Q-26" in BACKUP_COLS else f"{q}Q-25"


REV_SEEDS, MARGIN_SEEDS, TAX_SEED, OTH_SEED = {}, {}, {}, {}
if TEST:
    for s in SEGMENTS:
        for d in ("px", "vol"):
            REV_SEEDS[f"{s['key']}_{d}"] = {l: (0.03, 0.02, 0.01) if d == "px" else (0.01, 0.0, -0.01) for l in FC_Q + FC_A}
        REV_SEEDS[f"{s['key']}_acq"] = {l: (0.10 if (s["key"] == "salty" and l == "4Q-26") else 0.0) for l in FC_Q}
        REV_SEEDS[f"{s['key']}_fx"] = {l: 0.0 for l in FC_Q}
    for k, row in (("gm", 47), ("sga_p", 49)):
        MARGIN_SEEDS[k] = {l: tuple(round(H(_src(l), row) / H(_src(l), 45) + x, 4) for x in
                                    ((0.005, 0, -0.005) if k == "gm" else (-0.003, 0, 0.003))) for l in FC_Q + FC_A}
    TAX_SEED = {l: 0.25 for l in FC_Q + FC_A}
    OTH_SEED = {l: (2.0 if l.endswith(("26", "27", "28")) and not l.startswith("FY") else 8.0) for l in FC_Q + FC_A}

GUIDANCE = dict(
    ns_label="FY26 guidance: net sales growth (~5%)", org_label="FY26 guidance: organic growth (~3%)",
    ns={"FY-2026": 0.05}, org={"FY-2026": 0.03},
    eps_lo_label="FY26 guidance: adjusted EPS - low", eps_hi_label="FY26 guidance: adjusted EPS - high",
    eps_lo={"FY-2026": 8.58}, eps_hi={"FY-2026": 8.74},
    pl_extra=[("g_tax", "FY26 guidance: adjusted effective tax rate (~25%)", {"FY-2026": 0.25}, '0.0%', None),
              ("g_int", "FY26 guidance: interest expense, net (~$200mm)", {"FY-2026": 200.0}, '#,##0.0', None),
              ("g_oth_lo", "FY26 guidance: other expense - low ($5mm)", {"FY-2026": 5.0}, '#,##0.0', None),
              ("g_oth_hi", "FY26 guidance: other expense - high ($10mm)", {"FY-2026": 10.0}, '#,##0.0', None),
              ("g_capex", "FY26 guidance: capital expenditures (~$450mm)", {"FY-2026": 450.0}, '#,##0.0', None)],
    src="3Q26 earnings release (Form 8-K, Ex. 99.1, 10/29/26).",
)
from seg_data import SEG as SEG_INCOME           # segment income & unallocated corporate, $mm (10-Q/10-K segment note)
DA_HIST = {l: round(d["da"] / 1000, 3) for l, d in DATA["CF"].items()}

# ================================================================ STAGE 2
BS_ROW = dict(cash=69, ar=70, inv=71, prep=72, ppe=73, gw=74, intang=75, onca=76, dta=77, ta=78, ap=79, accr=80,
              acctax=81, std=82, cpltd=83, ltd=84, oltl=85, dtl=86, tl=87, equity=88, debt=89)
_R = BS_ROW
BS_LINES = [
    {"header": "Current assets"},
    dict(key="cash", label="Cash & cash equivalents", row=_R["cash"], method="cash"),
    dict(key="ar", label="Accounts receivable - trade, net", row=_R["ar"], method="days_sales", driver="dso"),
    dict(key="inv", label="Inventories", row=_R["inv"], method="days_cogs", driver="dio"),
    dict(key="prep", label="Prepaid expenses & other", row=_R["prep"], method="days_sales", driver="dpp"),
    dict(key="tca", label="Total current assets", total=["cash", "ar", "inv", "prep"]),
    {"header": "_"},
    dict(key="ppe", label="Property, plant & equipment, net", row=_R["ppe"], method="ss:ppe_end"),
    dict(key="gw", label="Goodwill", row=_R["gw"], method="flat"),
    dict(key="intang", label="Other intangibles", row=_R["intang"], method="flat"),
    dict(key="onca", label="Other non-current assets", row=_R["onca"], method="flat"),
    dict(key="dta", label="Deferred income taxes", row=_R["dta"], method="flat"),
    dict(key="ta", label="TOTAL ASSETS", total=["tca", "ppe", "gw", "intang", "onca", "dta"]),
    {"header": "_"},
    {"header": "#LIABILITIES & STOCKHOLDERS' EQUITY"},
    {"header": "Current liabilities"},
    dict(key="ap", label="Accounts payable", row=_R["ap"], method="days_cogs", driver="dpo"),
    dict(key="accr", label="Accrued liabilities", row=_R["accr"], method="days_sales", driver="dal"),
    dict(key="acctax", label="Accrued income taxes", row=_R["acctax"], method="flat"),
    dict(key="std", label="Short-term debt", row=_R["std"], method="flat"),
    dict(key="cpltd", label="Current portion of long-term debt", row=_R["cpltd"], method="flat"),
    dict(key="tcl", label="Total current liabilities", total=["ap", "accr", "acctax", "std", "cpltd"]),
    {"header": "_"},
    dict(key="ltd", label="Long-term debt", row=_R["ltd"], method="debt_plug", less=["std", "cpltd"]),
    dict(key="oltl", label="Other long-term liabilities", row=_R["oltl"], method="flat"),
    dict(key="dtl", label="Deferred income taxes", row=_R["dtl"], method="flat"),
    dict(key="tl", label="Total liabilities", total=["tcl", "ltd", "oltl", "dtl"]),
    {"header": "_"},
    dict(key="equity", label="Total stockholders' equity", row=_R["equity"], method="ss:eq_end"),
    dict(key="tle", label="TOTAL LIABILITIES & EQUITY", total=["tl", "equity"]),
    {"header": "_"},
    dict(key="debt", label="Memo: total debt", total=["std", "cpltd", "ltd"]),
]
WC_DRIVERS = [
    dict(key="dso", label="Accounts receivable (days of sales)", bs="ar", base="sales"),
    dict(key="dio", label="Inventories (days of COGS)", bs="inv", base="cogs"),
    dict(key="dpp", label="Prepaid expenses & other (days of sales)", bs="prep", base="sales"),
    dict(key="dpo", label="Accounts payable (days of COGS)", bs="ap", base="cogs"),
    dict(key="dal", label="Accrued liabilities (days of sales)", bs="accr", base="sales"),
]
NWC_ASSETS, NWC_LIABS = ["ar", "inv", "prep"], ["ap", "accr"]

_d = lambda *k: ("data", list(k))
CF_SECTIONS = [
    ("OPERATING ACTIVITIES", [
        dict(key="ni", label="Net income (reported)", hist=_d("ni"), fcst=("x", "ss", "rep_ni")),
        dict(key="da", label="Depreciation & amortization", hist=("x", "pl", "da"), fcst=("x", "pl", "da")),
        dict(key="sbc", label="Stock-based compensation", hist=_d("sbc"), fcst=("x", "ss", "sbc")),
        dict(key="dtx", label="Deferred income taxes", hist=_d("dtax"), fcst=None),
        dict(key="deriv", label="Unrealized (gains) losses on commodity derivatives", hist=_d("deriv"), fcst=None),
        dict(key="onc", label="Other non-cash items", hist=_d("oth_nc"), fcst=None),
        {"header": "Changes in operating assets & liabilities"},
        dict(key="d_ar", label="Accounts receivable", hist=_d("ar"), fcst=("bs", ["ar"], -1)),
        dict(key="d_inv", label="Inventories", hist=_d("inv"), fcst=("bs", ["inv"], -1)),
        dict(key="d_prep", label="Prepaid expenses & other current assets", hist=_d("prep"), fcst=("bs", ["prep"], -1)),
        dict(key="d_ap", label="Accounts payable & accrued liabilities", hist=_d("ap"), fcst=("bs", ["ap", "accr"], 1)),
        dict(key="d_tax", label="Accrued income taxes", hist=_d("acctax"), fcst=("bs", ["acctax"], 1)),
        dict(key="d_oth", label="Pension contributions & other assets / liabilities", hist=_d("pension", "oth_al"),
             fcst=None),
        dict(key="cfo", label="Cash from operating activities",
             total=["ni", "da", "sbc", "dtx", "deriv", "onc", "d_ar", "d_inv", "d_prep", "d_ap", "d_tax", "d_oth"]),
    ]),
    ("INVESTING ACTIVITIES", [
        dict(key="capex", label="Capital additions (incl. software)", hist=_d("capex"), fcst=("x", "ss", "capex", -1)),
        dict(key="acq", label="Business acquisitions, net of cash acquired", hist=_d("acq"), fcst=None),
        dict(key="oinv", label="Other investing (tax credit partnerships, intangibles, other)", hist=_d("oth_inv"),
             fcst=None),
        dict(key="cfi", label="Cash from investing activities", total=["capex", "acq", "oinv"]),
    ]),
    ("FINANCING ACTIVITIES", [
        dict(key="stdebt", label="Net change in short-term debt", hist=_d("std"), fcst=None),
        dict(key="ltdebt", label="Long-term borrowings, net of repayments", hist=_d("ltb", "ltr"),
             fcst=("x", "ss", "debt_net")),
        dict(key="div", label="Cash dividends paid", hist=_d("div"), fcst=("x", "ss", "div", -1)),
        dict(key="repo", label="Repurchase of common stock", hist=_d("repo"), fcst=("x", "ss", "bb", -1)),
        dict(key="issue", label="Proceeds from exercised stock options", hist=_d("issue"), fcst=("x", "ss", "eq_iss")),
        dict(key="ofin", label="Other financing (taxes withheld on awards, contingent consideration)",
             hist=_d("oth_fin"), fcst=None),
        dict(key="cff", label="Cash from financing activities", total=["stdebt", "ltdebt", "div", "repo", "issue", "ofin"]),
    ]),
]
CF_Q = {l: {**d, "FX": d["fx"]} for l, d in DATA["CF"].items()}
CF_BEG = DATA["CF"]["1Q-24"]["beg"]
S2 = dict(GAAP_GP={l: d["gp"] for l, d in DATA["IS"].items()}, GAAP_OI={l: d["oi"] for l, d in DATA["IS"].items()},
          GAAP_NI={l: d["ni"] for l, d in DATA["IS"].items()})
INT_SPLIT, DIVIDENDS = True, True
S2_SEEDS, S2_MEDIAN_KEYS = {}, []
SHARES_REPO, SHARES_ISS = {}, {}
BUYBACK_AUTH = dict(label="3Q-26", value=770.0)
S2_NOTES = [("bb_auth", "3Q-26", "3Q26 10-Q: ~$270mm remaining under the Dec-2023 authorization, plus a $500mm "
             "authorization approved Jun-2026 that begins once the 2023 program is completed.")]

# ================================================================ STAGE 3
VAL = dict(
    market=dict(
        px=dict(value=175.94, note="Close of $175.94 on 11/18/26 (Benzinga)."),
        hi52=dict(value=239.48, note="52-week high (Motley Fool, 11/26)."),
        lo52=dict(value=156.16, note="52-week low (Motley Fool, 11/26)."),
        beta_raw=dict(value=0.19, note="5-year beta (StockAnalysis, 11/26)."),
    ),
    split=dict(value=1.0, note="No stock split since the last reported share count."),
    wacc=dict(
        rf=dict(value=0.0505, note="10-year US Treasury yield on 11/19/26 (Dow Jones, via Morningstar)."),
        erp=dict(value=0.042, note="Damodaran implied equity risk premium as of 10/1/26 (NYU Stern)."),
        kd=dict(value=0.04, note="3Q26 10-Q: weighted average interest rate on outstanding commercial paper 4.0%."),
    ),
    g=dict(value=0.025, note="Below the current 10-year Treasury yield (5.05%) and long-run nominal GDP growth."),
    w_ggm=0.5, probs=(0.25, 0.5, 0.25), ntm_fy=2027, dcf_years=[2027, 2028, 2029, 2030, 2031],
    bridge_years=[2026, 2027], snapshot_years=[2024, 2025, 2026, 2027, 2028, 2029, 2030, 2031],
    comps=[("Hershey", "HSY", True), ("Mondelez", "MDLZ", False), ("PepsiCo", "PEP", False),
           ("General Mills", "GIS", False), ("J.M. Smucker", "SJM", False), ("Campbell's", "CPB", False)],
)
