"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RichMarkdown } from "@/components/chat/RichMarkdown";
import type { AgentConfig } from "@/lib/agents/types";
import { prettyToolName, type ChatItem, type StreamEvent } from "@/lib/agents/events";

/** The chat console for one agent. Each agent keeps its own session. */
export default function Console({
  agent,
  busyElsewhere,
  onBusyChange,
  thread,
  title,
  subtitle,
  intro,
  starters,
  outbox,
}: {
  agent: AgentConfig;
  /** True when the agent is running an automation. */
  busyElsewhere: boolean;
  onBusyChange: (busy: boolean) => void;
  /** A separate chat with this agent, e.g. one per class. */
  thread?: string;
  title?: string;
  subtitle?: string;
  intro?: string;
  starters?: string[];
  /** A message the page wants sent, e.g. a quick add that needs a lookup. Sent once per id. */
  outbox?: { id: number; text: string } | null;
}) {
  const query = thread ? `?thread=${encodeURIComponent(thread)}` : "";
  const [items, setItems] = useState<ChatItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  // Files picked, dropped or pasted, waiting to go with the next message.
  const [pending, setPending] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  // Full screen: the chat covers the whole window. Remembered per chat.
  const fullKey = `aw.chat.full.${agent.id}${thread ? `.${thread}` : ""}`;
  const [full, setFull] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const addFiles = (list: FileList | File[] | null) => {
    const picked = Array.from(list ?? []).filter((f) => f.size > 0);
    if (!picked.length) return;
    setUploadError(null);
    setPending((prev) => {
      const next = [...prev];
      for (const f of picked) if (!next.some((p) => p.name === f.name && p.size === f.size)) next.push(f);
      if (next.length > 10) setUploadError("Up to 10 files per message.");
      return next.slice(0, 10);
    });
  };

  const load = useCallback(async () => {
    const res = await fetch(`/api/agents/${agent.id}${query}`, { cache: "no-store" });
    if (res.ok) setItems((await res.json()).items);
    setLoaded(true);
  }, [agent.id, query]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  // Reload once an automation run on this agent finishes.
  const wasBusy = useRef(busyElsewhere);
  useEffect(() => {
    if (wasBusy.current && !busyElsewhere && !sending) void load();
    wasBusy.current = busyElsewhere;
  }, [busyElsewhere, sending, load]);

  useEffect(() => {
    const t = setTimeout(() => setFull(localStorage.getItem(fullKey) === "1"), 0);
    return () => clearTimeout(t);
  }, [fullKey]);

  const toggleFull = useCallback(
    (on: boolean) => {
      setFull(on);
      if (on) localStorage.setItem(fullKey, "1");
      else localStorage.removeItem(fullKey);
    },
    [fullKey],
  );

  // Esc leaves full screen; the page behind doesn't scroll while it's up.
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") toggleFull(false);
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [full, toggleFull]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [items, full]);

  const acting = sending || busyElsewhere;

  async function send(text: string) {
    const message = text.trim();
    const attach = pending;
    if ((!message && !attach.length) || acting) return;
    setInput("");
    setPending([]);
    setUploadError(null);
    setSending(true);
    onBusyChange(true);
    const local = (item: ChatItem) => setItems((prev) => [...prev, item]);

    try {
      let files: { name: string; path: string; size: number }[] = [];
      if (attach.length) {
        const form = new FormData();
        for (const f of attach) form.append("files", f, f.name);
        const up = await fetch(`/api/agents/${agent.id}/upload`, { method: "POST", body: form });
        const data = await up.json().catch(() => ({}));
        if (!up.ok) {
          setPending(attach);
          setInput(text);
          throw new Error(data.error ?? `Upload failed (${up.status})`);
        }
        files = data.files;
      }
      local({ ...stamp(), kind: "user", text: message, ...(files.length ? { files } : {}) });
      const res = await fetch(`/api/agents/${agent.id}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, thread, files: files.map((f) => f.path) }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? `Request failed (${res.status})`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let replyId: string | null = null;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const ev = JSON.parse(line) as StreamEvent;
          if (ev.type === "text") {
            if (!replyId) {
              const item: ChatItem = { ...stamp(), kind: "assistant", text: ev.text };
              replyId = item.id;
              local(item);
            } else {
              const id = replyId;
              setItems((prev) => prev.map((i) => (i.id === id && i.kind === "assistant" ? { ...i, text: i.text + ev.text } : i)));
            }
          } else if (ev.type === "rollback") {
            const id = replyId;
            if (id) setItems((prev) => prev.map((i) => (i.id === id && i.kind === "assistant" ? { ...i, text: i.text.slice(0, Math.max(0, i.text.length - ev.chars)) } : i)));
          } else if (ev.type === "tool") {
            replyId = null;
            local({ ...stamp(), id: ev.id, kind: "tool", name: ev.name, detail: ev.detail, status: "running" });
          } else if (ev.type === "tool_done") {
            setItems((prev) =>
              prev.map((i) => (i.id === ev.id && i.kind === "tool" ? { ...i, status: ev.ok ? "done" : "error" } : i)),
            );
          } else if (ev.type === "notice") {
            local({ ...stamp(), kind: "notice", level: ev.level, text: ev.text });
          }
        }
      }
    } catch (err) {
      local({ ...stamp(), kind: "notice", level: "error", text: err instanceof Error ? err.message : "Something went wrong." });
    } finally {
      setSending(false);
      onBusyChange(false);
    }
  }

  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  });
  const sentOutbox = useRef<number | null>(null);
  useEffect(() => {
    if (!outbox || sentOutbox.current === outbox.id) return;
    sentOutbox.current = outbox.id;
    const t = setTimeout(() => void sendRef.current(outbox.text), 0);
    return () => clearTimeout(t);
  }, [outbox]);

  async function newSession() {
    const res = await fetch(`/api/agents/${agent.id}${query}`, { method: "DELETE" });
    if (res.ok) setItems([]);
  }

  return (
    <div className={full ? "hud-bg fixed inset-0 z-40 flex flex-col" : "flex h-full min-h-0 flex-col"}>
      <div className="flex items-center gap-3 border-b border-cyan-400/20 px-4 py-2.5">
        <span className="grid h-9 w-9 place-items-center rounded-full border border-cyan-300/60 font-mono text-[11px] font-bold text-cyan-100">
          {agent.code}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-semibold text-cyan-50">{title ?? agent.name}</span>
            <span
              className={`shrink-0 whitespace-nowrap font-mono text-[10px] tracking-widest ${acting ? "blink text-amber-300" : "text-emerald-300/80"}`}
            >
              {acting ? (busyElsewhere && !sending ? "● RUNNING AUTOMATION" : "● ACTING") : "● STANDBY"}
            </span>
          </div>
          <p className="truncate text-xs text-cyan-200/60">{subtitle ?? agent.role}</p>
        </div>
        {items.length > 0 && !acting && (
          <button
            type="button"
            onClick={newSession}
            className="hud-label rounded border border-cyan-400/30 px-2.5 py-1.5 hover:bg-cyan-400/10"
          >
            New session
          </button>
        )}
        <button
          type="button"
          onClick={() => toggleFull(!full)}
          title={full ? "Exit full screen (Esc)" : "Full screen"}
          aria-label={full ? "Exit full screen" : "Full screen"}
          aria-pressed={full}
          className="grid h-8 w-8 shrink-0 place-items-center rounded border border-cyan-400/30 text-cyan-100 hover:bg-cyan-400/10"
        >
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
            {full ? (
              <path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" />
            ) : (
              <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />
            )}
          </svg>
        </button>
      </div>

      <div
        ref={scrollRef}
        className={`hud-scroll min-h-0 flex-1 space-y-2.5 overflow-y-auto py-3 ${full ? "px-[max(1rem,calc((100%_-_64rem)/2))]" : "px-4"} ${dragging ? "outline-2 -outline-offset-4 outline-dashed outline-cyan-300/70" : ""}`}
        aria-live="polite"
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          setDragging(false);
          addFiles(e.dataTransfer.files);
        }}
      >
        {loaded && items.length === 0 && (
          <div className="space-y-3 py-2">
            <p className="text-sm text-cyan-100/80">
              {intro ??
                `${agent.name} is online. It can search the web${agent.chrome ? ", browse with Chrome" : ""}, and keep files in its own folder. Ask it anything.`}
            </p>
            <div className="flex flex-wrap gap-2">
              {(starters ?? agent.starters ?? []).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => send(s)}
                  className="rounded border border-cyan-400/30 bg-cyan-400/5 px-3 py-1.5 text-left text-sm text-cyan-100 hover:bg-cyan-400/15"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {items.map((item) => (
          <Item key={item.id} item={item} agentId={agent.id} />
        ))}
        {sending && items[items.length - 1]?.kind === "user" && (
          <p className="blink font-mono text-xs text-cyan-300/80">▸ {agent.name} is thinking…</p>
        )}
      </div>

      {(pending.length > 0 || uploadError) && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-cyan-400/20 px-3 pt-2.5">
          {pending.map((f, i) => (
            <span key={`${f.name}-${f.size}`} className="flex max-w-full items-center gap-1.5 rounded border border-cyan-300/40 bg-cyan-400/10 py-1 pl-2 pr-1 text-xs text-cyan-50">
              <span aria-hidden>📎</span>
              <span className="truncate">{f.name}</span>
              <span className="shrink-0 text-cyan-200/55">{size(f.size)}</span>
              <button
                type="button"
                onClick={() => setPending((prev) => prev.filter((_, j) => j !== i))}
                aria-label={`Remove ${f.name}`}
                className="shrink-0 rounded px-1 text-cyan-200/70 hover:bg-cyan-400/15 hover:text-cyan-50"
              >
                ×
              </button>
            </span>
          ))}
          {uploadError && <span className="text-xs text-rose-300">{uploadError}</span>}
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(input);
        }}
        className={`flex gap-2 py-3 ${full ? "px-[max(0.75rem,calc((100%_-_64rem)/2))]" : "px-3"} ${pending.length || uploadError ? "" : "border-t border-cyan-400/20"}`}
      >
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={acting}
          title="Attach files (or drop them on the chat, or paste a screenshot)"
          aria-label="Attach files"
          className="grid w-11 shrink-0 place-items-center rounded border border-cyan-400/30 text-lg text-cyan-100 hover:bg-cyan-400/10 disabled:opacity-35"
        >
          📎
        </button>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onPaste={(e) => {
            if (e.clipboardData.files.length) {
              e.preventDefault();
              addFiles(e.clipboardData.files);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send(input);
            }
          }}
          rows={1}
          disabled={acting}
          placeholder={acting ? `${agent.name} is working…` : `Message ${title ?? agent.name}…`}
          aria-label={`Message ${agent.name}`}
          className="min-h-11 flex-1 resize-none rounded border border-cyan-400/30 bg-black/30 px-3 py-2.5 text-sm text-cyan-50 placeholder:text-cyan-200/40 outline-none focus:border-cyan-300"
        />
        <button
          type="submit"
          disabled={acting || (!input.trim() && !pending.length)}
          className="rounded border border-cyan-300/70 bg-cyan-400/15 px-4 font-mono text-xs font-bold tracking-widest text-cyan-50 hover:bg-cyan-400/25 disabled:opacity-35"
        >
          SEND
        </button>
      </form>
    </div>
  );
}

function stamp() {
  return { id: crypto.randomUUID(), at: Date.now() };
}

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function Item({ item, agentId }: { item: ChatItem; agentId: string }) {
  if (item.kind === "user") {
    return (
      <div className="flex flex-col items-end gap-1.5">
        {item.files?.length ? (
          <div className="flex max-w-[85%] flex-wrap justify-end gap-1.5">
            {item.files.map((f) => (
              <a
                key={f.path}
                href={`/api/agents/${agentId}/upload?path=${encodeURIComponent(f.path)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex max-w-full items-center gap-1.5 rounded border border-cyan-300/40 bg-black/30 px-2 py-1 text-xs text-cyan-50 hover:bg-cyan-400/10"
              >
                <span aria-hidden>📎</span>
                <span className="truncate">{f.name}</span>
                <span className="shrink-0 text-cyan-200/55">{size(f.size)}</span>
              </a>
            ))}
          </div>
        ) : null}
        {item.text && (
          <div className="max-w-[85%] whitespace-pre-wrap rounded border border-cyan-300/40 bg-cyan-400/10 px-3 py-2 text-sm text-cyan-50">
            {item.text}
          </div>
        )}
      </div>
    );
  }
  if (item.kind === "assistant") {
    return (
      <div className="chat-md max-w-[92%] text-sm leading-relaxed text-cyan-50/95">
        <RichMarkdown agentId={agentId} text={item.text.replace(/\[\[LOGIN NEEDED:\s*([^|\]]+?)\s*(?:\|[^\]]*)?\]\]/gi, "🔐 Sign-in needed: $1")} />
      </div>
    );
  }
  if (item.kind === "tool") {
    const icon = item.status === "running" ? "◌" : item.status === "done" ? "✓" : "✕";
    const color = item.status === "running" ? "text-amber-300 blink" : item.status === "done" ? "text-emerald-300" : "text-rose-300";
    return (
      <div className="flex items-center gap-2 rounded border border-cyan-400/15 bg-black/25 px-2.5 py-1.5 font-mono text-[11px] text-cyan-200/80">
        <span className={color}>{icon}</span>
        <span className="text-cyan-100">{prettyToolName(item.name)}</span>
        {item.detail && <span className="truncate text-cyan-200/55">{item.detail}</span>}
      </div>
    );
  }
  return (
    <p
      className={`rounded border px-3 py-2 text-sm ${
        item.level === "error" ? "border-rose-400/40 bg-rose-500/10 text-rose-200" : "border-amber-300/40 bg-amber-400/10 text-amber-100"
      }`}
      role="alert"
    >
      {item.text}
    </p>
  );
}
