import type { ShopAgentEvents, ShopAgentResult } from "./agent-handle";

/**
 * Turns one chat turn into a streamed response.
 *
 * Nothing is streamed until every check has passed: a refusal (sign-in, bad
 * request, limits, the cap, a missing price) comes back as ordinary JSON with
 * its status code, exactly as before. Only a turn that actually runs streams:
 *
 *   event: status   {"text":"Looking up sales…"}   (fixed words, never the model's)
 *   event: done     { text, panels, confirms, caution?, report?, sent, refs, ambiguous }
 *   event: error    {"error":"Couldn't work that out just now. Try again in a moment."}
 *
 * The model's words are never streamed. A figure that has not passed the
 * figure check must not reach the screen, even for a second: a clerk reading a
 * price aloud cannot un-say it. While the model writes, the person sees
 * "Checking the figures…"; the words arrive whole, checked, in `done`.
 */

export const CHECKING_STATUS = "Checking the figures…";

export const STREAM_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  "X-Accel-Buffering": "no",
} as const;

export function sseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export type StreamedTurn =
  | { kind: "json"; result: ShopAgentResult }
  | { kind: "stream"; body: ReadableStream<Uint8Array>; finished: Promise<void> };

export async function streamAgentTurn(
  run: (events: ShopAgentEvents) => Promise<ShopAgentResult>,
  signal?: AbortSignal,
): Promise<StreamedTurn> {
  const encoder = new TextEncoder();
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  let closed = false;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    cancel() {
      closed = true;
    },
  });
  const send = (event: string, data: unknown) => {
    if (closed || !controller) return;
    try {
      controller.enqueue(encoder.encode(sseEvent(event, data)));
    } catch {
      closed = true;
    }
  };

  let markStarted: () => void = () => {};
  const started = new Promise<"started">((resolve) => {
    markStarted = () => resolve("started");
  });
  let writing = false;
  const result = run({
    start: markStarted,
    status: (text) => {
      writing = false;
      send("status", { text });
    },
    // The words themselves are dropped here. Only the fact that writing began is sent, once per stretch.
    text: () => {
      if (writing) return;
      writing = true;
      send("status", { text: CHECKING_STATUS });
    },
    signal,
  });

  const first = await Promise.race([started, result]);
  if (first !== "started") return { kind: "json", result: first };

  const finished = result
    .then((final) => {
      if (final.status === 200) send("done", final.body);
      else send("error", final.body);
    })
    .catch(() => send("error", { error: "Couldn't work that out just now. Try again in a moment." }))
    .finally(() => {
      if (!closed) {
        closed = true;
        try {
          controller?.close();
        } catch {
          // already closed by the reader
        }
      }
    });
  return { kind: "stream", body, finished };
}
