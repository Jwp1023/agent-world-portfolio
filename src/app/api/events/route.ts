import { subscribe } from "@/lib/server/bus";

/** Live system log for the HUD (Server-Sent Events). */
export async function GET(request: Request) {
  const encoder = new TextEncoder();
  let unsubscribe = () => {};
  let ping: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          unsubscribe();
        }
      };
      send(": connected\n\n");
      unsubscribe = subscribe((event) => send(`data: ${JSON.stringify(event)}\n\n`));
      ping = setInterval(() => send(": ping\n\n"), 20_000);
      request.signal.addEventListener("abort", () => {
        unsubscribe();
        clearInterval(ping);
        try {
          controller.close();
        } catch {}
      });
    },
    cancel() {
      unsubscribe();
      clearInterval(ping);
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
}
