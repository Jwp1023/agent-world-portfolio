# Agent World

**A personal command center that runs nine specialized AI agents, built on Claude Code.** Each agent is a real, tool-using Claude Code session with its own workspace, memory and job: tracking coursework, drafting email in my voice, researching stocks, building Excel operating models from SEC filings, and pitching long/short ideas. They share one memory, hand work to each other, run on schedules, and ask me before doing anything risky.

I designed and directed the whole build, from product spec to architecture, pairing with Claude Code as my engineering partner. It runs every day on my Mac and phone.

![Agent World command center](docs/screenshots/headlines.jpg)

<sub>Screenshots use sample data.</sub>

---

## Why I built it

As a finance student I juggle class deadlines, recruiting outreach and equity research at the same time. Instead of one general chatbot, I wanted a team of narrow agents that each know their job, remember context, and work in the background, while keeping me in control of anything that leaves my computer.

## The agents

| Area | Agent | What it does |
|---|---|---|
| **Office** | **Market Watch** | Writes a condensed markets brief every day at 7 AM and 7 PM (snapshot, index and sector ranking, earnings, macro, catalysts, "what I'd memorize"), then quizzes me on it. |
| | **Ticker Lookup** | Buy-side style company brief: free price and fundamentals pulled by code (Yahoo, SEC EDGAR), then a 12-section analysis that separates FACT, STREET and OPINION. |
| | **Model Builder** | Turns 10-K/10-Q filings into a historical Excel operating model in my house style, via a Python/openpyxl engine. It plans first, asks me questions, then builds and QA-checks the workbook. |
| | **Pitch Thinker** | Generates long/short ideas with variant views, dated catalysts and "what kills it," keeps a watchlist, and can push a thesis into the model as new revenue drivers. |
| **School** | **Assignments** | Syncs Canvas (read-only, through the browser), shows what's due across classes, and coaches me rather than doing the work. |
| | **Email Helper** | Reads my school inbox, summarizes what I missed, and drafts replies in my writing style, learned from my sent mail. Draft-only by design: it never sends. |
| | **Networking** | Researches professionals from public pages, drafts outreach with my calendar availability, preps call questions, and nudges follow-ups. |
| **Home** | **Assistant** | General Q&A that knows the shared memory and routes to specialists. |
| | **Health Log** | Food, macro and workout log with USDA nutrition lookups; numbers typed in are logged by plain code with no AI cost. |

A **Headlines** side panel ranks hourly news on everything the agents follow (watchlist tickers, contacts' firms, upcoming deadlines) using a small model on a hard monthly budget.

## Screenshots

| Agent at work | Company research |
|---|---|
| ![Command center with a live agent](docs/screenshots/command-center-working.jpg) | ![Ticker Lookup](docs/screenshots/ticker-company.jpg) |
| **Coursework overview** | **Daily markets brief** |
| ![Assignments](docs/screenshots/assignments-overview.jpg) | ![Market Watch](docs/screenshots/market-watch.jpg) |
| **Ask-first approvals** | **On my phone** |
| ![Approval card](docs/screenshots/approval-card.jpg) | <img src="docs/screenshots/phone-hud.jpg" width="260" alt="Phone layout"> |

## How it works

```
 Browser (HUD, Next.js + React)            iPhone (PWA over Tailscale)
            │  REST + Server-Sent Events          │
            ▼                                     ▼
 ┌──────────────────────── Next.js server (local) ────────────────────────┐
 │ Agent registry ─► Runner ─► Claude Code CLI (stream-json, resumable)   │
 │                     │        └► Claude API fallback (Anthropic SDK)    │
 │ Scheduler (cron-style automations, catch-up, pause on usage limits)    │
 │ Permission hook ─► Allow/Deny cards + phone push (ntfy)                │
 │ Plain-code data: SEC EDGAR, Yahoo, Treasury, USDA, RSS feeds           │
 └────────────────────────────────────────────────────────────────────────┘
            │
            ▼
 ~/AgentWorld/<agent>/   one workspace per agent
 ~/AgentWorld/hive/      shared "hive mind": company dossiers, notes, handoff requests
```

**Agents are real Claude Code sessions, not prompt wrappers.** The runner spawns `claude -p` with streaming JSON output, resumes the same session for every chat, and gives each agent its own working folder, tool allowlist, model and effort level. Browser agents use Claude in Chrome to work in sites that have no API (Canvas, Outlook on the web). Everything streams live into the HUD's console and system log. Agents can draw charts in their replies: they write a small JSON spec and a dependency-free SVG renderer turns it into an interactive chart (hover readouts, legend, table view).

**Shared memory and handoffs.** Every agent reads a one-page index of a shared "hive" folder: company dossiers (with blocks that code keeps up to date), saved briefs and models, and an activity log. Agents can ask each other for work (for example, Pitch Thinker requests a deep brief from Ticker Lookup), and costly handoffs wait for my one-click approval.

**Human in the loop, by policy.** A Claude Code permission hook routes risky actions to an Allow/Deny card in the app and a push notification on my phone. A small policy engine (`install-check.ts`) parses shell commands so harmless local work and data downloads run freely, while installs, program downloads and anything outside the app's folders always ask. A separate privacy check keeps agents out of macOS-protected folders unless I name one in my message. Hard rules are built into each agent, for example the Email Helper only drafts and never sends.

**Cost-aware by design.** Plain TypeScript fetches every number it can for free (SEC filings, quotes, yields, nutrition data) before any model runs. Routine jobs use lighter models, deep work uses the strongest one, system prompts are kept stable for prompt caching, and per-run token and dollar usage is logged. When a usage limit hits, agents pause and resume the same session at reset instead of failing.

**Model Builder engine.** A Python/openpyxl build engine that reproduces a reviewed reference operating model cell for cell, plus QA checks (formula integrity, balance checks, color-coding rules) and headless LibreOffice recalculation.

## Tech stack

- **Frontend:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, a custom animated HUD
- **AI:** Claude Code CLI (agent sessions, tools, MCP, Claude in Chrome), Anthropic TypeScript SDK (API fallback, Haiku news ranking)
- **Backend:** Next.js route handlers, Server-Sent Events, a JSON file store, an in-process scheduler
- **Data:** SEC EDGAR (XBRL + filings), Yahoo Finance, U.S. Treasury, USDA FoodData Central, RSS
- **Modeling:** Python, openpyxl, LibreOffice (headless recalculation)
- **Ops:** macOS LaunchAgent auto-start, Tailscale for private phone access, ntfy push notifications, installable PWA

About 15,000 lines of TypeScript plus a Python modeling engine.

## Repository layout

```
src/app/                 HUD and one workspace page per agent; API routes under src/app/api/
src/components/          HUD (core, console, radar, headlines) and each agent's workspace UI
src/lib/agents/          Agent and automation registry (models, tools, schedules, prompts)
src/lib/server/          Runner, Claude Code engine, scheduler, approvals, hive memory, data fetchers
model-engine/            Python Excel model build engine, QA and recalculation
scripts/                 Mac auto-start, phone access and model setup scripts
docs/SETUP.md            Full setup and user guide
```

## Running it

Agent World runs locally on macOS with the Claude Code CLI signed in. See **[docs/SETUP.md](docs/SETUP.md)** for setup, configuration (`.env.example`) and a guide to every agent.

```bash
npm install
npm run dev        # http://localhost:3000
```
