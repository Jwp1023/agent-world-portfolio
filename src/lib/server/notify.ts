/**
 * Gets Jack's attention: a Mac notification, plus a phone push through the
 * free ntfy app when NTFY_TOPIC is set in .env.local. Used by sign-in alerts
 * and approval requests.
 */
import { execFile } from "node:child_process";
import { log } from "./bus";

export interface Notice {
  title: string;
  subtitle?: string;
  body: string;
  /** ntfy emoji tags, e.g. "lock" or "warning". */
  tags?: string;
  /** Opened when the phone notification is tapped. */
  click?: string | null;
  agentId?: string;
  /** Phone only (routine updates): no Mac banner while Jack is at the Mac. */
  phoneOnly?: boolean;
}

export function notifyJack(n: Notice): void {
  // Mac notification (Notification Center).
  if (process.platform === "darwin" && !n.phoneOnly) {
    const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    const sub = n.subtitle ? ` subtitle "${esc(n.subtitle)}"` : "";
    execFile("osascript", ["-e", `display notification "${esc(n.body)}" with title "${esc(n.title)}"${sub} sound name "Glass"`], () => {});
  }

  // Phone push through the free ntfy app.
  const topic = process.env.NTFY_TOPIC?.trim();
  if (topic && /^[A-Za-z0-9_-]{6,64}$/.test(topic)) {
    const headers: Record<string, string> = {
      Title: (n.subtitle ?? n.title).replace(/[^\x20-\x7E]/g, ""),
      Tags: n.tags ?? "bell",
      Priority: "high",
    };
    if (n.click) headers.Click = n.click;
    fetch(`${(process.env.NTFY_SERVER?.trim() || "https://ntfy.sh").replace(/\/$/, "")}/${topic}`, {
      method: "POST",
      body: n.body,
      headers,
      signal: AbortSignal.timeout(10_000),
    }).catch(() => log("warn", "Couldn't send the phone alert (ntfy).", n.agentId));
  }
}
