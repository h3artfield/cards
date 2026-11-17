import type { AdminSession } from "../types";
import { TurnStopped, readAgentRequest, runAgentTurn, type AgentToolName, type AgentTurnResult } from "./agent";
import { readCustomerRefs } from "./redact";
import type { ShopDataLoader } from "./load";
import type { AgentModel } from "./openai-tools";
import { attachPicked, type AmbiguousName, type CustomerRef } from "./redact";
import type { ShopRedaction } from "./redact-load";
import type { ModelPrice } from "./model-prices";
import { capResetsOn, checkSpend, meter, microToDollars } from "./spend";
import type { UsageStore } from "./usage-store";

/**
 * Everything the chat route does after sign-in is checked, with its
 * dependencies passed in so it can be tested without a database, a model or a
 * web server.
 */

export const SHOP_AGENT_RATE_LIMIT = 20;
export const SHOP_AGENT_RATE_WINDOW_MS = 60_000;
export const DEFAULT_AGENT_DAILY_TURNS = 200;

/** The conversation model's name, or null when the agent is not switched on. */
export function staffAgentModel(): string | null {
  return process.env.STAFF_AGENT_MODEL?.trim() || null;
}

export function staffAgentDailyTurns(): number {
  const raw = Number.parseInt(process.env.STAFF_AGENT_DAILY_TURNS ?? "", 10);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_AGENT_DAILY_TURNS;
}

/** A conversation is with a person. A display screen has none behind it. */
export function agentAvailableTo(input: {
  session: Pick<AdminSession, "role">;
  staff: unknown | null;
  setupNeeded: boolean;
}): boolean {
  return Boolean(input.staff) || input.setupNeeded || input.session.role === "platform";
}

export type ShopAgentOutcome =
  | "answered"
  | "off"
  | "sign_in_needed"
  | "bad_request"
  | "bad_customer"
  | "rate_limited"
  | "daily_limit"
  | "no_price"
  | "cap_reached"
  | "stopped"
  | "error";

/** One line per turn. It never holds what was said, by either side. */
export type ShopAgentAudit = {
  severity: "INFO" | "WARNING";
  event: "shop_agent";
  userId: string;
  staffId: string | null;
  storeId: string;
  tools: AgentToolName[];
  modelCalls: number;
  historyTurns: number;
  flagged: boolean;
  /** How many names, emails and phones were taken out before the model saw the text. */
  redactions: number;
  /** How many customers the person picked. Never which. */
  customersPicked: number;
  /** What this turn's model calls cost, in millionths of a dollar. */
  costMicro: number;
  outcome: ShopAgentOutcome;
  ms: number;
  ok: boolean;
};

export type ShopAgentInput = {
  body: unknown;
  storeId: string;
  session: Pick<AdminSession, "userId" | "role">;
  staff: { staffId: string } | null;
  setupNeeded: boolean;
};

export type ShopAgentDeps = {
  /** Null when `STAFF_AGENT_MODEL` is not set. */
  model: AgentModel | null;
  /** The model's name, for looking up its price. */
  modelName: string | null;
  /** Daily turn counts and the month's spend, shared across servers. */
  usage: UsageStore;
  dailyLimit: number;
  /** Defaults to the shipped price table and the configured cap. Tests pass their own. */
  prices?: Record<string, ModelPrice>;
  capMicro?: number;
  loader: ShopDataLoader;
  /** Takes customer and staff names out of typed text before any model sees it. */
  redaction: ShopRedaction;
  now: () => Date;
  /** The shop's calendar day for `now`, for the daily count. */
  today: (now: Date) => string;
  allow: (key: string) => boolean;
  audit: (line: ShopAgentAudit) => void;
};

export type ShopAgentResponse = Pick<AgentTurnResult, "text" | "panels" | "confirms" | "caution" | "report"> & {
  /** The person's message as the model was shown it. The browser sends this back as history. */
  sent: string;
  /** Which token is which customer in this conversation. The browser shows the names. */
  refs: CustomerRef[];
  /** Names that fit several customers; the browser asks which. */
  ambiguous: AmbiguousName[];
};

export type ShopAgentResult =
  | { status: 200; body: ShopAgentResponse }
  | { status: 400 | 402 | 403 | 429 | 500 | 503; body: { error: string } };

/** What a streamed turn reports while it runs. */
export type ShopAgentEvents = {
  /** Every check has passed and the turn is about to run. Nothing is streamed before this. */
  start?: () => void;
  status?: (text: string) => void;
  text?: (delta: string) => void;
  /** Stops the turn between model calls. */
  signal?: AbortSignal;
};

export async function handleShopAgent(
  input: ShopAgentInput,
  deps: ShopAgentDeps,
  events: ShopAgentEvents = {},
): Promise<ShopAgentResult> {
  const started = Date.now();
  let tools: AgentToolName[] = [];
  let modelCalls = 0;
  let historyTurns = 0;
  let flagged = false;
  let redactions = 0;
  let customersPicked = 0;
  let costMicro = 0;

  const done = (outcome: ShopAgentOutcome, result: ShopAgentResult): ShopAgentResult => {
    const ok = outcome !== "error";
    // (A turn the person stopped is not an error.)
    deps.audit({
      severity: ok ? "INFO" : "WARNING",
      event: "shop_agent",
      userId: input.session.userId,
      staffId: input.staff?.staffId ?? null,
      storeId: input.storeId,
      tools,
      modelCalls,
      historyTurns,
      flagged,
      redactions,
      customersPicked,
      costMicro,
      outcome,
      ms: Date.now() - started,
      ok,
    });
    return result;
  };

  try {
    if (!deps.model || !deps.modelName) {
      return done("off", { status: 503, body: { error: "The assistant isn't switched on yet." } });
    }
    if (!agentAvailableTo(input)) {
      return done("sign_in_needed", { status: 403, body: { error: "Sign in with your PIN to use the assistant." } });
    }
    const request = readAgentRequest(input.body);
    if (!request) return done("bad_request", { status: 400, body: { error: "Type a question first." } });
    historyTurns = request.history.length;

    const person = input.staff?.staffId ?? input.session.userId;
    if (!deps.allow(`shop-agent:${person}`)) {
      return done("rate_limited", {
        status: 429,
        body: { error: "Too many questions at once. Wait a minute and try again." },
      });
    }
    const now = deps.now();
    const day = deps.today(now);
    const month = day.slice(0, 7);

    // Money first: no price on file, or the month's cap reached, and no model is called.
    const gate = await checkSpend({
      store: deps.usage,
      storeId: input.storeId,
      month,
      model: deps.modelName,
      prices: deps.prices,
      capMicro: deps.capMicro,
    });
    if (!gate.ok && gate.reason === "no_price") {
      return done("no_price", {
        status: 503,
        body: { error: "The assistant is switched off until its prices are confirmed. Ask the owner." },
      });
    }
    if (!gate.ok) {
      return done("cap_reached", {
        status: 402,
        body: {
          error: `The assistant has reached this month's spending limit of ${microToDollars(gate.capMicro)}. It starts again on ${capResetsOn(month)}. The search box still works.`,
        },
      });
    }

    if (!(await deps.usage.takeDailyTurn({ storeId: input.storeId, staffId: person, day, limit: deps.dailyLimit }))) {
      return done("daily_limit", {
        status: 429,
        body: { error: "You've reached today's limit for the assistant. It resets tomorrow." },
      });
    }

    // Redaction at the door. Nothing typed reaches a model before this.
    const redactor = await deps.redaction.forStore(input.storeId);
    const given = readCustomerRefs(input.body as Record<string, unknown>, redactor);
    if (!given.ok) {
      return done("bad_customer", {
        status: 400,
        body: { error: "That customer isn't on file for this store. Pick them again." },
      });
    }
    customersPicked = given.picked.length;
    let refs = given.refs;
    const ambiguous: AmbiguousName[] = [];
    // History comes from the browser, so it is cleaned again here.
    const history = request.history.map((turn) => {
      const cleaned = redactor.redact(turn.text, refs);
      refs = cleaned.refs;
      redactions += cleaned.count;
      return { role: turn.role, text: cleaned.text };
    });
    const cleaned = redactor.redact(request.message, refs, given.picked);
    redactions += cleaned.count;
    ambiguous.push(...cleaned.ambiguous);
    const attached = attachPicked(cleaned.text, given.picked, cleaned.refs);
    refs = attached.refs;

    // Every model call in the turn is priced as it returns, and the total is
    // added to the store's month whether the turn finishes or fails.
    const metered = meter(deps.model, gate.price);
    let turn: AgentTurnResult | undefined;
    let stopped = false;
    const ranSoFar: AgentToolName[] = [];
    events.start?.();
    try {
      turn = await runAgentTurn(
        { message: attached.text, history, storeId: input.storeId, session: input.session },
        {
          model: metered.model,
          loader: deps.loader,
          now,
          signal: events.signal,
          onStatus: events.status,
          onText: events.text,
          onTool: (tool) => ranSoFar.push(tool),
        },
      );
    } catch (err) {
      // The person pressed Stop or left. What was spent so far is still counted below.
      if (err instanceof TurnStopped || events.signal?.aborted) stopped = true;
      else throw err;
    } finally {
      costMicro = metered.totalMicro();
      await deps.usage
        .addSpend({ storeId: input.storeId, month, micro: costMicro, calls: metered.calls() })
        .catch(() => undefined);
    }
    if (stopped || !turn) {
      // The line still says what was done and paid for before the stop.
      tools = ranSoFar;
      modelCalls = metered.calls();
      return done("stopped", { status: 500, body: { error: "Stopped." } });
    }
    tools = turn.tools;
    modelCalls = turn.modelCalls;
    flagged = Boolean(turn.caution);
    return done("answered", {
      status: 200,
      body: {
        text: turn.text,
        panels: turn.panels,
        confirms: turn.confirms,
        caution: turn.caution,
        report: turn.report,
        sent: attached.text,
        refs,
        ambiguous,
      },
    });
  } catch {
    return done("error", {
      status: 500,
      body: { error: "Couldn't work that out just now. Try again in a moment." },
    });
  }
}
