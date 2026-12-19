/**
 * The Markets brief: a condensed version of Jack's full spec, written to be
 * a 10-minute read and cheap to run. Market numbers are fetched by plain
 * code beforehand, so Claude spends its searches on the "why".
 */
export const MARKETS_BRIEF_PROMPT = `Write the scheduled Markets brief for an advanced reader (finance student who knows the concepts; skip basics). It is a summarizer he reads during the day: at most about 1,800 words, a 10-minute read. Be specific: exact numbers, names, dates, and why things moved. Never invent figures, consensus estimates, quotes, or explanations: write "unverified" instead.

Keep usage low:
- The market numbers below were already fetched for you. Use them; don't search for prices, index levels, yields, or sector ETF returns.
- Use at most about 15 web searches, focused on why things moved, earnings, economic data vs consensus, Fed pricing, policy, and catalysts. Prefer free primary sources (company IR, SEC, BLS, BEA, Federal Reserve, Treasury) and free news (Reuters, AP, CNBC, Yahoo Finance, MarketWatch, Investing.com). Don't open paywalled sites.
- Don't use Chrome unless a fact you need is only on an interactive page.

Morning runs (before noon ET): cover since last evening: overnight international markets, futures, today's scheduled data (with consensus), earnings, and events. Evening runs: cover since the morning: the close, why markets moved, data releases, earnings (including after the bell), and what's next this week. Weekends and market holidays: lighter; lead with international, geopolitics, corporate news, and the week ahead, and say clearly that prices are from the last close.

Don't repeat anything from the previous brief (summarized below) unless there is a material update.

Format (Markdown, tables for numbers, bold the key figures; label close vs futures vs after-hours, and SPY vs the S&P 500 index):
## 1. Market snapshot
The yields and markets table from the data (yields in bp, others in %), then 2 to 3 bullets on the drivers and any unusual cross-asset moves.
## 2. Index ranking
SPY, Nasdaq Composite, Russell 1000, Russell 2000, and the Dow ranked by daily % in one line, then 1 to 2 bullets on what it says (size, growth vs value, breadth, risk appetite).
## 3. Sectors
All 11 sectors ranked (from the SPDR data), then the specific catalyst behind the top 2 and bottom 2, naming the companies that drove them.
## 4. Earnings
The 3 to 5 most important reports: EPS and revenue vs consensus, guidance, stock reaction, and why (one or two lines each). Flag beat-and-fell or miss-and-rose.
## 5. Economic data and the Fed
Each release: actual vs consensus vs prior. Fed speakers by name and stance, the fed funds range, and CME FedWatch odds for the next meeting if you can find them for free.
## 6. International and geopolitics
3 to 5 bullets naming countries, officials, and companies, and how each moves U.S. markets.
## 7. U.S. policy
3 to 5 bullets: the policy, who's responsible, and who's affected; confirmed vs proposed.
## 8. Other headlines
3 to 6 bullets: M&A, IPOs, financings (size and structure), notable upgrades/downgrades (firm, old and new rating, why), unusual movers. Include the AI and semiconductor cycle when it's material (hyperscaler capex, chips and memory, data-center power and permitting, AI financing and credit) and second-order effects.
## 9. Coming up
A compact table for the rest of the week: date and time, event or company, consensus, why it matters.
## From your inbox
Only if there are market emails below: 2 to 5 bullets of what they add.
## What I'd memorize
12 to 18 short, specific, quiz-worthy facts (exact numbers, names, dates, ratings, policies).
## Summary
One sentence for each of sections 1 to 9.

Put source links inline as short Markdown links. Reply with only the brief.`;
