/**
 * Phase 1b, part 2: streaming. No OpenAI, no network: the provider's stream is
 * a list of lines, and the model is scripted.
 *
 *   npx tsx scripts/test-shop-stream.ts
 */
import { handleShopAgent, type ShopAgentAudit, type ShopAgentDeps, type ShopAgentEvents } from "../src/lib/shop-assistant/agent-handle";
import { CHECKING_STATUS, STREAM_HEADERS, sseEvent, streamAgentTurn } from "../src/lib/shop-assistant/agent-stream";
import { createSseParser, historyFor, type ChatItem, type StreamEvent } from "../src/lib/shop-assistant/chat-client";
import { readChatStream, type AgentModel } from "../src/lib/shop-assistant/openai-tools";
import { clearUsageMemory, createUsageStore } from "../src/lib/shop-assistant/usage-store";
import { FIXTURE_NOW as NOW, FIXTURE_STORE as STORE, TEST_PRICES, fixtureLoader } from "./shop-agent-fixtures";

let passed = 0;
let failed = 0;
function assert(cond: boolean, msg: string) {
  if (cond) { passed++; console.log(`  ✓ ${msg}`); }
  else { failed++; console.error(`  ✗ ${msg}`); }
}
function same(got: unknown, want: unknown, msg: string) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  assert(ok, msg);
  if (!ok) console.error(`      got  ${JSON.stringify(got)}\n      want ${JSON.stringify(want)}`);
}
async function* lines(list: string[]): AsyncGenerator<string> {
  for (const line of list) yield line;
}
const chunk = (delta: unknown, extra: Record<string, unknown> = {}) => `data: ${JSON.stringify({ choices: [{ delta }], ...extra })}`;

async function readAll(body: ReadableStream<Uint8Array>, pieceSize = 0): Promise<StreamEvent[]> {
  const parse = createSseParser();
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const events: StreamEvent[] = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const text = decoder.decode(value, { stream: true });
    if (!pieceSize) events.push(...parse(text));
    else for (let i = 0; i < text.length; i += pieceSize) events.push(...parse(text.slice(i, i + pieceSize)));
  }
  return events;
}

async function main() {
  console.log("\nthe provider's stream");
  {
    const seen: string[] = [];
    const reply = await readChatStream(
      lines([
        chunk({ role: "assistant", content: "" }),
        chunk({ content: "You sold " }),
        "",
        ": keep-alive",
        chunk({ content: "$42.50" }),
        chunk({ content: " today." }),
        `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 900, completion_tokens: 12 } })}`,
        "data: [DONE]",
      ]),
      (delta) => seen.push(delta),
    );
    same([reply.text, reply.toolCalls, reply.usage], ["You sold $42.50 today.", [], { inputTokens: 900, outputTokens: 12 }], "words are joined, and the token counts come from the last chunk");
    same(seen, ["You sold ", "$42.50", " today."], "each piece is passed on as it arrives, and empty pieces are not");

    const tools = await readChatStream(
      lines([
        chunk({ tool_calls: [{ index: 0, id: "call_a", function: { name: "sales_summary", arguments: "" } }] }),
        chunk({ tool_calls: [{ index: 0, function: { arguments: '{"per' } }] }),
        chunk({ tool_calls: [{ index: 1, id: "call_b", function: { name: "find_card", arguments: '{"name":' } }] }),
        chunk({ tool_calls: [{ index: 0, function: { arguments: 'iod":"today"}' } }] }),
        chunk({ tool_calls: [{ index: 1, function: { arguments: '"Sol Ring"}' } }] }),
        "data: [DONE]",
      ]),
      (delta) => seen.push(delta),
    );
    same(tools.toolCalls, [{ id: "call_a", name: "sales_summary", arguments: '{"period":"today"}' }, { id: "call_b", name: "find_card", arguments: '{"name":"Sol Ring"}' }], "tool calls split across chunks, and interleaved, are put back together in order");
    assert(tools.text === null && seen.length === 3, "a reply of tool calls has no text and passes none on");
    const junk = await readChatStream(lines(["data: {not json", "event: ping", chunk({ content: "ok" }), "data: [DONE]", chunk({ content: " ignored" })]), () => {});
    same(junk.text, "ok", "a broken line is skipped, and nothing after [DONE] is read");
    let cut = "";
    try { await readChatStream(lines([chunk({ content: "You sold $4" })]), () => {}); } catch (error) { cut = (error as Error).message; }
    same(cut, "model stream ended early", "a connection cut part way is a failure, never half an answer passed off as whole");
  }

  console.log("\nevents on the wire");
  {
    same(sseEvent("text", { delta: "a\nb" }), 'event: text\ndata: {"delta":"a\\nb"}\n\n', "one event is one block, and a newline in the words cannot break it");
    const parse = createSseParser();
    const wire = sseEvent("status", { text: "Looking up sales…" }) + sseEvent("text", { delta: "Hi" }) + sseEvent("done", { text: "Hi." });
    const got: StreamEvent[] = [];
    for (const ch of wire) got.push(...parse(ch));
    same(got, [{ event: "status", data: { text: "Looking up sales…" } }, { event: "text", data: { delta: "Hi" } }, { event: "done", data: { text: "Hi." } }], "the browser's reader copes with events arriving one character at a time");
    same(createSseParser()("event: text\r\ndata: {\"delta\":\"x\"}\r\n\r\nevent: bad\ndata: nope\n\nevent: done\ndata: 1"), [{ event: "text", data: { delta: "x" } }], "CRLF is fine, a block that is not JSON is skipped, an unfinished block waits");
    assert(STREAM_HEADERS["Cache-Control"].includes("no-transform") && STREAM_HEADERS["X-Accel-Buffering"] === "no", "the response asks proxies not to buffer or compress it");
  }

  console.log("\na streamed turn");
  const { loader, redaction } = fixtureLoader();
  const audits: ShopAgentAudit[] = [];
  const store = createUsageStore(() => NOW);
  const scripted = (): AgentModel => {
    let call = 0;
    return async (request) => {
      call += 1;
      if (call === 1) return { text: null, toolCalls: [{ id: "a", name: "cards_to_move", arguments: "{}" }], usage: { inputTokens: 1000, outputTokens: 0 } };
      request.onText?.("Here is ");
      request.onText?.("what to move: 37 cards, $999.99.");
      return { text: "Here is what to move.", toolCalls: [], usage: { inputTokens: 1000, outputTokens: 0 } };
    };
  };
  const depsWith = (model: AgentModel, more: Partial<ShopAgentDeps> = {}): ShopAgentDeps => ({ model, modelName: "test-model", usage: store, dailyLimit: 50, prices: TEST_PRICES, capMicro: 1_000_000, loader, redaction, now: () => NOW, today: () => "2026-11-16", allow: () => true, audit: (line) => audits.push(line), ...more });
  const input = (message: unknown = "what needs to move") => ({ body: { message }, storeId: STORE, session: { userId: "u1", role: "store" as const }, staff: { staffId: "st1" }, setupNeeded: false });

  {
    clearUsageMemory();
    const plain = await handleShopAgent(input(), depsWith(scripted()));
    const turn = await streamAgentTurn((events) => handleShopAgent(input(), depsWith(scripted()), events));
    assert(turn.kind === "stream", "a turn that runs is streamed");
    if (turn.kind === "stream") {
      const events = await readAll(turn.body, 7);
      await turn.finished;
      same(events.map((e) => e.event), ["status", "status", "done"], "what it is doing, then the finished reply: no text events at all");
      same((events[1]!.data as { text: string }).text, CHECKING_STATUS, "while the model writes, the person is told the figures are being checked, once");
      assert(!JSON.stringify(events.slice(0, -1)).includes("999.99") && !JSON.stringify(events.slice(0, -1)).includes("Here is"), "none of the model's words or figures are sent before the figure check has passed");
      same((events[0]!.data as { text: string }).text, "Checking what needs to move…", "the status says what it is looking up, in plain words");
      same(events[events.length - 1]!.data, plain.body, "the finished reply is exactly what the non-streamed route returns");
      assert(plain.status === 200 && !JSON.stringify(events.slice(0, -1)).includes("st1") && !JSON.stringify(events.slice(0, 1)).includes("cards_to_move"), "status lines carry no tool ids and no staff id");
    }
  }

  {
    const refusedBad = await streamAgentTurn((events) => handleShopAgent(input(""), depsWith(scripted()), events));
    const refusedRate = await streamAgentTurn((events) => handleShopAgent(input(), depsWith(scripted(), { allow: () => false }), events));
    const refusedPrice = await streamAgentTurn((events) => handleShopAgent(input(), depsWith(scripted(), { modelName: "unpriced" }), events));
    same([refusedBad, refusedRate, refusedPrice].map((t) => (t.kind === "json" ? t.result.status : "stream")), [400, 429, 503], "a refusal is ordinary JSON with its status code: nothing is streamed until every check has passed");
  }

  {
    clearUsageMemory();
    const breaking: AgentModel = async () => { throw new Error("secret-detail"); };
    const turn = await streamAgentTurn((events) => handleShopAgent(input(), depsWith(breaking), events));
    if (turn.kind === "stream") {
      const events = await readAll(turn.body);
      same(events[events.length - 1], { event: "error", data: { error: "Couldn't work that out just now. Try again in a moment." } }, "a failure after the stream started is one plain error event");
      assert(!JSON.stringify(events).includes("secret-detail"), "and the error's own text is not sent");
    } else assert(false, "a failing turn should still have started streaming");
  }

  console.log("\nstopping");
  {
    clearUsageMemory();
    const stopper = new AbortController();
    let calls = 0;
    const model: AgentModel = async () => {
      calls += 1;
      if (calls === 1) { stopper.abort(); return { text: null, toolCalls: [{ id: "a", name: "cards_to_move", arguments: "{}" }], usage: { inputTokens: 1000, outputTokens: 0 } }; }
      return { text: "never", toolCalls: [], usage: { inputTokens: 1000, outputTokens: 0 } };
    };
    const { loader: countingLoader, redaction: countingRedaction, reads } = fixtureLoader();
    const before = audits.length;
    const events: ShopAgentEvents = { signal: stopper.signal };
    const result = await handleShopAgent(input(), depsWith(model, { loader: countingLoader, redaction: countingRedaction }), events);
    assert(calls === 1 && !reads.some((read) => read.startsWith("inventory")), "after Stop, no tool is run and the model is not called again");
    assert(audits.length === before + 1 && audits[audits.length - 1]!.outcome === "stopped" && audits[audits.length - 1]!.costMicro === 1000, "the audit line says stopped, with what was spent before the stop");
    same([audits[audits.length - 1]!.modelCalls, audits[audits.length - 1]!.tools], [1, []], "and it counts the model call that was made and paid for");

    assert((await store.monthSpentMicro(STORE, "2026-11")) === 1000 && result.status !== 200, "and that spend is still added to the month");
    clearUsageMemory();
    const late = new AbortController();
    let n = 0;
    const twoStep: AgentModel = async () => {
      n += 1;
      if (n === 1) return { text: null, toolCalls: [{ id: "a", name: "cards_to_move", arguments: "{}" }], usage: { inputTokens: 1000, outputTokens: 0 } };
      late.abort();
      return { text: null, toolCalls: [{ id: "b", name: "sales_summary", arguments: '{"period":"today"}' }], usage: { inputTokens: 1000, outputTokens: 0 } };
    };
    await handleShopAgent(input(), depsWith(twoStep), { signal: late.signal });
    same([audits[audits.length - 1]!.outcome, audits[audits.length - 1]!.modelCalls, audits[audits.length - 1]!.tools, audits[audits.length - 1]!.costMicro], ["stopped", 2, ["cards_to_move"], 2000], "stopped later: two model calls and the one lookup that ran are on the line");

    const gone = new AbortController();
    gone.abort();
    let called = false;
    await handleShopAgent(input(), depsWith(async () => { called = true; return { text: "x", toolCalls: [], usage: null }; }), { signal: gone.signal });
    assert(!called, "a request already abandoned calls no model at all");
  }

  console.log("\nthe browser's history");
  {
    const items: ChatItem[] = [
      { id: 1, kind: "user", text: "sales today?" },
      { id: 2, kind: "assistant", text: "You sold", panels: [], confirms: [], pending: true, status: "Thinking…" },
    ];
    assert(!JSON.stringify(historyFor(items)).includes("You sold"), "a half-arrived reply is never sent back as history");
  }

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed ? 1 : 0);
}
main();
