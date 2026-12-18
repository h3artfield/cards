// Opt-in external checks. Run either mail or ai. No real shop data or inherited credentials.
const fs = require("node:fs"),
  path = require("node:path"),
  { spawnSync } = require("node:child_process"),
  assert = require("node:assert/strict");
const mode = process.argv[2];
assert.ok(["mail", "ai"].includes(mode));
if (process.argv[3] !== "isolated") {
  const env = { NODE_ENV: "test" };
  for (const name of ["PATH", "SystemRoot", "TEMP", "TMP", "WINDIR"])
    if (process.env[name]) env[name] = process.env[name];
  for (const name of mode === "mail"
    ? ["RESEND_API_KEY", "EMAIL_FROM", "LAB_RECEIVER", "LAB_RUN_ID"]
    : ["OPENAI_API_KEY"])
    if (process.env[name]) env[name] = process.env[name];
  const run = spawnSync(process.execPath, [__filename, mode, "isolated"], {
    env,
    stdio: "inherit",
    timeout: 110000,
  });
  process.exit(run.status ?? 1);
}
const ts = require("typescript"),
  m = require("node:module"),
  resolve = m._resolveFilename;
m._resolveFilename = function (n, ...a) {
  return resolve.call(this, n.startsWith("@/") ? path.join(__dirname, "../src", n.slice(2)) : n, ...a);
};
require.extensions[".md"] = (mod, f) => {
  mod.exports = fs.readFileSync(f, "utf8");
};
require.extensions[".ts"] = (mod, f) =>
  mod._compile(
    ts.transpileModule(
      fs
        .readFileSync(f, "utf8")
        .replaceAll("import.meta.url", JSON.stringify(require("node:url").pathToFileURL(f).href)),
      {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.CommonJS,
          esModuleInterop: true,
        },
      },
    ).outputText,
    f,
  );
const remote = global.fetch,
  events = [];
let count = 0;
global.fetch = async (url, opts) => {
  const body = JSON.parse(opts.body);
  assert.equal(opts.method, "POST");
  if (mode === "mail") {
    assert.equal(url, "https://api.resend.com/emails");
    assert.equal(body.to, process.env.LAB_RECEIVER);
    assert.match(body.subject, /^\[TEST ONLY\]/);
    assert.ok(++count <= 2);
    opts.headers["Idempotency-Key"] = "lab-" + process.env.LAB_RUN_ID + "-" + count;
  } else {
    assert.equal(url, "https://api.openai.com/v1/chat/completions");
    assert.ok(["gpt-5.4-mini", "gpt-4o-mini"].includes(body.model));
    assert.ok(
      Buffer.byteLength(opts.body) < 32000 &&
        (body.max_completion_tokens ?? body.max_tokens) <= 600 &&
        ++count <= 4,
    );
  }
  const response = await remote(url, {
    ...opts,
    redirect: "error",
    signal: AbortSignal.timeout(25000),
  }).catch((err) => {
    console.log("network", err.cause?.code ?? err.name);
    throw err;
  });
  const data = await response.clone().json();
  console.log(
    mode,
    response.status,
    data.error?.code ?? data.name ?? "",
    data.usage?.prompt_tokens ?? "",
    data.usage?.completion_tokens ?? "",
  );
  if (data.error?.message?.includes("json")) console.log("JSON prompt requirement");
  if (response.ok) events.push(mode === "mail" ? data.id : data.usage);
  if (!response.ok) throw Error("Provider did not accept request");
  return response;
};
async function run() {
  if (mode === "mail") {
    const to = process.env.LAB_RECEIVER;
    assert.ok(process.env.RESEND_API_KEY && process.env.LAB_RUN_ID);
    const { confirmPickup, sendShopMail, singleMailbox } = require("@/lib/pickup/confirmation-email");
    assert.ok(singleMailbox(to));
    process.env.PICKUP_NOTIFY_EMAILS_JSON = JSON.stringify({ "lab-demo": to });
    const result = await confirmPickup(
      { id: "lab-demo", storeName: "River Cards (fictional shop)" },
      {
        storeId: "lab-demo",
        id: "demo",
        draftOrderName: "TEST-001",
        customerName: "Sample Player",
        customerEmail: to,
        lines: [{ displayName: "Practice card", quantity: 1, unitPrice: 0 }],
        subtotal: 0,
      },
      false,
      (p) =>
        sendShopMail({
          ...p,
          subject: "[TEST ONLY] " + p.subject,
          html:
            "<p><b>Card Scanner 9000 delivery test. No order, payment or action is required.</b></p>" +
            p.html,
        }),
    );
    assert.ok(result.confirmationEmailSentAt && events.length === 2);
    console.log("Both copies accepted");
    await new Promise((r) => setTimeout(r, 5500));
    for (const id of events) {
      const res = await remote("https://api.resend.com/emails/" + encodeURIComponent(id), {
        headers: { Authorization: "Bearer " + process.env.RESEND_API_KEY },
        redirect: "error",
      });
      console.log("Delivery status", res.ok ? (await res.json()).last_event : res.status);
    }
  } else {
    assert.ok(process.env.OPENAI_API_KEY);
    const { answerStaffQuestion } = require("@/lib/staff-assistant/answer"),
      { setupChecklist } = require("@/lib/staff-assistant/setup-guide");
    const steps = setupChecklist({
      owner: true,
      identity: true,
      inbox: false,
      delivery: true,
      integration: false,
      publishedCalendar: false,
    });
    for (const [i, query] of [
      [1, "I chose river-cards. What will my customer address look like and how should I check it?"],
      [2, "How do I get notified of a pickup without sharing any credentials?"],
    ]) {
      const result = await answerStaffQuestion(query, { step: steps[i], previous: "" });
      console.log("Guidance", result.covered, result.answer.slice(0, 550));
      assert.ok(result.covered);
      assert.match(result.answer, i === 1 ? /\/s\/river-cards/ : /verif/i);
    }
    const { runLiveResearchProfessorLineV43 } = require("@/lib/deck-synthesis/professor-brew-live-v4-3-v1");
    const line = await runLiveResearchProfessorLineV43({
      commanderName: "Tatyova, Benthic Druid",
      treeRevealStep: 2,
      theory: {
        packages: [{ name: "Land drops", purpose: "Play extra lands and convert them into cards." }],
        thesis: { summary: "Draw cards with landfall." },
      },
    });
    console.log("Professor", line.slice(0, 240));
    assert.match(line, /land|Tatyova/i);
    assert.ok(events.length === 3);
  }
}
run().catch((e) => {
  console.error(
    "Stopped",
    e.cause?.code ?? e.name,
    e.stack
      ?.split("\n")
      .filter((s) => s.includes(" at "))
      .slice(0, 3),
    count,
  );
  process.exitCode = 1;
});
