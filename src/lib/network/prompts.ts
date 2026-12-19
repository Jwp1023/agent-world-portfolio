import type { Contact } from "./types";

export const OUTLOOK_CALENDAR_URL = "https://outlook.office.com/calendar/view/workweek";

/** Jack's usual coffee-chat questions. The agent tailors these, keeping his wording. */
export const QUESTION_TEMPLATE = [
  "Background: their path so far (school, IMW or other groups, first role, how they got to where they are).",
  "What about [firm] as a firm makes it stand out to you, and what are your favorite aspects of working at [firm]?",
  "How does your firm approach your research and investment strategy compared to other firms? What do you think is the best value proposition your firm brings?",
  "Is there a moment at [firm] that stands out to you as a moment that showcases what it's like to work at [firm]?",
  "If you could go back to your time in college and switch roles with me, is there any advice you would give yourself to help you succeed in college to build a foundation for a career in research?",
  "Is there any other additional advice you have for me to help me succeed not only in college, but beyond as well?",
];

export const NETWORK_RULES = `Research rules: use only public, professional information: firm bios and team pages, published research or articles, press releases, news, conference or podcast appearances, school and alumni pages, and public profile pages that open without signing in. Don't sign in to LinkedIn or any other site, and don't use personal social media (Instagram, Facebook, TikTok, X personal accounts), family details, home addresses, or anything private. If you can't verify something, leave it out. Never send email or create drafts in Outlook; drafts are text for the user to send himself.`;

export function researchPrompt(c: Contact, styleGuide: string | null, file: string): string {
  return `Research a networking contact and prepare the user's outreach. ${NETWORK_RULES}

Person: ${c.name} <${c.email}>${c.firm ? `, ${c.firm}` : ""}
How the user found them: ${c.source}
${c.goal ? `What the user wants from the chat: ${c.goal}` : ""}

Step 1, research (WebSearch and WebFetch): confirm who this is (the email domain usually tells you the firm), their current role and team, their path (school, IU groups like the Investment Management Workshop, past roles), and 3 to 6 specific notable things the user could mention: sectors or companies they cover, published work, deals, talks, career moves, a shared IU connection. Keep links to your sources.

Step 2, availability: open ${OUTLOOK_CALENDAR_URL} in Chrome (read only: don't click into, create, or change any event) and find the user's free windows over roughly the next two weeks, during normal hours. If you can't read the calendar, use [your availability] as a placeholder and say so in the note.

Step 3, outreach email in the user's style (follow the style guide below exactly: his cold networking intro structure, "Hello [First name],", a timing pleasantry, "As an introduction, my name is Jack Perry...", how he found them, a specific detail from your research, "If your schedule allows, I would greatly appreciate the opportunity to chat and learn more about...", his "Week of M/D" availability block with "All times listed above are in EST...", and "Best," / "Jack"; no signature block). Subject like "IMW Student Reaching Out" or "IU Student Reaching Out". Put anything he must confirm in [brackets] and list it in "note".

Step 4, conversation questions: tailor these starters to this person and firm, keeping the user's wording and order, and give each 2 or 3 natural follow-up questions based on your research:
${QUESTION_TEMPLATE.map((q, i) => `${i + 1}. ${q}`).join("\n")}
Also write "aboutMe": a 3 to 4 sentence intro the user can say at the start of the call (sophomore at IU studying finance and accounting, IMW research track, Knall-Cohen Fund software coverage), tailored to this person.

Step 5, save ${file} (overwrite) as valid JSON in exactly this shape:
{
  "researchedAt": "<now, ISO 8601>",
  "title": "<current title or null>",
  "firm": "<firm or null>",
  "summary": "<2 to 4 sentences>",
  "notable": ["..."],
  "sources": [{ "label": "...", "url": "https://..." }],
  "outreach": { "subject": "...", "body": "<full email with line breaks>", "note": "<what to check, or null>" },
  "aboutMe": "...",
  "questions": [{ "question": "...", "followUps": ["...", "..."] }]
}
Then reply in one or two sentences: who they are and the best hook for the email.

The user's style guide:
${styleGuide ?? "(No style guide yet. Write in a polished, warm, professional student voice.)"}`;
}
