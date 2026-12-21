/**
 * Keeps agents out of the parts of the Mac that macOS guards with its own
 * "would like to access your Music library / Documents folder / Contacts…"
 * pop-ups (privacy permissions, TCC). Those pop-ups appear whenever a program
 * touches one of these places, so an agent that runs `find ~ -name "*.xlsx"`
 * looking for a file sprays Jack with prompts for folders it never needed.
 *
 * Jack's rule (12-19): agents stay out of these places unless he asks. So a
 * tool call that would touch one is turned down on the spot, with a note
 * telling the agent where to look instead. Nothing is shown to Jack: it's a
 * block, not a question. When Jack's own message names a folder ("the file in
 * my Downloads"), that folder is open for that conversation turn.
 *
 * Everything else, including the rest of ~/AgentWorld, temp, and the web, is
 * untouched by this check.
 */
import path from "node:path";
import { split } from "./install-check";

/** A protected place, as a folder under the home folder (or an absolute path). */
interface Place {
  id: string;
  label: string;
  /** Home-relative ("Music") or absolute ("/Volumes"). */
  paths: string[];
  /** Words in Jack's message that open this place for the turn. Null = never opened by a message. */
  named: RegExp | null;
}

const PLACES: Place[] = [
  { id: "desktop", label: "Desktop", paths: ["Desktop"], named: /~\/Desktop\b|\/Users\/[^/\s]+\/Desktop\b|\b(my|the|on|from)\s+desktop\b|\bdesktop\s+folder\b/i },
  { id: "documents", label: "Documents", paths: ["Documents"], named: /~\/Documents\b|\/Users\/[^/\s]+\/Documents\b|\bmy\s+documents\s+folder\b|\b(the|my|in|from)\s+Documents\s+folder\b|\bin\s+(my\s+)?Documents\b/ },
  { id: "downloads", label: "Downloads", paths: ["Downloads"], named: /~\/Downloads\b|\/Users\/[^/\s]+\/Downloads\b|\b(my|the|in|from)\s+downloads\b|\bdownloads\s+folder\b/i },
  { id: "music", label: "Music library", paths: ["Music"], named: /~\/Music\b|\bmusic\s+(library|folder)\b|\bmy\s+music\b/i },
  { id: "pictures", label: "Pictures / Photos", paths: ["Pictures", "Library/Photos"], named: /~\/Pictures\b|\bpictures\s+folder\b|\bmy\s+(photos|pictures)\b|\bphotos\s+library\b/i },
  { id: "movies", label: "Movies", paths: ["Movies"], named: /~\/Movies\b|\bmovies\s+folder\b/i },
  {
    id: "cloud",
    label: "iCloud Drive / OneDrive",
    paths: ["Library/Mobile Documents", "Library/CloudStorage", "OneDrive", "iCloud Drive"],
    named: /\bi\s?cloud(\s+drive)?\b|\bone\s?drive\b|\bCloudStorage\b|Mobile Documents/i,
  },
  // Mail, Messages, Contacts, Calendars, Safari, app data, other apps' files… Agents never need the
  // rest of ~/Library (their logs are the one exception), and none of it opens from a message.
  { id: "library", label: "~/Library (app data, Mail, Contacts, Calendars…)", paths: ["Library"], named: null },
  { id: "trash", label: "Trash", paths: [".Trash"], named: null },
  { id: "volumes", label: "external and network drives", paths: ["/Volumes"], named: /\/Volumes\/|\b(external|usb|thumb)\s+drive\b/i },
];

/** Places inside a protected one that are fine to touch. Home-relative. */
const ALWAYS_OK = ["Library/Logs"];

export interface PrivacyContext {
  /** The run's working folder (absolute). */
  cwd: string;
  /** The Mac user's home folder. */
  home: string;
  /** Place ids Jack opened for this turn (see foldersNamed). */
  open: string[];
}

/** Which protected places Jack's own words name, e.g. "use the deck in my Downloads" → ["downloads"]. */
export function foldersNamed(texts: string[]): string[] {
  const out = new Set<string>();
  for (const t of texts) for (const p of PLACES) if (p.named?.test(t)) out.add(p.id);
  return [...out];
}

/** Normalizes the hook URL's list of opened places. */
export function parseOpen(raw: string | null): string[] {
  if (!raw) return [];
  const ids = new Set(PLACES.map((p) => p.id));
  return raw.split(",").map((s) => s.trim()).filter((s) => ids.has(s));
}

const blockText = (what: string) =>
  `Blocked: ${what}. macOS guards that place with its own access pop-up for Jack, so Agent World keeps agents out of it unless he asks. ` +
  "Work inside ~/AgentWorld (your folder, the hive, other agents' folders) and the web instead: files Jack gives you are in your uploads/ folder, and reference files are in your folder (Model Builder: engine/reference/). " +
  "Don't search the whole Mac or retry another way. If you truly need a file from there, tell Jack in your reply and ask him to drop it into this chat with 📎 (or to name the folder in his message).";

/** Why this tool call is blocked, or null when it's fine. */
export function privacyBlock(tool: string, input: Record<string, unknown>, ctx: PrivacyContext): string | null {
  if (tool === "Bash") return typeof input.command === "string" ? commandBlock(input.command, ctx) : null;
  if (!["Read", "Write", "Edit", "MultiEdit", "Glob", "Grep", "LS", "NotebookRead", "NotebookEdit"].includes(tool)) return null;
  const raw = [input.file_path, input.path, input.notebook_path].find((v) => typeof v === "string") as string | undefined;
  const pattern = typeof input.pattern === "string" ? input.pattern : "";
  const base = raw ? resolve(raw, ctx.cwd, ctx.home) : ctx.cwd;
  const hit = placeFor(base, ctx);
  if (hit) return blockText(`${tool} on ${shown(base, ctx.home)} (your ${hit.label})`);
  if (tool === "Glob" || tool === "Grep") {
    if (isSweepRoot(base, ctx.home)) return blockText(`searching all of ${shown(base, ctx.home)}, which reaches your Music, Photos, Documents and other protected folders`);
    // A Glob pattern can carry its own root: "~/Documents/**/*.xlsx" or "/Users/x/**".
    if (tool === "Glob" && /^(~|\/)/.test(pattern)) {
      const root = resolve(pattern.split(/[*?[{]/)[0] || "/", ctx.cwd, ctx.home);
      const p = placeFor(root, ctx);
      if (p) return blockText(`Glob in ${shown(root, ctx.home)} (your ${p.label})`);
      if (isSweepRoot(root.replace(/\/$/, "") || "/", ctx.home)) return blockText(`searching all of ${shown(root, ctx.home)}`);
    }
  }
  return null;
}

// ---------- shell commands ----------

/** Commands that walk a folder tree when given one. */
const SWEEPERS = /^(find|fd|fdfind|rg|ag|ack|du|tree|mdfind|locate|glocate|plocate|rsync|cp|zip|tar|ditto)$/;
/** Commands that only walk a tree with a flag (-r / -R). */
const MAYBE_RECURSIVE = /^(grep|egrep|fgrep|ls|gls|chmod|chown|xattr|cat)$/;

function commandBlock(cmd: string, ctx: PrivacyContext): string | null {
  const vars = new Map<string, string>([["HOME", ctx.home]]);
  let cwd = ctx.cwd;

  // Protected paths spelled out anywhere, including inside python3 -c "…" code.
  for (const m of cmd.matchAll(/(?:~|\$\{?HOME\}?|\/Users\/[^/\s'"]+)(\/[^\s'"`;|&)]*)/g)) {
    const abs = ctx.home + m[1];
    const p = placeFor(abs, ctx);
    if (p) return blockText(`a command that touches ${shown(abs, ctx.home)} (your ${p.label})`);
  }
  for (const m of cmd.matchAll(/(^|[\s'"=(])(\/Volumes\/[^\s'"`;|&)]*)/g)) {
    const p = placeFor(m[2], ctx);
    if (p) return blockText(`a command that touches ${m[2]} (${p.label})`);
  }
  // Python (or Node) walking the home folder: os.walk(Path.home()), Path.home().rglob(…), os.listdir(os.path.expanduser("~"))…
  if (/(Path\.home\(\)|expanduser\(\s*['"]~\/?['"]\s*\)|os\.homedir\(\)|environ\[?\s*\(?['"]HOME['"])/.test(cmd) && /\b(walk|rglob|glob|scandir|listdir|iterdir|readdirSync|readdir)\b/.test(cmd)) {
    return blockText("a script that walks your whole home folder");
  }
  if (/\b(osascript|shortcuts)\b[\s\S]*\b(Music|Photos|Contacts|Calendar|Reminders|Mail|Messages|Notes)\b/.test(cmd)) {
    return blockText("a script that opens one of your Mac apps' data");
  }

  for (const seg of split(cmd, vars)) {
    const w = [...seg.words];
    while (w.length && /^[A-Za-z_]\w*=/.test(w[0])) w.shift();
    for (let k = 0; k < w.length; k++) {
      const name = path.posix.basename(w[k]);
      const args = w.slice(k + 1);
      if (name === "cd" && k === 0) {
        const dest = resolve(args[0] && !args[0].startsWith("-") ? args[0] : "~", cwd, ctx.home);
        const p = placeFor(dest, ctx);
        if (p) return blockText(`moving into ${shown(dest, ctx.home)} (your ${p.label})`);
        cwd = dest;
        break;
      }
      const recursive = SWEEPERS.test(name) || (MAYBE_RECURSIVE.test(name) && args.some((a) => /^-[a-zA-Z]*[rR]/.test(a) || a === "--recursive"));
      // mdfind (Spotlight) searches the whole Mac unless it's limited to a folder.
      if (name === "mdfind" && !args.includes("-onlyin")) return blockText("a Spotlight search of the whole Mac (mdfind without -onlyin ~/AgentWorld)");
      if (/^(locate|glocate|plocate)$/.test(name)) return blockText("a search of the whole Mac's file index (locate)");
      const targets = args.filter((a) => !a.startsWith("-"));
      // Every path-looking argument: ls ~/Music, cat ../Documents/x.pdf, cp -r ./Downloads/…
      for (const t of targets) {
        // A wildcard in the home folder (du -sh *, ls ~/*) opens every folder in it.
        const star = t.search(/[*?[]/);
        if (star >= 0 && isSweepRoot(path.posix.dirname(resolve(t.slice(0, star) + "x", cwd, ctx.home)), ctx.home)) {
          return blockText(`${name} on everything in ${shown(path.posix.dirname(resolve(t.slice(0, star) + "x", cwd, ctx.home)), ctx.home)}, which includes your protected folders`);
        }
        if (!/^(~|\/|\.)/.test(t)) continue;
        const abs = resolve(t, cwd, ctx.home);
        const p = placeFor(abs, ctx);
        if (p) return blockText(`${name} on ${shown(abs, ctx.home)} (your ${p.label})`);
      }
      if (recursive) {
        const roots = treeRoots(name, args);
        if (!roots.length && /^(find|fd|fdfind|rg|ag|ack|du|tree|ls|gls|grep|egrep|fgrep)$/.test(name)) roots.push(".");
        for (const r of roots) {
          const abs = resolve(r, cwd, ctx.home);
          const p = placeFor(abs, ctx);
          if (p) return blockText(`${name} on ${shown(abs, ctx.home)} (your ${p.label})`);
          if (isSweepRoot(abs, ctx.home)) {
            return blockText(`${name} over all of ${shown(abs, ctx.home)}, which reaches your Music, Photos, Documents and other protected folders`);
          }
        }
      }
      break; // only the command word of each piece matters here
    }
  }
  return null;
}

/** The folders a tree-walking command starts from. */
function treeRoots(name: string, args: string[]): string[] {
  if (name === "find") {
    // find [-H -L -P] path… expression
    const out: string[] = [];
    for (const a of args) {
      if (/^-[HLPEXdsx]$/.test(a) && !out.length) continue;
      if (a.startsWith("-") || a === "(" || a === "!") break;
      out.push(a);
    }
    return out;
  }
  const targets = args.filter((a) => !a.startsWith("-"));
  // grep -r PATTERN [path…], rg PATTERN [path…], fd PATTERN [path…]
  if (/^(grep|egrep|fgrep|rg|ag|ack|fd|fdfind)$/.test(name)) return args.some((a) => /^-[a-zA-Z]*e$|^--regexp/.test(a) || a === "-f") ? targets : targets.slice(1);
  return targets;
}

// ---------- helpers ----------

function resolve(p: string, cwd: string, home: string): string {
  const expanded = p === "~" || p.startsWith("~/") ? home + p.slice(1) : p.replace(/^\$\{?HOME\}?(?=\/|$)/, home);
  return path.posix.resolve(cwd, expanded);
}

function within(p: string, root: string): boolean {
  return p === root || p.startsWith(root.endsWith("/") ? root : `${root}/`);
}

/** The protected place this path is in (and not opened by Jack), if any. */
function placeFor(abs: string, ctx: PrivacyContext): Place | null {
  if (ALWAYS_OK.some((x) => within(abs, path.posix.join(ctx.home, x)))) return null;
  // Another user's home folder on this Mac is the same kind of place.
  const homeParent = path.posix.dirname(ctx.home);
  const rel = within(abs, ctx.home) ? path.posix.relative(ctx.home, abs) : abs.startsWith(`${homeParent}/`) ? abs.slice(homeParent.length + 1).split("/").slice(1).join("/") : null;
  for (const place of PLACES) {
    if (ctx.open.includes(place.id)) continue;
    for (const p of place.paths) {
      if (p.startsWith("/") ? within(abs, p) : rel !== null && rel !== "" && within(rel, p)) return place;
    }
  }
  return null;
}

/** Folders whose full search reaches protected places: /, /Users, the home folder, the data volume. */
function isSweepRoot(abs: string, home: string): boolean {
  const p = abs.replace(/\/+$/, "") || "/";
  return p === "/" || p === home || p === path.posix.dirname(home) || p === "/System/Volumes/Data" || within(home, p);
}

function shown(abs: string, home: string): string {
  return within(abs, home) ? `~${abs.slice(home.length)}` : abs;
}
