# Agent World: setup and user guide

A personal command center for Claude agents. A glowing core sits in the middle, ringed by your agents in three groups: **School**, **Office**, and **Home**. Click an agent to open its console and talk to it like you'd talk to Claude Code. Some agents also run by themselves on a schedule and post results to the feed.

| Area | Agents |
|---|---|
| School | Assignments, Email Helper, Networking |
| Office | Market Watch, Ticker Lookup, Model Builder, Pitch Thinker |
| Home | Assistant, Health Log |

**What each agent is:** a full Claude Code session on your Mac. It remembers the conversation, can search the web, can browse with Claude in Chrome, and keeps its files in its own folder (`~/AgentWorld/<agent>`). Everything it does shows up live in the **System log**.

---

## Run it on your Mac

Agents run through **Claude Code** on your Mac, so every chat uses your Claude plan.

You only do steps 1 to 3 once. After that, skip to step 4 whenever you want to open Agent World.

### 1. Finish signing in to Claude Code

Open **Terminal** (press `⌘ + Space`, type *Terminal*, press Enter) and run:

```bash
claude
```

Pick a text style, then choose to sign in with your **Claude account** and finish in the browser window that opens. When you see the Claude Code prompt, type `/exit` and press Enter.

### 2. Download the code

The repository is private, so GitHub needs to know it's you. In Terminal, run these one at a time:

```bash
brew install gh
gh auth login
```

For `gh auth login`, answer: **GitHub.com** → **HTTPS** → **Yes** → **Login with a web browser**. Copy the code it shows, press Enter, and paste the code in the browser.

Then download Agent World into your home folder:

```bash
cd ~
gh repo clone Jwp1023/Agent-World
```

### 3. Install the app's parts

```bash
cd ~/Agent-World
npm install
```

This takes a minute. Warnings in yellow are normal.

### 4. Start Agent World

```bash
cd ~/Agent-World
npm run dev
```

When you see `Ready`, open **[http://localhost:3000](http://localhost:3000)** in your browser. Click an agent on the ring and send it a message.

Leave the Terminal window open while you use the app. To stop it, click on Terminal and press `Control + C`. Step 5 makes this automatic.

### 5. Make it start by itself (recommended)

Instead of keeping Terminal open, you can have your Mac run Agent World quietly in the background every time you log in. If `npm run dev` is still running, click its Terminal window and press `Control + C` first. Then run:

```bash
cd ~/Agent-World
npm run autostart
```

It takes a minute or two. When you see **✅ Agent World is running**, you can close Terminal. From now on, just open **[http://localhost:3000](http://localhost:3000)**. Bookmark it!

| To… | Run this (inside `~/Agent-World`) |
|---|---|
| Get the newest features | `npm run autostart:update` |
| Check that it's running | `npm run autostart:status` |
| Turn auto-start off | `npm run autostart:off` |

> Keep the Agent-World folder in your home folder (`~/Agent-World`). macOS doesn't let background apps read your Desktop, Documents or Downloads folders.

### Getting new changes later (without auto-start)

If you didn't set up auto-start, pull new features and restart like this:

```bash
cd ~/Agent-World
git pull
npm install
npm run dev
```

### If something goes wrong

| What you see | What to do |
|---|---|
| "Claude Code isn't signed in" | Run `claude` in Terminal and sign in (step 1). |
| "Claude Code isn't installed on this computer" | Run `claude --version` in Terminal. If that fails, reinstall Claude Code. If it works, run `npm run autostart` again. |
| "Blocked by your access setting: …" | The agent tried something Standard access doesn't allow. See [What agents can do](#what-agents-can-do). |
| Chrome steps fail | Set up Claude in Chrome (below), or put `AGENT_CHROME=off` in `.env.local`. |
| `command not found: npm` | Node.js isn't installed. Run `brew install node`. |
| The page won't load | Run `npm run autostart:status` to see what's wrong. |
| "Something is already using port 3000" | Another copy is running. Close the Terminal window running `npm run dev` (press `Control + C`), then try again. |

---

## Using Agent World

- **Chat:** click an agent on the ring (or in the Agents list). Its console opens below the core. While it works, its node pulses, a beam connects it to the core, and each step appears as a line like `✓ WebSearch S&P 500 today`.
- **Memory:** each agent keeps its own ongoing session, even after a restart. Click **New session** to start fresh.
- **Files:** agents save files (like `canvas.json` or `health-log.csv`) in `~/AgentWorld/<agent-id>`. Open that folder in Finder anytime.
- **Automations:** listed on the right. **Run now** runs one immediately; **Pause** stops the schedule. Results land in the **Feed**; click one to read it.

The built-in automations are the **Markets brief** (daily at 7 AM and 7 PM), the **Canvas sync** (daily at 6:30 AM and 5:30 PM), and the **Email check** (daily at 7 AM, 12 PM, 5 PM, and 10 PM), all on Indianapolis time. They only run while Agent World is running, so turn on auto-start (step 5). If your Mac was asleep, a missed run catches up when it wakes, for up to an hour.

## Assignments (Canvas)

Click **Assignments** (ASN) on the ring and its own page opens:

- **Overview:** everything due in the next 14 days, grouped by day, plus a card for each class. A **Study planner** chat on the right helps you plan across classes.
- **A tab for each class:** this semester's classes, plus **IMW** and **Fa26: Knall-Cohen Fund: 9422**, which always get a tab. Each tab shows what's next in class (from Modules and announcements), what's due, how the class works, the modules (the current one is marked NOW), recent announcements, and a **coach chat** just for that class.
- **Coach chats only run when you send a message.** Each class keeps its own conversation. The coach explains, quizzes, and reviews your work rather than writing it for you, and it never submits anything in Canvas.

It stays up to date through Chrome:

- **The Canvas sync** runs at 6:30 AM and 5:30 PM. The Assignments agent opens Canvas in Chrome, where you're signed in, and reads each class: due dates for the next 3 weeks, modules, announcements and the syllabus. It saves them to `canvas.json` in `~/AgentWorld/school-assignments`. You can watch it work in Chrome. It only reads and never submits or changes anything. It needs Chrome open with the Claude extension (see below) and you signed in to Canvas. Press **Sync Canvas now** on the Assignments page anytime. It always runs on your Claude plan, because the API can't use Chrome.
- **Optional extra: the Canvas calendar feed.** If you'd like due dates refreshed every 15 minutes between syncs without using Claude, add your Calendar Feed link (Canvas → Calendar → **Calendar Feed**, bottom right) to `.env.local` as `CANVAS_ICAL_URL=` and run `npm run autostart:update`. Treat the link like a password. You can skip this; the Chrome sync already covers due dates.

Until Spring 2027 classes are posted, the sync shows only the two pinned pages. To change the term or the pinned classes, edit `src/lib/canvas/sync-prompt.ts`.

## Email Helper (Outlook)

Click **Email Helper** (EML) on the ring and its own page opens:

- **Since you last looked:** a short summary of new mail, what's worth noting, and your free times when a reply involves scheduling.
- **Drafts to review:** every email that needs a reply gets one draft written in your style. Click it to read the draft, **Copy draft**, or **Open in Outlook**, then paste and send it yourself. **Mark done** clears it. **Updates** holds emails that need an action or are just good to know.
- **Chat:** with an email selected, the chat reworks that draft ("make it shorter", "add my availability"). With nothing selected, it writes new emails, like networking outreach, and checks your Outlook calendar for real free times.

**It never sends.** Email Helper only reads Outlook. It never sends, replies, forwards, or saves a draft in Outlook; drafts live only in Agent World. The one change it makes: opening an unread email marks it read, so it marks it unread again afterward.

**Your writing style:** the first style guide was learned from your Sent Items on Dec 14 and saved in `~/AgentWorld/school-email/style-guide.md`. Each email check refreshes it when it's more than a week old, and **Relearn now** refreshes it anytime. Click **View guide** to read it; you can also edit the file.

**How it reads mail:** 4 times a day (and when you press **Check now**), it opens Outlook on the web in Chrome, reads your unread mail from the last 24 hours, and saves `inbox.json`. It needs Chrome open with the Claude extension and you signed in to Outlook (outlook.office.com). It always runs on your Claude plan, because the API can't use Chrome.

## Market Watch

Click **Market Watch** (MKT) on the ring. A condensed brief (about a 10-minute read) arrives at **7 AM and 7 PM every day**: snapshot table, index ranking, all 11 sectors, earnings, economic data and the Fed, international, U.S. policy, other headlines, what's coming up, anything market-related from your inbox, a **What I'd memorize** list, and a one-line summary per section. Weekends are lighter.

- **Latest** shows the newest brief; **Past updates** lists every day with a button for each 7 AM and 7 PM brief.
- **Ask or quiz me:** the chat knows every saved brief. Say "quiz me" to practice.
- **Brief me now** runs one immediately.

To keep usage low, plain code (no Claude) fetches the numbers first: Treasury yields from the U.S. Treasury's daily yield curve, and indexes, futures, oil, VIX, the dollar, and sector ETFs from Yahoo Finance's free quotes. Claude then spends a capped number of web searches on why things moved, using free sources only. Market emails come from Email Helper's checks, so nothing opens Outlook twice. Briefs are saved in `~/AgentWorld/office-markets/reports/`.

## Ticker Lookup

Open **TKR** on the HUD (or go to `/tickers`). On the **Start** tab, type a ticker or company name plus any angle, thesis, or question, like `NVDA is data center growth peaking into 2027?`. Each company gets its own tab with:

- **Numbers, free:** price, 1M/3M/YTD/1Y vs its sector ETF and SPY, 52-week range, market cap, the last 4 quarters of GAAP revenue/margins/EPS, and recent filings. Plain code pulls these from Yahoo Finance and SEC EDGAR, so they cost no Claude usage. **Update numbers** refreshes them.
- **Quick brief** (written automatically, Sonnet, about 5 searches): snapshot, story, latest quarter, Street view, catalysts, Top 5, open questions, sources.
- **Go deep** (Opus, 15 to 25 searches): all 12 sections of the analyst spec, including a test of your thesis. It builds on the Quick brief.
- **Ask about this company:** a chat that already knows the briefs and numbers.

One-time setup: the SEC asks tools to identify themselves, so add your name and email to `.env.local`:

```
SEC_USER_AGENT="Your Name your@email.com"
```

Fields that are usually paywalled (estimate revisions, borrow cost, full transcripts) are flagged with where to get them.

## Model Builder

Open **MDL** on the HUD (or `/models`), or press **Build model →** on a Ticker Lookup tab. Each company gets its own tab with three steps:

1. **Filings (free):** plain code downloads the last 3 10-Ks, every 10-Q since, each quarter's 8-K earnings release (Exhibit 99.1), and the latest proxy from SEC EDGAR, plus every XBRL line turned into quarters. No Claude usage.
2. **Plan + questions (Opus, short):** it reads the filings and proposes the revenue build, timeline, comps, and any questions. Answer them in the company's chat.
3. **Excel model (Opus, the expensive step, often an hour):** press **Build model**. It builds the historical operating model with your build engine (`model-engine/`) following `model-engine/MODEL_BUILDER_PROMPT.md`, checks it (0 formula errors, balance check 0, no comments, forecast inputs blank), and lists sources in **Delivery notes**. Download the .xlsx from the tab.

One-time setup on your Mac:

```
brew install --cask libreoffice   # recalculates workbooks to check them
npm run model:setup               # private Python + openpyxl for Model Builder
```

It also needs `SEC_USER_AGENT` in `.env.local` (see Ticker Lookup). Model Builder is the only agent allowed to run commands, and only its own Python (`.venv/bin/python`) inside `~/AgentWorld/office-model`.

## Pitch Thinker

Open **PCH** on the HUD (or `/pitch`).

- **Brainstorm** (Sonnet): give a theme, a macro view, a constraint, or nothing, and get Round 1 idea cards.
- **Dig into a company:** type a ticker to open its own chat (Opus): Round 1 ideas, then develop the one you pick (Round 2). The chat saves the thesis, dated catalysts, and model inputs to the company's shared dossier, shown beside the chat.
- **Watchlist:** every company you open, with price and day change (free, plain code), the thesis, the next dated catalyst (highlighted when it's 3 days out or less), and whether there's a brief and a model.
- **Thesis → model:** Model Builder fills the yellow inputs from the dossier's model inputs in a copy (`<TICKER>_Thesis.xlsx`); the clean template is never changed.

## Use it on your iPhone

Agent World keeps running on your Mac; your iPhone opens it privately through **Tailscale** (free). Only devices signed in to your Tailscale account can reach it, over HTTPS. It is never open to the Wi-Fi network or the internet.

One-time setup:

1. **Mac:** install Tailscale from the Mac App Store, open it from the menu bar, and sign in.
2. **iPhone:** install Tailscale from the App Store and sign in with the **same account**. Leave the VPN switch on.
3. **Mac, in Terminal:** `cd ~/Agent-World && npm run phone`
   - The first time, Tailscale may print a link to turn on HTTPS for your account. Open it, click **Enable**, and run `npm run phone` again.
   - It prints an address like `https://your-mac.tail1234.ts.net`.
4. **iPhone:** open that address in **Safari**, tap **Share → Add to Home Screen**. You now have an Agent World app icon.

It keeps working after restarts. Your Mac has to be on and awake (System Settings → Battery → Options → "Prevent automatic sleeping when the display is off" while plugged in helps). To stop sharing: `npm run phone:off`.

On a phone, the HUD shows the agent list, chat, Headlines and automations in one column; tapping an agent opens its chat. Allow/Deny cards and sign-in banners show there too, so you can answer an approval push from your phone.

## Sign-in alerts

Agents that use Chrome (Assignments, Email Helper, Networking, and others) never sign in for you. When one hits a sign-in page, an expired session or a two-factor prompt, it stops and Agent World alerts you:

- A **banner on every Agent World page** with an **OPEN** button for that site. It clears by itself the next time that agent gets through, or press **Done**.
- A **Mac notification** with a sound.
- **Optional iPhone push** through the free **ntfy** app. Install ntfy from the App Store, tap **+**, and subscribe to a long, random topic name only you know, like `agentworld-7f3k9q2x`. Put the same name in `.env.local` as `NTFY_TOPIC=agentworld-7f3k9q2x`, then run `npm run autostart:update`. Anyone who knows the topic name can read these alerts, so keep it hard to guess. The alerts only name the site, never anything private. The same push also tells you when an agent is waiting for your **Allow / Deny** (it names the agent and the kind of action, not the command).
- **Phone updates** come through the same ntfy topic. You get one push when the market brief is ready (its first summary line), when new email needs you (counts only, never senders or contents), when Canvas work is due within a day (titles), and when a model plan, model build, deep brief, or networking draft is ready. Each item only pushes once. Updates don't show Mac banners. Tapping one opens the page once you've opened Agent World on your phone through Tailscale (or set `AGENT_WORLD_URL`). Turn them off with `NTFY_UPDATES=off`.

## Headlines (side tab)

The right side of the HUD opens on **Headlines** (the System log is the tab next to it). It updates every hour on the hour from 8 AM to 7 PM (Indianapolis time), stays quiet overnight, and at 8 AM runs one **overnight update** covering everything since 7 PM (those headlines carry an OVERNIGHT tag). Each update:

- Plain code pulls free feeds: news for every company the agents follow (Pitch Thinker watchlist, Ticker Lookup, Model Builder), new SEC filings for them, 5%+ daily moves, news about your networking contacts' firms (firm names only), assignments due in the next 24 hours, and general top news (business, world, US, tech, markets, the Fed).
- **Haiku** then drops the noise, scores each story for you, marks real breaking news, and writes one line per headline. It runs on your Claude Console credit (`ANTHROPIC_API_KEY` in `.env.local`), never your Claude plan, and stops at **$3 a month** (change with `HEADLINES_BUDGET`). A run costs well under a cent. With no key, or once the cap is hit, code ranks the headlines instead.
- Newest is on top, older below; **YOUR WORLD** and **GENERAL** filter them. Clicking a headline opens the article. ↻ refreshes now.

## Health

Open **Health** from the HUD (Home area). It's an Ask Anything that specializes in food, macros, training, recovery and supplements, beside a log of your day.

- **Log by chatting:** "2 eggs and toast for breakfast", "push day 60 min, bench 3x8 @185", "took creatine", "weighed 182.4". When you don't give macros, it looks them up in USDA FoodData Central (free) or the restaurant's nutrition page and says which.
- **Quick add:** type a food with numbers ("Greek yogurt 1 cup, 150 cal, 20p 8c 4f") and it's logged instantly by plain code, with no Claude usage. Without numbers, it goes to the chat.
- **The page:** today vs your targets (calories, protein, carbs, fat, fiber), the food log by meal, workouts, weight, a supplement checklist, and the last 7 days. Use ‹ › to look at or fix another day.
- The chat runs on Sonnet at low effort to keep usage down. Health details stay out of the shared memory unless you ask. It isn't a doctor and will say so for anything medical.
- The log lives in `~/AgentWorld/.system/health.json`.

## Shared memory and handoffs ("hive mind")

All agents share `~/AgentWorld/hive/`: `INDEX.md` (a one-page summary every agent sees), `about-jack.md`, one dossier per company in `companies/`, copies of briefs and model notes in `files/`, and an activity log. Code updates the dossiers when a brief or model finishes; agents add theses, catalysts, and notes. Agents read full files only when needed, so it adds little usage.

Agents can ask each other for work (for example, Pitch Thinker asks Ticker Lookup for a brief). Quick briefs start automatically; deep briefs and anything in Model Builder show an **Agent requests** bar on the HUD and Pitch Thinker with Approve and Decline.

## Keeping usage low

Everything runs on your Claude plan, and the scheduled jobs are tuned to use as little of it as possible:

- **Lighter model for routine jobs:** the Markets brief, Canvas sync, and Email check run on Sonnet (lower effort where it's routine). Your chats still use your normal model.
- **Plain code first:** market numbers, the Canvas calendar feed, and email bookkeeping are handled without Claude.
- **No duplicate browsing:** market emails are picked up during the Email check; Canvas details sync twice a day, not on every page load.
- **Chats only run when you send a message.**

To see how much of your plan you've used, run `claude` and type `/usage`. For a day-by-day breakdown, the free, open-source **ccusage** tool reads Claude Code's local logs (it only reads them, and changes nothing): run `npx ccusage@latest`. To change a job's model or schedule, edit its entry in `AUTOMATIONS` in `src/lib/agents/registry.ts`.

Your Console API key isn't used by any of the current automations (they all need Chrome or are tuned for the plan). It stays as a fallback for chats if Claude Code is ever unavailable.

## Networking

Click **Networking** (NET) on the ring:

1. **+ Add person:** name, email, and how you found them (defaults to the IMW alumni database). Optionally add the firm and what you want to learn.
2. The agent **researches them from public pages only**: firm bios, published research, news, and alumni pages. It never signs in to LinkedIn and skips personal social media.
3. You get an **outreach email in your style** (the same style guide Email Helper uses), with your real free times pulled from your Outlook calendar in your usual "Week of…" format. **Copy email**, send it from Outlook yourself, then press **I sent it**.
4. **For the call:** a short intro you can say at the start, plus your usual questions tailored to them, each with follow-ups.
5. Move people through **Outreach drafted → Sent → Chat booked → Thank-you sent**. Anyone still at Sent after a week with no chat booked shows up under **Follow up**.
6. After the chat, paste your notes into **Notes from the chat**, then ask that person's chat to **draft your thank-you**.

Each person has their own chat for reworking the outreach, follow-ups, or call prep. Research runs one person at a time on your Claude plan, and needs Chrome open for the calendar.

## What agents can do

You chose **Standard** access, set loose: agents do their work without asking. That covers searching and reading the web, Claude in Chrome (including file uploads), connectors, reading and changing files anywhere (including other agents' folders), any Terminal command or Python script, sending requests, and downloading data (JSON, HTML, PDFs, spreadsheets) into `~/AgentWorld` or temp files.

**The only things that ask you first** are putting something new onto your Mac:

- installing software: `brew`, `pip`, `npm`/`yarn`/`pnpm`, `npx`, `gem`, `cargo`, `go install`, `sudo`, `.dmg`/`.pkg` installers
- downloading code or files with `git clone`, `gh release download`, `scp`, `yt-dlp` and similar
- a download saved outside `~/AgentWorld` and temp (for example into Downloads or Desktop)
- a download of a program or archive (`.dmg`, `.pkg`, `.zip`, `.sh`…), or a download piped straight into a shell
- changing places software installs itself or starts from (Applications, LaunchAgents, `~/.zshrc`, crontab…)
- `~/AgentWorld/.system`, Agent World's private settings, since they hold the key that answers these prompts

When that happens the agent pauses and you get:

- an **Allow / Deny card** at the top right of every Agent World page, showing exactly what it wants to run
- a **Mac notification**, and an **iPhone push** if you set up ntfy (see [Sign-in alerts](#sign-in-alerts); the same `NTFY_TOPIC` is used)

The push can't approve anything by itself: open Agent World on your Mac, or on your iPhone if you set up [phone access](#use-it-on-your-iphone), to answer. If you don't answer within 10 minutes, it counts as **Deny** and the agent finishes without it (change the wait with `APPROVAL_WAIT_MINUTES=20`). Scheduled jobs ask the same way, so a 7 AM job may wait for you.

**SEC data:** agents reach SEC EDGAR through Agent World's built-in helper (`http://127.0.0.1:3000/api/sec/…`), which always sends your `SEC_USER_AGENT` and stays under SEC's rate limit.

This needs Claude Code 2.1.295 or newer (run `claude update` once if yours is older). To turn the prompts off and simply block those actions, add `AGENT_APPROVALS=off` to `.env.local`.

**Mac privacy pop-ups:** agents stay out of the folders macOS guards with its own "would like to access…" prompts: your Desktop, Documents, Downloads, Music, Pictures/Photos, Movies, iCloud Drive/OneDrive, `~/Library` and external drives, plus any search across your whole home folder. Agent World turns those tool calls down on the spot (no card, no Mac prompt) and tells the agent to work in `~/AgentWorld` instead. If you want an agent to use a file there, name the folder in your message ("the PDF in my Downloads") and it's open for that reply, or just attach the file with 📎. To turn this off, add `AGENT_PRIVACY=off` to `.env.local`.

To allow more, edit `.env.local` (create it with `cp .env.example .env.local`), then run `npm run autostart:update`:

- **Allow one tool without asking:** `AGENT_ALLOWED_TOOLS=mcp__gmail` (use the tool name shown on the Allow/Deny card; separate several with commas)
- **Auto mode:** `AGENT_ACCESS=auto` lets Claude Code's safety check approve routine actions and block risky ones, if your plan offers it.
- **Full access:** `AGENT_ACCESS=full` lets agents do anything without asking. Only use this if you're comfortable with that.

## Set up Claude in Chrome

1. Install the **Claude** extension from the Chrome Web Store and sign in with the same Claude account.
2. Keep Chrome open while agents browse.

Agents with Chrome turned on: Assignments, Email Helper, Networking, Market Watch, Ticker Lookup, Assistant. If you don't use Chrome, add `AGENT_CHROME=off` to `.env.local`.

## Connectors (Gmail, Calendar, and more)

Agents use the connectors you've set up for Claude Code. Add one in Claude Code (run `claude`, then `/mcp`) or connect it in your Claude account settings. Then allow it with `AGENT_ALLOWED_TOOLS` as described above.

## Use your Claude Console credit

If you have API credit in the [Claude Console](https://platform.claude.com), Agent World uses it for the **Headlines** side tab (Haiku, capped at $3 a month) and, optionally, for automations that don't need Chrome. Chats always stay on your plan.

1. In the Console, click **Create key**, choose **Somewhere else** ("Use an API key"), name it "Agent World", and copy it. Never paste the key into a chat.
2. In Terminal:
   ```bash
   cd ~/Agent-World
   cp .env.example .env.local
   open -e .env.local
   ```
3. TextEdit opens. Paste the key right after `ANTHROPIC_API_KEY=` (no spaces), save, and close.
4. Restart: `npm run autostart:update`.

Right now every automation is set to run on your plan (see **Keeping usage low**), so the key only matters if you add an automation without `engine: "plan"`, or as a fallback for chats when Claude Code isn't available. API runs can search the web but can't use Chrome or your files. The Console shows your exact usage. Delete the key from `.env.local` anytime.

## What it can't do (yet)

- **It works only on your Mac.** Agent World needs Claude Code, your sign-in, and your Chrome, so it isn't a website you can open from your phone.
- **Automations need Agent World running.** They don't run while your Mac is off. A run missed while it's asleep catches up for up to an hour.
- **Agents can't ask you for permission mid-task.** Anything outside your access setting is declined, and the agent tells you which tool was blocked.
- **Chrome browsing needs the Claude extension and an open Chrome window.**

---

## How the code is organized

```
scripts/autostart/            Mac auto-start scripts (npm run autostart)
src/
  instrumentation.ts          Starts the automation scheduler with the server
  app/
    page.tsx                  The HUD
    assignments/page.tsx      The Assignments workspace (overview + a tab per class)
    email/page.tsx            The Email Helper workspace (summary, drafts, chat)
    network/page.tsx          The Networking workspace (people, research, outreach, questions)
    markets/page.tsx          The Market Watch workspace
    api/network               Add people, research queue, stages, notes
    api/email                 New mail, drafts, and your style guide; POST marks an email done
    api/assignments           Due dates (calendar feed) and class details (canvas.json)
    api/agents/[id]/chat      Sends a message to an agent and streams its activity
    api/agents/[id]           An agent's saved conversation; DELETE starts a new session
    api/automations/[id]      Run, pause, or resume an automation
    api/state                 Everything the HUD shows
    api/events                Live system log (Server-Sent Events)
  components/hud/             Core orb and ring, console, radar, waveform
  components/assignments/     The Assignments workspace
  components/email/           The Email Helper workspace
  components/network/         The Networking workspace
  components/markets/         The Market Watch workspace (latest brief, past updates, quiz chat)
  lib/markets/prompt.ts       The condensed Markets brief instructions
  lib/server/market-data.ts   Fetches quotes, sector ETFs, and Treasury yields with plain code
  lib/server/markets.ts       Builds each brief's prompt and saves briefs by day
  lib/network/                Research prompt, your question template, shared types
  lib/server/network.ts       Contacts, the research queue, and each person's chat context
  lib/email/                  Email check and style prompts, first style guide, shared types
  lib/server/email.ts         Reads inbox.json, keeps the drafts archive, builds each draft chat's context
  lib/canvas/                 Calendar feed parser, Canvas sync instructions, shared types
  lib/server/canvas.ts        Reads the calendar feed and canvas.json; builds each class's coach context
  lib/agents/registry.ts      ← Every agent and automation lives here
  lib/server/claude-code.ts   Runs an agent as a Claude Code session (your Claude plan)
  lib/server/api-engine.ts    Runs an agent through the Claude API (your Console credit)
  lib/server/runner.ts        Picks the engine, saves conversations, logs activity
  lib/server/scheduler.ts     Runs automations on time
```

### Adding an agent or automation

Open `src/lib/agents/registry.ts`:

- **New agent:** copy an entry in `AGENTS`. Give it an `id`, a 3-letter `code` for its node, an `area`, a `role`, and `instructions` in plain English. Set `chrome: true` if it should browse.
- **New automation:** copy the entry in `AUTOMATIONS`. Pick the `agentId`, `times` (24-hour, like `"07:00"`), `days` (`"daily"` or `"weekdays"`), and the `prompt` it should run.

Then run `npm run autostart:update`.

## Useful commands

| Command | What it does |
|---|---|
| `npm run autostart` | Runs Agent World in the background whenever you log in |
| `npm run autostart:update` | Gets the newest code and restarts |
| `npm run autostart:status` | Shows whether it's running, plus recent log lines |
| `npm run autostart:off` | Turns auto-start off |
| `npm run dev` | Starts Agent World in this Terminal window only |
| `npm run build` | Checks that everything compiles |
