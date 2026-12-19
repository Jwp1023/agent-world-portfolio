import fs from "node:fs";
import path from "node:path";
import type { Manifest } from "./edgar";

/**
 * Small plain-code maps of a company's filings, so Model Builder jumps
 * straight to the tables it needs instead of searching 350 KB text files
 * (every chunk it reads stays in its context and is paid for again on each
 * later turn).
 *
 * - filings/INDEX.md: for each filing, the line numbers of the statements,
 *   segment note, MD&A revenue discussion, KPIs and non-GAAP tables.
 * - xbrl_core.csv: the ~40 core XBRL lines as one quarterly grid ($000).
 */

const SECTIONS: { key: string; re: RegExp }[] = [
  { key: "Income statement", re: /^(?:unaudited )?(?:condensed )?consolidated statements? of (?:operations|income|earnings|comprehensive (?:income|loss))/i },
  { key: "Balance sheet", re: /^(?:unaudited )?(?:condensed )?consolidated (?:balance sheets?|statements? of financial (?:position|condition))/i },
  { key: "Cash flow", re: /^(?:unaudited )?(?:condensed )?consolidated statements? of cash flows?/i },
  { key: "Segments", re: /segment (?:information|reporting|results)|reportable segments?$|^\d+\.\s*segment/i },
  { key: "Revenue note", re: /^(?:\d+\.\s*)?(?:revenue(?: recognition)?|disaggregation of revenue|net sales)$/i },
  { key: "Results of operations", re: /^results of operations|comparison of the (?:thirteen|twelve|sixteen|three|six|nine|fiscal)/i },
  { key: "KPIs", re: /key (?:performance|operating|business) (?:indicators|metrics|measures)|same[- ]restaurant sales|comparable (?:store|restaurant|sales)|average unit volume|operating weeks/i },
  { key: "Non-GAAP", re: /non-gaap|reconciliation of (?:net|gaap|adjusted)|adjusted ebitda|restaurant-level profit/i },
  { key: "Guidance / outlook", re: /^(?:fiscal \d{4} )?(?:outlook|guidance)|^\d{4} (?:outlook|guidance)/i },
  { key: "Share count / EPS", re: /^(?:net (?:income|loss) per share|earnings per share)/i },
  { key: "Debt", re: /^(?:\d+\.\s*)?(?:long-term )?debt$|credit (?:agreement|facility)$|^borrowings$/i },
  { key: "Peer group", re: /peer group|compensation peer|peer companies/i },
];

const MAX_HITS = 4;

/** Line numbers (1-based, as the Read tool counts) of each section in one filing's text. */
function indexText(text: string): Map<string, number[]> {
  const hits = new Map<string, number[]>();
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.length > 160 || /\|/.test(line)) continue; // headings are short, not table rows
    for (const { key, re } of SECTIONS) {
      if (!re.test(line)) continue;
      const list = hits.get(key) ?? [];
      // Skip table-of-contents repeats that sit right next to each other.
      if (list.length < MAX_HITS && (!list.length || i + 1 - list[list.length - 1] > 40)) list.push(i + 1);
      hits.set(key, list);
    }
  }
  return hits;
}

export function writeFilingIndex(dir: string, manifest: Manifest): void {
  const out: string[] = [
    "# Filing index",
    "",
    "Line numbers where each section starts in filings/*.txt (Read with offset = line, limit 60-120). Table-of-contents hits come first, so take the later number when two are listed.",
    "Find a specific number with: .venv/bin/python -I engine/filing_tools.py table <file> \"<heading regex>\"",
    "",
  ];
  for (const f of manifest.filings) {
    if (!f.text) continue;
    let text = "";
    try {
      text = fs.readFileSync(/*turbopackIgnore: true*/ path.join(dir, f.text), "utf8");
    } catch {
      continue;
    }
    const lines = text.split("\n").length;
    const hits = indexText(text);
    const parts = [...hits.entries()].map(([k, v]) => `${k} ${v.join(", ")}`);
    out.push(`## ${f.form} ${f.period ?? ""} (filed ${f.filed}) · ${path.basename(f.text)} · ${lines} lines${f.form === "8-K" && !f.exhibit ? " · no Exhibit 99.1 (cover page only)" : ""}`);
    out.push(parts.length ? parts.map((p) => `- ${p}`).join("\n") : "- (no headings found)");
    out.push("");
  }
  fs.writeFileSync(/*turbopackIgnore: true*/ path.join(dir, "filings", "INDEX.md"), out.join("\n"));
}

/** Preferred XBRL tags for each core line, first match wins. */
const CORE: [string, string[]][] = [
  ["Revenue", ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "SalesRevenueNet", "RevenueFromContractWithCustomerIncludingAssessedTax"]],
  ["Cost of revenue", ["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold"]],
  ["Gross profit", ["GrossProfit"]],
  ["SG&A", ["SellingGeneralAndAdministrativeExpense"]],
  ["G&A", ["GeneralAndAdministrativeExpense"]],
  ["R&D", ["ResearchAndDevelopmentExpense"]],
  ["D&A", ["DepreciationDepletionAndAmortization", "DepreciationAndAmortization", "DepreciationAmortizationAndAccretionNet"]],
  ["Total costs and expenses", ["CostsAndExpenses", "OperatingExpenses"]],
  ["Operating income", ["OperatingIncomeLoss"]],
  ["Interest expense", ["InterestExpense", "InterestExpenseNonoperating", "InterestIncomeExpenseNonoperatingNet"]],
  ["Pretax income", ["IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest", "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments"]],
  ["Income tax", ["IncomeTaxExpenseBenefit"]],
  ["Net income", ["NetIncomeLoss", "ProfitLoss"]],
  ["EPS diluted", ["EarningsPerShareDiluted"]],
  ["EPS basic", ["EarningsPerShareBasic"]],
  ["Diluted shares", ["WeightedAverageNumberOfDilutedSharesOutstanding"]],
  ["Basic shares", ["WeightedAverageNumberOfSharesOutstandingBasic"]],
  ["Cash", ["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"]],
  ["Short-term investments", ["ShortTermInvestments", "MarketableSecuritiesCurrent"]],
  ["Receivables", ["AccountsReceivableNetCurrent", "ReceivablesNetCurrent"]],
  ["Inventory", ["InventoryNet"]],
  ["Total current assets", ["AssetsCurrent"]],
  ["PP&E net", ["PropertyPlantAndEquipmentNet"]],
  ["Operating lease ROU assets", ["OperatingLeaseRightOfUseAsset"]],
  ["Goodwill", ["Goodwill"]],
  ["Intangibles", ["IntangibleAssetsNetExcludingGoodwill", "FiniteLivedIntangibleAssetsNet"]],
  ["Total assets", ["Assets"]],
  ["Accounts payable", ["AccountsPayableCurrent"]],
  ["Total current liabilities", ["LiabilitiesCurrent"]],
  ["Long-term debt", ["LongTermDebtNoncurrent", "LongTermDebt"]],
  ["Operating lease liabilities (LT)", ["OperatingLeaseLiabilityNoncurrent"]],
  ["Total liabilities", ["Liabilities"]],
  ["Total equity", ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"]],
  ["Cash from operations", ["NetCashProvidedByUsedInOperatingActivities"]],
  ["Capex", ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"]],
  ["Stock comp", ["ShareBasedCompensation", "AllocatedShareBasedCompensationExpense"]],
  ["Buybacks", ["PaymentsForRepurchaseOfCommonStock"]],
  ["Dividends paid", ["PaymentsOfDividends", "PaymentsOfDividendsCommonStock"]],
];

interface XbrlFile {
  periods?: Record<string, { fy?: number; fp?: string }>;
  series?: Record<string, { label?: string; unit?: string; values?: Record<string, { v: number; derived?: boolean }> }>;
}

export function writeXbrlCore(dir: string): void {
  let data: XbrlFile;
  try {
    data = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ path.join(dir, "xbrl_quarterly.json"), "utf8")) as XbrlFile;
  } catch {
    return;
  }
  const series = data.series ?? {};
  const periods = Object.keys(data.periods ?? {}).sort();
  if (!periods.length) return;
  const picked: { name: string; tag: string; values: Record<string, { v: number; derived?: boolean }>; usd: boolean }[] = [];
  const seen = new Set<string>();
  for (const [name, tags] of CORE) {
    const tag = tags.map((t) => `us-gaap:${t}`).find((t) => series[t] && Object.keys(series[t].values ?? {}).length);
    if (!tag) continue;
    const values = series[tag].values ?? {};
    const sig = JSON.stringify(values);
    if (seen.has(sig)) continue; // e.g. SG&A and G&A tagged with the same numbers
    seen.add(sig);
    picked.push({ name, tag: tag.replace("us-gaap:", ""), values, usd: series[tag].unit === "USD" });
  }
  // Keep quarter ends that most core lines report (drops odd one-off dates).
  const cols = periods.filter((p) => picked.filter((x) => x.values[p]).length >= Math.min(5, picked.length));
  const rows: string[] = [["Line", "XBRL tag", ...cols].map(csv).join(",")];
  for (const x of picked) {
    const cells = cols.map((p) => {
      const v = x.values[p];
      if (!v) return "";
      const n = x.usd ? v.v / 1000 : v.v;
      const shown = Number.isInteger(n) ? String(n) : n.toFixed(Math.abs(n) < 100 ? 2 : 1);
      return v.derived ? `${shown}*` : shown;
    });
    rows.push([x.name, x.tag, ...cells].map(csv).join(","));
  }
  const head = [
    "# Core XBRL lines by quarter end (columns are period-end dates). USD in $000 (shares and EPS as reported). * = derived (Q4 = FY - 9M or YTD differenced). Blank = not tagged as a quarter there (e.g. a 16-week Q1): read the filing.",
    "# Cross-check only: the filing documents are the source of record. Every other XBRL line is in xbrl_quarterly.json.",
  ];
  fs.writeFileSync(/*turbopackIgnore: true*/ path.join(dir, "xbrl_core.csv"), [...head, ...rows].join("\n") + "\n");
}

function csv(v: string): string {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** Writes both maps when they're missing (companies gathered before they existed). */
export function ensureDigests(dir: string): void {
  try {
    const manifest = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ path.join(dir, "manifest.json"), "utf8")) as Manifest;
    if (!fs.existsSync(/*turbopackIgnore: true*/ path.join(dir, "filings", "INDEX.md"))) writeFilingIndex(dir, manifest);
    if (!fs.existsSync(/*turbopackIgnore: true*/ path.join(dir, "xbrl_core.csv"))) writeXbrlCore(dir);
  } catch {
    /* no manifest yet */
  }
}
