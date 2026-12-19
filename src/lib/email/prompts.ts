/**
 * What Email Helper does on its scheduled runs. It reads Outlook on the web
 * in Chrome, where you're signed in, and never writes anything in Outlook.
 */
export const OUTLOOK_URL = "https://outlook.office.com/mail/";
export const OUTLOOK_CALENDAR_URL = "https://outlook.office.com/calendar/view/workweek";

export const INBOX_FILE = "inbox.json";
export const STYLE_FILE = "style-guide.md";

/** The rule every Email Helper prompt carries. */
export const NEVER_WRITE_IN_OUTLOOK = `HARD RULE: You only read Outlook. Never click Send, Reply, Reply all, Forward, New mail, or anything that opens a compose window, and never type into Outlook. Never create, save, or edit a draft in Outlook. Never delete, move, archive, flag, categorize, or accept/decline anything. Never change settings. Drafts exist only in your files and in Agent World, and the user sends emails himself.`;

const STYLE_STEPS = `How to learn the user's writing style:
1. Open ${OUTLOOK_URL}sentitems in Chrome.
2. Read at least 40 emails the user wrote himself (skip auto-generated "shared a file" and meeting-invite items), covering different kinds: networking intros, thank-yous, follow-ups, scheduling replies, professors, classmates, teams. Reading a thread shows his earlier messages too.
3. Rewrite ${STYLE_FILE}: keep its sections (voice, greetings, opening lines, structure for each kind of email, availability format, favorite phrases, sign-off, subject lines, things to avoid), update them with what you see, and set "Last updated:" to today's date (YYYY-MM-DD). Don't include other people's email addresses or phone numbers.`;

export const EMAIL_STYLE_PROMPT = `Refresh the user's writing style guide. ${NEVER_WRITE_IN_OUTLOOK}

${STYLE_STEPS}

Reply in under 80 words: how many emails you read and what changed in the guide.`;

export const EMAIL_CHECK_PROMPT = `Scheduled email check. ${NEVER_WRITE_IN_OUTLOOK}

Step 1, writing style (do this before any drafting):
Read ${STYLE_FILE} in your folder. If it is missing, or its "Last updated:" date is more than 7 days ago, refresh it first.
${STYLE_STEPS}

Step 2, read new mail:
Open ${OUTLOOK_URL}inbox in Chrome. Look at every UNREAD email received in the last 24 hours (check both Focused and Other if both exist). Open each one to read it. Opening marks it as read, so right after reading an email that was unread, mark it as unread again (right-click it in the list, then "Mark as unread") so the user still sees it as new. That is the only change you may make in Outlook.
If Outlook shows a sign-in page, stop and reply that the user needs to sign in to Outlook in Chrome. Don't try to sign in.

Step 3, check the calendar when it matters:
If any email involves scheduling (a call, coffee chat, meeting, interview), open ${OUTLOOK_CALENDAR_URL} and note when the user is free over the next two weeks. Use real free times in drafts. If you can't tell, write [your availability] for him to fill in.

Step 4, sort and draft:
- category "reply": a real person (professor, recruiter, professional, classmate, club or team member) wrote and a reply is expected. Write ONE draft reply in the user's style from ${STYLE_FILE}: greeting, opening line, structure, phrases, and sign-off ("Best," then "Jack"; Outlook adds his signature, so don't include it). Never invent facts, commitments, or opinions he hasn't given; put anything he must decide or fill in inside [brackets] and mention it in "note".
- category "action": needs him to do something other than reply (a form, a deadline, a payment, an RSVP).
- category "fyi": worth knowing, no reply needed.
- Newsletters, marketing, mass announcements, receipts, and automated notifications get no draft. Leave them out of "emails" unless they contain something he must act on; mention them in one line in "overview" (e.g. "plus 6 newsletters").
- Market-related emails (market newsletters like Morning Brew or WSJ and Bloomberg newsletters, research notes, earnings alerts, economic or Fed news) also go in "marketItems" with the key facts and numbers in 2 to 3 sentences. The Markets brief reads these, so nobody has to open Outlook again for them.
Mark "important": true for anything time-sensitive or from someone who matters for recruiting, classes, or the fund.

Step 5, save ${INBOX_FILE} in your folder (overwrite it) as valid JSON in exactly this shape:
{
  "checkedAt": "<now, ISO 8601>",
  "overview": "<2 to 4 sentences: what came in and what matters most>",
  "worthNoting": ["<short bullet>", "..."],
  "calendar": "<free times you used, or null>",
  "marketItems": [{ "from": "...", "subject": "...", "received": "<ISO 8601>", "summary": "<key facts and numbers>" }],
  "emails": [
    {
      "id": "<the id from the email's Outlook URL (the part after /id/), or sender+subject+time if there's none>",
      "from": "<sender name>",
      "fromEmail": "<sender address or null>",
      "subject": "...",
      "received": "<ISO 8601>",
      "summary": "<1 to 2 sentences>",
      "category": "reply|action|fyi",
      "important": false,
      "url": "<link to open the email in Outlook, or null>",
      "draft": { "to": "<address>", "subject": "RE: ...", "body": "<the full draft, with line breaks>", "note": "<what to check, or null>" }
    }
  ]
}
"draft" is null for action and fyi emails. If there is no new unread mail, write the file with an empty "emails" list and say so in "overview".

Then reply in under 100 words: how many new emails, how many drafts are ready, and the most important item.`;
