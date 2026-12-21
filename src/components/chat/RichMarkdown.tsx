"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Chart, parseChart } from "./Chart";

/**
 * Markdown for agent replies, with visuals:
 *   ```chart  JSON spec → interactive SVG chart (see Chart.tsx)
 *   ```svg    a diagram the agent drew → shown as an image (scripts never run)
 *   ```html   a small interactive visual → sandboxed frame (no access to Agent World)
 *   ![alt](charts/x.png)  an image file in the agent's folder (e.g. a matplotlib chart)
 * Half-streamed blocks show a placeholder until the closing fence arrives.
 */
export function RichMarkdown({ text, agentId }: { text: string; agentId?: string }) {
  // Stable component types, so streaming re-renders don't remount charts or reload frames.
  const components = useMemo<Components>(() => ({ pre: VisualPre, img: imageFor(agentId) }), [agentId]);
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {text}
    </ReactMarkdown>
  );
}

const VisualPre: NonNullable<Components["pre"]> = function VisualPre({ children, node, ...rest }) {
  const code = node?.children?.[0];
  if (code && code.type === "element" && code.tagName === "code") {
    const cls = (code.properties?.className as string[] | undefined) ?? [];
    const lang = cls
      .find((c) => c.startsWith("language-"))
      ?.slice(9)
      .toLowerCase();
    const source = code.children.map((c) => (c.type === "text" ? c.value : "")).join("");
    if (lang === "chart") return <ChartBlock source={source} />;
    if (lang === "svg") return <SvgBlock source={source} />;
    if (lang === "html" && /<(svg|canvas|script|div|style|body)\b/i.test(source)) return <HtmlBlock source={source} />;
  }
  return <pre {...rest}>{children}</pre>;
};

function imageFor(agentId?: string): NonNullable<Components["img"]> {
  return function AgentImage({ src, alt }) {
    const url = imageUrl(typeof src === "string" ? src : "", agentId);
    if (!url) return <span>{alt}</span>;
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" className="my-2 block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={alt ?? ""} className="max-h-[420px] max-w-full rounded border border-cyan-400/20 bg-white/5" loading="lazy" />
      </a>
    );
  };
}

/** Web images load as-is; local paths go through the agent's image route. */
function imageUrl(src: string, agentId?: string): string | null {
  if (!src) return null;
  if (/^(https?:|data:image\/)/i.test(src)) return src;
  if (src.startsWith("/api/")) return src;
  if (!agentId) return null;
  return `/api/agents/${agentId}/image?path=${encodeURIComponent(src)}`;
}

function Pending({ label }: { label: string }) {
  return (
    <div className="my-2 flex h-24 items-center justify-center rounded border border-dashed border-cyan-400/25 font-mono text-[11px] text-cyan-200/60">
      <span className="blink">◌</span>&nbsp;{label}
    </div>
  );
}

function ChartBlock({ source }: { source: string }) {
  const spec = parseChart(source);
  if (spec === "parse") return <Pending label="Drawing chart…" />;
  if (typeof spec === "string") return <pre className="text-rose-200">Chart error: {spec}</pre>;
  return <Chart spec={spec} />;
}

function SvgBlock({ source }: { source: string }) {
  const svg = source.trim();
  if (!/<\/svg>\s*$/i.test(svg)) return <Pending label="Drawing diagram…" />;
  const withNs = svg.includes("xmlns=") ? svg : svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return (
    <div className="my-2 rounded border border-cyan-400/20 bg-[#061630]/80 p-2">
      {/* An <img> never runs scripts or loads anything outside the SVG. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(withNs)}`} alt="Diagram" className="mx-auto block h-auto max-w-full" />
    </div>
  );
}

const FRAME_BASE = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com; style-src 'unsafe-inline' https:; img-src data: blob: https:; font-src data: https:"><style>html,body{margin:0;background:transparent}body{display:flow-root;padding:4px;color:#e6f6ff;font:13px ui-sans-serif,system-ui,sans-serif}</style>`;
const FRAME_SIZER = `<script>(function(){function send(){parent.postMessage({awFrame:1,h:Math.ceil(document.body.scrollHeight)},"*")}new ResizeObserver(send).observe(document.body);addEventListener("load",send);addEventListener("message",function(e){if(e.data==="awSize")send()});})()</script>`;

function HtmlBlock({ source }: { source: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(120);
  const done = /<\/(html|body|div|svg|script|canvas)>\s*$/i.test(source.trim());
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow) return;
      const h = (e.data as { awFrame?: number; h?: number })?.h;
      if (typeof h === "number") setHeight(Math.max(60, Math.min(900, h)));
    };
    window.addEventListener("message", onMessage);
    // The frame may have loaded before this listener existed (server-rendered page): ask again.
    ref.current?.contentWindow?.postMessage("awSize", "*");
    return () => window.removeEventListener("message", onMessage);
  }, []);
  if (!done) return <Pending label="Building visual…" />;
  return (
    <iframe
      ref={ref}
      title="Visual"
      // Scripts only, in an opaque origin: it can't read Agent World, its cookies, or its APIs.
      sandbox="allow-scripts"
      srcDoc={`${FRAME_BASE}${source}${FRAME_SIZER}`}
      onLoad={() => ref.current?.contentWindow?.postMessage("awSize", "*")}
      className="my-2 block w-full rounded border border-cyan-400/20 bg-[#061630]/80"
      style={{ height }}
    />
  );
}
