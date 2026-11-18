/**
 * How another part of the admin asks the store assistant to open with a customer picked.
 *
 * A page calls `askAssistantAbout(id)`; the assistant's drawer, when it is on the page, hears it. Nothing here
 * talks to the server or the model. The drawer decides what to do with the id: it only picks a customer who is
 * in its own store's list, it sends nothing, and the person still types the question.
 *
 * The listeners live in this module, not on `window`, so only code that imports it can ask.
 */

export type AssistantOpenRequest = { customerId: string };

const MAX_ID_CHARS = 200;
const handlers = new Set<(request: AssistantOpenRequest) => void>();
const watchers = new Set<() => void>();

function tellWatchers(): void {
  for (const watcher of [...watchers]) {
    try {
      watcher();
    } catch {
      // One broken watcher must not stop the others.
    }
  }
}

/** A customer id fit to pass on: a plain, short string. Anything else is dropped. */
export function readAssistantOpenRequest(customerId: unknown): AssistantOpenRequest | null {
  if (typeof customerId !== "string") return null;
  const id = customerId.trim();
  if (!id || id.length > MAX_ID_CHARS) return null;
  return { customerId: id };
}

/**
 * Asks the assistant to open about this customer. True when an assistant heard it; false when none is on the
 * page (it is switched off, or nobody is signed in) or the id is not usable.
 */
export function askAssistantAbout(customerId: unknown): boolean {
  const request = readAssistantOpenRequest(customerId);
  if (!request || handlers.size === 0) return false;
  for (const handler of [...handlers]) {
    try {
      handler({ ...request });
    } catch {
      // A failing listener must not break the page that asked.
    }
  }
  return true;
}

/** The assistant's side: hear requests until the returned function is called. */
export function onAssistantOpenRequest(handler: (request: AssistantOpenRequest) => void): () => void {
  handlers.add(handler);
  tellWatchers();
  return () => {
    if (handlers.delete(handler)) tellWatchers();
  };
}

/** Whether an assistant is on the page to hear a request. For showing or hiding the button. */
export function assistantIsListening(): boolean {
  return handlers.size > 0;
}

/** Tells `watcher` whenever `assistantIsListening()` may have changed (the shape React's useSyncExternalStore takes). */
export function watchAssistantListening(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
}

export const ASSISTANT_MAX_PICKED = 5;

export type AskedPick =
  | { state: "none" }
  | { state: "waiting" }
  | { state: "picked"; id: string }
  | { state: "already"; id: string }
  | { state: "unknown" }
  | { state: "full"; id: string };

/**
 * What to do with an asked-for customer, given the drawer's own list and current picks. Only a customer in
 * `knownIds` (this store's list) can be picked; while the list is still loading the answer is "waiting".
 */
export function resolveAskedPick(input: { asked: string | null; listLoaded: boolean; knownIds: ReadonlySet<string> | ReadonlyMap<string, unknown>; picked: readonly string[]; max?: number }): AskedPick {
  const { asked, picked } = input;
  if (!asked) return { state: "none" };
  if (!input.listLoaded) return { state: "waiting" };
  if (!input.knownIds.has(asked)) return { state: "unknown" };
  if (picked.includes(asked)) return { state: "already", id: asked };
  if (picked.length >= (input.max ?? ASSISTANT_MAX_PICKED)) return { state: "full", id: asked };
  return { state: "picked", id: asked };
}
