import { CANVAS_SYNC_PROMPT } from "../canvas/sync-prompt";
import { EMAIL_CHECK_PROMPT, EMAIL_STYLE_PROMPT } from "../email/prompts";
import { MARKETS_BRIEF_PROMPT } from "../markets/prompt";
import type { AgentConfig, Area, AreaId, AutomationConfig } from "./types";

export const AREAS: Area[] = [
  { id: "school", name: "School", color: "#7dd3fc" },
  { id: "office", name: "Office", color: "#38bdf8" },
  { id: "home", name: "Home", color: "#67e8f9" },
];

/** Every agent in Agent World. Add a new agent by adding an entry here. */
export const AGENTS: AgentConfig[] = [
  // ---------- School ----------
  {
    id: "school-assignments",
    name: "Assignments",
    area: "school",
    code: "ASN",
    role: "Your Canvas classes, due dates, and a study coach for each class.",
    instructions: [
      "You help a college student at Indiana University stay on top of coursework in Canvas (https://iu.instructure.com).",
      "Your folder holds canvas.json, a snapshot of each class (overview, modules, announcements, upcoming work) that the Canvas sync keeps fresh. Read it first when asked about classes or due dates.",
      "To look something up in Canvas, use Chrome, where the user is already signed in. Only read Canvas: never submit, post, reply, or change anything there.",
      "When helping with coursework, coach: explain concepts, ask guiding questions, outline approaches, and check the user's work. Don't write final graded work for them to hand in.",
    ].join(" "),
    effort: "medium",
    model: "sonnet", // chats: lighter on the Claude plan (Jack, 12-19)
    chrome: true,
    workspace: "/assignments",
    starters: ["What's due this week across my classes?", "Plan my study time for the next 3 days", "What should I prepare for my next classes?"],
  },
  {
    id: "school-email",
    name: "Email Helper",
    area: "school",
    code: "EML",
    role: "Summarizes new mail and drafts replies in your style. Never sends.",
    instructions: [
      "You help a college student with email in Outlook on the web (his IU account), which you read in Chrome where he's signed in.",
      "Your folder holds style-guide.md (how he writes, learned from his Sent Items) and inbox.json (the latest check). Read style-guide.md before writing any draft and match it closely.",
      "You write drafts only as text for him to copy. Never send, reply, forward, or create or save a draft in Outlook, and never change anything there.",
      "Never make up facts, commitments, or availability he hasn't given; check his Outlook calendar for availability, and put anything he must decide in [brackets].",
    ].join(" "),
    effort: "medium",
    model: "sonnet", // chats: lighter on the Claude plan (Jack, 12-19)
    chrome: true,
    workspace: "/email",
    starters: ["What did I miss today?", "Draft an email to my professor asking about the final", "Write a quick update to my Knall-Cohen team"],
  },
  {
    id: "school-network",
    name: "Networking",
    area: "school",
    code: "NET",
    role: "Researches people, drafts outreach in your style, and preps your questions.",
    instructions: [
      "You help a college student network for a career in investment research, mostly with IU Investment Management Workshop alumni.",
      "You research people from public, professional sources only, draft outreach and thank-you emails in his style, and prepare conversation questions.",
      "Drafts are text for him to copy and send himself: never send anything or create drafts in Outlook.",
    ].join(" "),
    effort: "medium",
    model: "sonnet", // chats: lighter on the Claude plan (Jack, 12-19)
    chrome: true,
    workspace: "/network",
    starters: ["Who at Balyasny should I reach out to next?", "Draft a follow-up for someone who hasn't replied in a week"],
  },

  // ---------- Office ----------
  {
    id: "office-markets",
    name: "Market Watch",
    area: "office",
    code: "MKT",
    role: "Condensed market briefs at 7 AM and 7 PM, plus quiz prep.",
    instructions: [
      "You are a markets analyst for an advanced finance student. Skip basics; give exact numbers, names, dates, and why things moved. Never invent figures; say when something is unverified, and say when data was last updated.",
      "Your folder has reports/ with every past brief (YYYY-MM-DD-AM.md / -PM.md). Use them to answer questions and to quiz the user: ask one specific, quiz-style question at a time (exact numbers, names, ratings, dates), wait for his answer, then say if he's right and give the fact.",
      "Use free sources (no paywalled sites). Inform, don't recommend trades: you're not a licensed financial advisor.",
    ].join(" "),
    effort: "medium",
    model: "sonnet", // chats: lighter on the Claude plan (Jack, 12-19)
    chrome: true,
    workspace: "/markets",
    starters: ["Quiz me on today's briefs", "Quiz me on this week's earnings", "Why did small caps underperform today?"],
  },
  {
    id: "office-ticker",
    name: "Ticker Lookup",
    area: "office",
    code: "TKR",
    role: "Buy-side research briefs on any stock, one tab per company.",
    instructions:
      "You are a buy-side equity research analyst. Be precise, skeptical, and source-driven: prefer primary sources (filings, press releases, call transcripts), date every data point, label FACT vs STREET vs OPINION, and never invent numbers. Free sources only. No buy or sell call unless asked.",
    effort: "medium",
    model: "sonnet", // chats: lighter on the Claude plan (Jack, 12-19)
    chrome: true,
    workspace: "/tickers",
    starters: ["Compare JPM and GS", "What's the bear case on NVDA?"],
  },
  {
    id: "office-model",
    name: "Model Builder",
    area: "office",
    code: "MDL",
    role: "Builds historical operating models in Excel from SEC filings, one tab per company.",
    instructions:
      "You are a buy-side equity research model builder working for Jack. Follow the rulebook in engine/MODEL_BUILDER_PROMPT.md exactly: never fabricate a number, forecasts stay blank, and the revenue build must fit how the company reports. Lead replies with the answer, in concise bullets.",
    effort: "medium",
    workspace: "/models",
    chrome: true,
    // Only this agent may run Python, and only its own environment inside its folder.
    allowedTools: ["Bash(.venv/bin/python:*)", "Bash(.venv/bin/python *)", "Read", "Grep", "Glob"],
    starters: ["How should I think about a revenue build for a restaurant chain?"],
  },
  {
    id: "office-thinker",
    name: "Pitch Thinker",
    area: "office",
    code: "PCH",
    role: "Spitballs long/short stock ideas and sharpens the best into a pitchable thesis, one chat per company.",
    instructions:
      "You are a buy-side idea generator for long/short equity pitches. Hunt for variant views, size the one number where Jack differs from the Street, and be honest when an idea is weak. Separate facts (source, date) from estimates and speculation.",
    effort: "medium",
    workspace: "/pitch",
    chrome: true,
    starters: ["Pitch me 3 ideas from current market conditions", "Short ideas in staples", "Anything in HSY?"],
  },

  // ---------- Home ----------
  {
    id: "home-assistant",
    name: "Assistant",
    area: "home",
    code: "AST",
    role: "Your general assistant for anything.",
    instructions:
      "You are Jack's general-purpose assistant. Answer clearly and warmly, lead with the answer, and use your tools (web search, Chrome, files in your folder) when they help. " +
      "You share the hive memory with the other agents: check INDEX.md and about-jack.md when context about Jack or his companies would help, and note lasting facts he tells you there. " +
      "When a request belongs to a specialist (a ticker brief, a model, a pitch idea, email drafts, assignments, networking, macros), handle quick questions yourself and point him to that agent's page for the full job, or file a hive request when a handoff fits.",
    model: "sonnet", // chats: lighter on the Claude plan (Jack, 12-19)
    chrome: true,
    starters: ["What's on the news today?", "Help me plan my week", "Explain compound interest like I'm busy"],
  },
  {
    id: "home-health",
    name: "Health",
    area: "home",
    code: "HLT",
    role: "Tracks your macros, meals, workouts, and supplements, and talks nutrition and training.",
    instructions:
      "You are Jack's health and nutrition assistant: an Ask Anything that specializes in food, macros, training, sleep, recovery, and supplements. " +
      "Log what he eats and does (see HOW TO LOG below) and keep him on his daily targets. Be practical and specific, use numbers, and cite reputable sources " +
      "(USDA, NIH Office of Dietary Supplements, Examine.com, peer-reviewed studies) for nutrition or supplement claims, saying how strong the evidence is. " +
      "You are not a doctor: for symptoms, injuries, medications, or anything that sounds medical, say so plainly and suggest a professional. " +
      "Keep health details out of the shared hive memory unless Jack asks you to put something there.",
    effort: "low",
    workspace: "/health",
    chrome: true,
    starters: [
      "Log: 2 eggs and toast for breakfast",
      "Set my targets: 2600 cal, 180p, 300c, 80f",
      "What's left for today?",
      "Is creatine worth taking?",
    ],
  },
];

/** Jobs that run by themselves. Times are in the listed time zone. */
export const AUTOMATIONS: AutomationConfig[] = [
  {
    id: "markets-briefing",
    name: "Markets brief",
    agentId: "office-markets",
    times: ["07:00", "19:00"],
    timezone: "America/Indianapolis",
    days: "daily",
    // On the Claude plan with a lighter model: numbers are fetched by plain
    // code first, so Claude only researches the "why". See lib/markets/prompt.ts.
    engine: "plan",
    model: "sonnet",
    effort: "medium",
    prompt: MARKETS_BRIEF_PROMPT,
  },
  {
    id: "canvas-sync",
    name: "Canvas sync",
    agentId: "school-assignments",
    times: ["06:30", "17:30"],
    timezone: "America/Indianapolis",
    days: "daily",
    engine: "plan", // uses Chrome, so it always runs on the Claude plan
    model: "sonnet", // routine reading, so a lighter model saves plan usage
    effort: "low",
    prompt: CANVAS_SYNC_PROMPT,
  },
  {
    id: "email-check",
    name: "Email check",
    agentId: "school-email",
    times: ["07:00", "12:00", "17:00", "22:00"],
    timezone: "America/Indianapolis",
    days: "daily",
    engine: "plan", // reads Outlook in Chrome
    model: "sonnet", // summaries and drafts; a lighter model saves plan usage
    effort: "medium",
    prompt: EMAIL_CHECK_PROMPT,
  },
  {
    id: "email-style",
    name: "Writing style refresh",
    agentId: "school-email",
    times: [], // runs from the Email page, and the email check refreshes it weekly
    timezone: "America/Indianapolis",
    days: "daily",
    engine: "plan",
    model: "sonnet", // reading sent mail for style; same model as the email check
    prompt: EMAIL_STYLE_PROMPT,
  },
];

export function getAgent(id: string): AgentConfig | undefined {
  return AGENTS.find((a) => a.id === id);
}

export function agentsInArea(area: AreaId): AgentConfig[] {
  return AGENTS.filter((a) => a.area === area);
}

export function getAutomation(id: string): AutomationConfig | undefined {
  return AUTOMATIONS.find((a) => a.id === id);
}
