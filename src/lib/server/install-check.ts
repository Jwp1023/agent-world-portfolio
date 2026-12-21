/**
 * Jack's rule (12-17): agents work freely. The only thing that asks first is
 * putting something new onto his Mac: installing software, or downloading a
 * file from the internet that isn't just working data in Agent World.
 *
 * Runs without asking: reading, writing, copying, deleting, scripts, Python,
 * sending requests, calls to Agent World itself (127.0.0.1 / localhost), and
 * web downloads saved into ~/AgentWorld or temp (JSON, HTML, PDFs, sheets…).
 *
 * Asks Jack: installers and package managers (brew, pip, npm, npx…), sudo,
 * git clone and other repo/file fetchers, a download saved outside Agent World
 * or temp, a download of a program or archive (.dmg, .pkg, .zip, .sh…),
 * a download piped straight into a shell or unpacker, and changes to places
 * software installs itself (/Applications, LaunchAgents, shell startup files…).
 * Agent World's own private settings (.system) also ask, since they hold the
 * key that approves these requests.
 */
import path from "node:path";

export interface InstallContext {
  /** The command's working folder (absolute). */
  cwd: string;
  /** The Mac user's home folder. */
  home: string;
  /** Folders where downloads are just working data: ~/AgentWorld and temp. */
  dataRoots: string[];
  /** Agent World's private settings folder (.system). */
  privateDir: string;
}

/** Why the command needs Jack's OK, or null when it can just run. */
export type Ask = string | null;

const PROGRAM_EXT = /\.(dmg|pkg|mpkg|app|zip|tar|tgz|tbz2?|txz|gz|bz2|xz|zst|7z|rar|exe|msi|sh|bash|zsh|command|run|whl|egg|deb|rpm|jar|iso|img|bin|appimage|vsix|crx|xpi|py|js|mjs)$/i;

const LOCAL_URL = /^(?:https?:\/\/)?(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:[/?#]|$)/i;

/** Places software installs itself or starts from. Relative to home when they start with ~. */
export const INSTALL_PLACES = [
  "/Applications", "~/Applications", "/Library", "~/Library/LaunchAgents", "~/Library/LaunchDaemons",
  "~/Library/Application Support/Google/Chrome/Default/Extensions", "/usr", "/opt", "/etc", "/System", "/bin", "/sbin",
  "~/.zshrc", "~/.zprofile", "~/.zshenv", "~/.bashrc", "~/.bash_profile", "~/.profile", "~/.local/bin", "~/bin",
];

// ---------- splitting a command into words ----------

export interface Seg {
  words: string[];
  /** Files this piece writes with > or >>. */
  outs: string[];
  /** The piece before was piped into this one. */
  piped: boolean;
}

/**
 * Splits shell text into pieces (at ; && || | and new lines) of words, with
 * quotes removed and known variables filled in. Not a full shell: anything it
 * can't follow just stays as text, which is fine because it only looks for
 * downloads and installs.
 */
export function split(src: string, vars: Map<string, string>): Seg[] {
  const segs: Seg[] = [];
  let cur: Seg = { words: [], outs: [], piped: false };
  let word = "";
  let inWord = false;
  let redirect = false;
  const endWord = () => {
    if (!inWord) return;
    if (redirect) cur.outs.push(word);
    else cur.words.push(word);
    word = "";
    inWord = false;
    redirect = false;
  };
  const endSeg = (pipe: boolean) => {
    endWord();
    if (cur.words.length || cur.outs.length) segs.push(cur);
    cur = { words: [], outs: [], piped: pipe };
  };
  const readVar = (i: number): [string, number] => {
    // i at "$"
    if (src[i + 1] === "{") {
      const end = src.indexOf("}", i + 2);
      if (end < 0) return ["$", i + 1];
      const body = src.slice(i + 2, end);
      const name = /^[A-Za-z_]\w*/.exec(body)?.[0] ?? "";
      const dflt = /^[A-Za-z_]\w*:?-(.*)$/.exec(body)?.[1];
      return [vars.get(name) ?? dflt ?? "", end + 1];
    }
    const m = /^[A-Za-z_]\w*/.exec(src.slice(i + 1));
    if (m) return [vars.get(m[0]) ?? "", i + 1 + m[0].length];
    return ["$", i + 1];
  };
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "'") {
      const end = src.indexOf("'", i + 1);
      word += src.slice(i + 1, end < 0 ? src.length : end);
      inWord = true;
      i = end < 0 ? src.length : end + 1;
    } else if (c === '"') {
      i++;
      inWord = true;
      while (i < src.length && src[i] !== '"') {
        if (src[i] === "\\" && i + 1 < src.length) {
          word += src[i + 1];
          i += 2;
        } else if (src[i] === "$") {
          const [v, next] = readVar(i);
          word += v;
          i = next;
        } else word += src[i++];
      }
      i++;
    } else if (c === "\\") {
      if (src[i + 1] !== "\n") {
        word += src[i + 1] ?? "";
        inWord = true;
      }
      i += 2;
    } else if (c === "$" && src[i + 1] !== "(") {
      const [v, next] = readVar(i);
      word += v;
      inWord = true;
      i = next;
    } else if (c === " " || c === "\t") {
      endWord();
      i++;
    } else if (c === "\n" || c === ";") {
      endSeg(false);
      i++;
    } else if ((c === "&" || c === "|") && src[i + 1] === c) {
      endSeg(false);
      i += 2;
    } else if (c === "|") {
      endSeg(true);
      i++;
    } else if (c === "(" || c === ")" || c === "`") {
      // $(…), (…) and `…`: what's inside is checked as its own pieces.
      if (c === "(" && word.endsWith("$")) word = word.slice(0, -1);
      endSeg(false);
      i++;
    } else if (c === ">" || (c === "&" && src[i + 1] === ">")) {
      // 2>/dev/null, >file, >>file, &>file; >&2 is not a file.
      if (/^\d$/.test(word) && inWord) {
        word = "";
        inWord = false;
      } else endWord();
      i += c === "&" ? 2 : 1;
      while (src[i] === ">" || src[i] === "|") i++;
      if (src[i] === "&") {
        i++;
        while (/[\d-]/.test(src[i] ?? "")) i++;
        continue;
      }
      while (src[i] === " ") i++;
      redirect = true;
    } else if (c === "&") {
      endSeg(false);
      i++;
    } else if (c === "<") {
      endWord();
      i++;
    } else if (c === "#" && !inWord) {
      while (i < src.length && src[i] !== "\n") i++;
    } else {
      word += c;
      inWord = true;
      i++;
    }
  }
  endSeg(false);
  return segs;
}

// ---------- the check ----------

/** The reason a shell command needs Jack's OK, or null when it can run without asking. */
export function needsAsk(cmd: string, ctx: InstallContext, depth = 0): Ask {
  if (depth > 3) return null;
  const vars = new Map<string, string>([["HOME", ctx.home], ["TMPDIR", "/tmp"]]);
  let cwd = ctx.cwd;
  const abs = (p: string) => path.posix.resolve(cwd, p === "~" || p.startsWith("~/") ? ctx.home + p.slice(1) : p);
  const inData = (p: string) => ctx.dataRoots.some((r) => p === r || p.startsWith(r.endsWith("/") ? r : `${r}/`));
  const isPrivate = (p: string) => p === ctx.privateDir || p.startsWith(`${ctx.privateDir}/`);
  const installPlace = (p: string) =>
    INSTALL_PLACES.map((x) => (x.startsWith("~") ? ctx.home + x.slice(1) : x)).some((x) => p === x || p.startsWith(`${x}/`));

  // Agent World's private settings hold the approval key: asking keeps the approvals meaningful.
  if (/(^|[\s'"=/])\.system(\/|[\s'"]|$)/.test(cmd) || isPrivate(path.posix.normalize(cwd))) return "touches Agent World's private settings";

  // First pass learns NAME=value lines (B=http://127.0.0.1:3000/…) so $B is known when the command is read.
  for (const seg of split(cmd, vars)) {
    for (const x of seg.words) {
      const m = /^([A-Za-z_]\w*)=(.*)$/.exec(x);
      if (!m) break;
      if (!vars.has(m[1])) vars.set(m[1], m[2]);
    }
  }
  const segs = split(cmd, vars);
  let lastDownload = false;
  for (const seg of segs) {
    const w = seg.words;
    // Remember NAME=value so $NAME can be followed.
    while (w.length && /^[A-Za-z_]\w*=/.test(w[0])) {
      const eq = w[0].indexOf("=");
      vars.set(w[0].slice(0, eq), w[0].slice(eq + 1));
      w.shift();
    }
    if (!w.length) continue;

    // Writing into places software installs itself.
    for (const o of seg.outs) if (installPlace(abs(o))) return `changes ${o}, where software installs itself`;

    // A download piped straight into a shell, Python or an unpacker runs or unpacks it.
    if (seg.piped && lastDownload) {
      const at = w.findIndex((x) => !x.startsWith("-") && !/^(sudo|env|command)$/.test(x));
      const first = path.posix.basename(w[at] ?? "");
      const rest = w.slice(at + 1);
      // An interpreter runs the download only when it reads its code from it: python3 -c "…" or a script file just reads data.
      const runsInput = !rest.some((x) => /^-[a-zA-Z]*[ce]$/.test(x) || !x.startsWith("-"));
      if (/^(tar|bsdtar|unzip|funzip|gunzip|xz|bunzip2)$/.test(first)) return "unpacks something it downloads";
      if (/^((ba|z|da|k|c|tc|fi)?sh|python\d?(\.\d+)?|node|ruby|perl|php|osascript|source|\.)$/.test(first) && runsInput) {
        return "runs something it downloads";
      }
    }
    lastDownload = false;

    for (let k = 0; k < w.length; k++) {
      const name = path.posix.basename(w[k]);
      const args = w.slice(k + 1);
      const sub = args.filter((a) => !a.startsWith("-"));
      const verb = sub[0] ?? "";
      switch (name) {
        case "cd":
          if (k === 0 && args[0] && !args[0].startsWith("-")) cwd = abs(args[0]);
          break;
        case "sh":
        case "bash":
        case "zsh":
        case "dash": {
          const c = args.indexOf("-c");
          if (c >= 0 && args[c + 1]) {
            const inner = needsAsk(args[c + 1], { ...ctx, cwd }, depth + 1);
            if (inner) return inner;
          }
          break;
        }
        case "curl": {
          const r = checkCurl(args, seg.outs, abs, inData);
          if (r === "stdout") lastDownload = true;
          else if (r) return r;
          break;
        }
        case "wget": {
          const r = checkWget(args, seg.outs, abs, inData, cwd);
          if (r === "stdout") lastDownload = true;
          else if (r) return r;
          break;
        }
        case "sudo":
        case "doas":
          return "runs a command as administrator (sudo)";
        case "brew":
          if (/^(install|reinstall|upgrade|tap|bundle|link|cask|update|pin)$/.test(verb)) return `installs software (brew ${verb})`;
          break;
        case "port":
        case "apt":
        case "apt-get":
        case "yum":
        case "dnf":
        case "mas":
          if (/^(install|upgrade|selfupdate|update)$/.test(verb)) return `installs software (${name} ${verb})`;
          break;
        case "pip":
        case "pip3":
        case "pipx":
        case "conda":
        case "mamba":
        case "micromamba":
        case "gem":
        case "cargo":
        case "poetry":
        case "composer":
        case "pdm":
        case "rye":
          if (/^(install|add|upgrade|update|require|inject|create|sync|ensurepath)$/.test(verb)) return `installs software (${name} ${verb})`;
          break;
        case "uv":
          if (/^(add|sync|tool|pip|python|self)$/.test(verb) && !/^(list|show|freeze|check|tree|find|dir)$/.test(sub[1] ?? "")) return `installs software (uv ${verb})`;
          break;
        case "npm":
        case "pnpm":
        case "yarn":
        case "bun":
          if (/^(i|in|ins|install|add|ci|update|up|upgrade|link|dlx|create|init|x|exec|global)$/.test(verb) || (name === "yarn" && !verb)) {
            return `installs software (${name}${verb ? ` ${verb}` : ""})`;
          }
          break;
        case "npx":
        case "bunx":
        case "pnpx":
        case "uvx":
          return `downloads and runs a package (${name})`;
        case "go":
          if (/^(install|get)$/.test(verb)) return `installs software (go ${verb})`;
          break;
        case "python":
        case "python3": {
          const m = args.indexOf("-m");
          if (m >= 0 && /^(pip|pip3|ensurepip|venv)$/.test(args[m + 1] ?? "") && /^(install|download)$|^$/.test(args.slice(m + 2).find((a) => !a.startsWith("-")) ?? "")) {
            if (args[m + 1] !== "venv") return "installs Python packages (pip)";
          }
          break;
        }
        case "git":
          if (/^(clone|submodule|lfs)$/.test(verb) && !args.some((a) => LOCAL_URL.test(a))) return `downloads code (git ${verb})`;
          break;
        case "gh":
          if ((verb === "repo" && sub[1] === "clone") || (verb === "release" && sub[1] === "download") || (verb === "run" && sub[1] === "download") || verb === "extension") {
            return `downloads files (gh ${sub.slice(0, 2).join(" ")})`;
          }
          break;
        case "svn":
          if (/^(checkout|co|export)$/.test(verb)) return "downloads code (svn)";
          break;
        case "scp":
        case "rsync":
        case "sftp":
        case "ftp":
          if (args.some((a) => /^[\w.@-]+:/.test(a) && !a.startsWith("-"))) return `copies files from another computer (${name})`;
          break;
        case "aria2c":
        case "yt-dlp":
        case "youtube-dl":
        case "gallery-dl":
        case "axel":
          return `downloads files (${name})`;
        case "installer":
        case "softwareupdate":
        case "pkgutil":
          if (name !== "pkgutil" || args.some((a) => /^--(expand|install|forget)/.test(a))) return `installs software (${name})`;
          break;
        case "hdiutil":
          if (/^(attach|mount)$/.test(verb)) return "opens a disk image (.dmg)";
          break;
        case "open":
          if (args.some((a) => /\.(dmg|pkg|mpkg|app)\/?$/i.test(a))) return "opens an installer or app";
          break;
        case "launchctl":
          if (/^(load|bootstrap|enable|submit|kickstart)$/.test(verb)) return "sets up something to run in the background";
          break;
        case "crontab":
          if (!args.includes("-l")) return "sets up a scheduled job (crontab)";
          break;
        case "xattr":
          if (args.some((a) => /quarantine/.test(a))) return "removes the download warning from a file";
          break;
        case "spctl":
          return "changes app security settings (spctl)";
        case "cp":
        case "mv":
        case "ln":
        case "ditto":
        case "install":
        case "tee": {
          const target = name === "tee" ? sub : sub.slice(-1);
          for (const t of target) if (installPlace(abs(t))) return `changes ${t}, where software installs itself`;
          break;
        }
      }
    }

    // Python that saves a download with urlretrieve / wget.download.
    if (/\burlretrieve\s*\(|\bwget\.download\s*\(/.test(w.join(" "))) return "downloads files from Python";
  }
  return null;
}

/** "stdout" = prints the download (fine, unless piped into a shell); string = why it asks; null = fine. */
function checkCurl(args: string[], outs: string[], abs: (p: string) => string, inData: (p: string) => boolean): string | null | "stdout" {
  const urls: string[] = [];
  const saved: string[] = [];
  let remoteName = false;
  let outDir = "";
  const WITH_VALUE = new Set("AHmweXrDozdFTubcKExCUYytQPh".split(""));
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--")) {
      const [flag, inline] = a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a, undefined];
      const value = () => inline ?? args[++i] ?? "";
      if (flag === "--output") saved.push(value());
      else if (flag === "--output-dir") outDir = value();
      else if (flag === "--remote-name" || flag === "--remote-name-all" || flag === "--remote-header-name") remoteName = true;
      else if (flag === "--url") urls.push(value());
      else if (/^--(header|user-agent|max-time|connect-timeout|retry|retry-delay|retry-max-time|write-out|referer|request|range|max-redirs|dump-header|time-cond|data\S*|form\S*|json|upload-file|user|cookie|cookie-jar|config|cert|proxy|continue-at|limit-rate|resolve|connect-to|interface|cacert|key)$/.test(flag) && inline === undefined) i++;
      continue;
    }
    if (a.startsWith("-") && a.length > 1) {
      for (let j = 1; j < a.length; j++) {
        const c = a[j];
        if (c === "O" || c === "J") remoteName = true;
        if (WITH_VALUE.has(c)) {
          const v = a.slice(j + 1) || args[++i] || "";
          if (c === "o") saved.push(v);
          break;
        }
      }
      continue;
    }
    urls.push(a);
  }
  if (urls.length && urls.every((u) => LOCAL_URL.test(u))) return null; // Agent World itself
  const targets = [...saved.filter((s) => s !== "-"), ...outs];
  if (remoteName) for (const u of urls) targets.push(path.posix.join(outDir || ".", path.posix.basename(u.split(/[?#]/)[0]) || "index.html"));
  if (!targets.length) return "stdout";
  return checkSaved(targets, urls, abs, inData);
}

function checkWget(args: string[], outs: string[], abs: (p: string) => string, inData: (p: string) => boolean, cwd: string): string | null | "stdout" {
  const urls: string[] = [];
  let doc: string | null = null;
  let dir = "";
  let spider = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--spider") spider = true;
    else if (a.startsWith("--output-document=")) doc = a.slice(18);
    else if (a === "--output-document") doc = args[++i] ?? "";
    else if (a.startsWith("--directory-prefix=")) dir = a.slice(19);
    else if (a === "--directory-prefix") dir = args[++i] ?? "";
    else if (/^-[a-zA-Z]*O/.test(a)) doc = a.slice(a.indexOf("O") + 1) || args[++i] || "";
    else if (/^-[a-zA-Z]*P/.test(a)) dir = a.slice(a.indexOf("P") + 1) || args[++i] || "";
    else if (/^-[a-zA-Z]*[oaUeit]$/.test(a) || /^--(user-agent|header|tries|timeout|wait|output-file|append-output|input-file|execute)$/.test(a)) i++;
    else if (!a.startsWith("-")) urls.push(a);
  }
  if (spider) return null;
  if (urls.length && urls.every((u) => LOCAL_URL.test(u))) return null;
  if (doc === "-") return "stdout";
  const targets = doc !== null ? [doc] : urls.map((u) => path.posix.join(dir || cwd, path.posix.basename(u.split(/[?#]/)[0]) || "index.html"));
  return checkSaved([...targets, ...outs], urls, abs, inData);
}

function checkSaved(targets: string[], urls: string[], abs: (p: string) => string, inData: (p: string) => boolean): string | null {
  for (const t of targets) {
    if (t === "/dev/null") continue;
    if (!inData(abs(t))) return `saves a download to ${t.length > 60 ? `${t.slice(0, 57)}…` : t}, outside Agent World`;
    if (PROGRAM_EXT.test(t)) return `downloads a program or archive (${path.posix.basename(t)})`;
  }
  for (const u of urls) if (PROGRAM_EXT.test(u.split(/[?#]/)[0])) return `downloads a program or archive (${path.posix.basename(u.split(/[?#]/)[0])})`;
  return null;
}

/** A sec.gov request made directly (Agent World's SEC helper should be used instead). */
export function directSecRequest(cmd: string): boolean {
  return /\b(curl|wget)\b/.test(cmd) && /https?:\/\/([a-z0-9-]+\.)*sec\.gov\b/i.test(cmd);
}
