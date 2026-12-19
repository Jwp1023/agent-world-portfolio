/**
 * Recognizes "you've hit your Claude usage limit" (the 5-hour or weekly
 * limit on Jack's plan) and works out when it resets, from Claude Code's
 * rate-limit event or from the text of its error.
 */

const LIMIT_TEXT =
  /hit your (?:usage |weekly |session |5-hour |opus |sonnet |fable )?limit|usage limit reached|(?:5-hour|five-hour|weekly|session|opus|sonnet|fable) limit reached|limit will reset|out of (?:extra )?usage/i;

/** True when an error from Claude Code means the plan's usage limit was hit. */
export function isUsageLimitText(text: string): boolean {
  return LIMIT_TEXT.test(text);
}

/** "five_hour" → "5-hour", "seven_day" → "weekly". */
export function limitName(kind?: string | null): string {
  if (!kind) return "usage";
  if (/five|5h/i.test(kind)) return "5-hour";
  if (/seven|week|7d/i.test(kind)) return "weekly";
  return "usage";
}

/**
 * The reset time in a limit message, as a timestamp. Understands the old
 * "Claude AI usage limit reached|1734300000" form and "resets 3pm",
 * "resets 3:30pm (America/Indianapolis)", "resets Dec 18, 9am".
 */
export function parseResetTime(text: string, now = Date.now()): number | null {
  const epoch = text.match(/\|(\d{10,13})\b/);
  if (epoch) {
    const n = Number(epoch[1]);
    return n < 1e12 ? n * 1000 : n;
  }
  const m = text.match(
    /reset[s]?(?: at| on)?\s+(?:([A-Z][a-z]{2,8})\.? (\d{1,2}),?\s*(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?(?:\s*\(([A-Za-z_]+\/[A-Za-z_\/]+)\))?/i,
  );
  if (!m) return null;
  const [, monthName, dayStr, hourStr, minStr, ampm, zone] = m;
  let hour = Number(hourStr) % 12;
  if (ampm.toLowerCase() === "p") hour += 12;
  const minute = Number(minStr ?? 0);
  const tz = validZone(zone) ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

  if (monthName && dayStr) {
    const month = MONTHS.indexOf(monthName.slice(0, 3).toLowerCase());
    if (month < 0) return null;
    const year = Number(parts(now, tz).year);
    let at = zonedTime(year, month, Number(dayStr), hour, minute, tz);
    if (at < now - 60_000) at = zonedTime(year + 1, month, Number(dayStr), hour, minute, tz);
    return at;
  }
  // Today at that time, or tomorrow if it has already passed.
  for (let day = 0; day < 2; day++) {
    const p = parts(now + day * 86_400_000, tz);
    const at = zonedTime(Number(p.year), Number(p.month) - 1, Number(p.day), hour, minute, tz);
    if (at > now - 60_000) return at;
  }
  return null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function validZone(zone?: string): string | null {
  if (!zone) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone;
  } catch {
    return null;
  }
}

function parts(at: number, tz: string): Record<string, string> {
  return Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
}

/** The instant when the clock in `tz` reads the given date and time. */
function zonedTime(year: number, month: number, day: number, hour: number, minute: number, tz: string): number {
  const wanted = Date.UTC(year, month, day, hour, minute);
  let guess = wanted;
  for (let i = 0; i < 3; i++) {
    const p = parts(guess, tz);
    const shown = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
    guess += wanted - shown;
  }
  return guess;
}

/** "3:05 PM", or "Thu 3:05 PM" when it isn't today. */
export function formatResume(at: number, tz = process.env.AGENT_TIMEZONE || "America/Indianapolis"): string {
  const time = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(at);
  const sameDay = parts(at, tz).day === parts(Date.now(), tz).day && at - Date.now() < 86_400_000;
  if (sameDay) return time;
  return `${new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(at)} ${time}`;
}
