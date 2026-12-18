// node scripts/test-professor-oracle.mjs — real route and rules, isolated persistence.
import assert from "node:assert/strict";
import { createRequire, registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
const require = createRequire(import.meta.url);
const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(name, context, next) {
    return next(name.startsWith("@/") ? fileURLToPath(new URL(name.slice(2), src)) : name, context);
  },
});
require.extensions[".ts"] = (mod, file) =>
  mod._compile(
    ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    file,
  );
globalThis.fetch = async () => {
  throw Error("Unexpected network request");
};
function mock(name, exports) {
  const id = require.resolve(fileURLToPath(new URL(name, src)));
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
const source = {
  oracleId: "id1",
  canonicalName: "Miirym, Sentinel Wyrm",
  typeLine: "Legendary Creature — Dragon Spirit",
  oracleText:
    "Flying, ward {2}\nWhenever another nontoken Dragon you control enters, create a token that’s a copy of it, except the token isn’t legendary.",
};
const pair = {
  oracleId: "id2",
  canonicalName: "Front // Back",
  typeLine: "Creature // Land",
  cardFaces: [{ oracleText: "Haste" }, { oracleText: "{T}: Add {G}." }],
};
let signed = true;
let allowed = true;
let catalogCalls = 0,
  paid = 0;
let malformed = false;
let sent;
mock("app/api/store/[slug]/professor/deck-editor/authorize", {
  authorizeDeckEditorV1: (_, slug) =>
    signed && slug === "sample"
      ? { customerId: "one", storeId: "store" }
      : { error: new Response("Denied", { status: signed ? 403 : 401 }) },
});
mock("lib/auth/rate-limit", { checkRateLimit: (key) => (key === "coach-model:store" ? allowed : true) });
mock("lib/firebase/admin", {
  getAdminFirestore: () => ({
    collection() {
      catalogCalls++;
      return {
        doc: (id) => ({ get: () => ({ data: () => [source, pair].find((c) => c.oracleId === id) }) }),
        where: (_field, _op, name) => ({
          limit: () => ({
            get: () => ({ docs: name === "miirymsentinelwyrm" ? [{ data: () => source }] : [] }),
          }),
        }),
      };
    },
  }),
});
mock("lib/card-flow-v2/openai-json", {
  callOpenAiJsonWithUsage: (_, input) => {
    paid++;
    sent = JSON.parse(input[0].text);
    return { parsed: { reply: malformed ? "<script>bad</script>" : "Verified example." } };
  },
});
process.env.PROFESSOR_SOL_DIRECTED_LIVE = "0";
process.env.PROFESSOR_COACH_MODEL = "mock";
process.env.OPENAI_API_KEY = "fixture-no-credentials";
process.env.PROFESSOR_COACH_CALLS_PER_HOUR = "0";
const { POST } = require("@/app/api/store/[slug]/professor/oracle/route");
const ask = async (body, slug = "sample") =>
  POST(new Request("http://fixture.invalid/", { method: "POST", body: JSON.stringify(body) }), {
    params: Promise.resolve({ slug }),
  });
const request = {
  name: source.canonicalName,
  oracleId: "id1",
  oracleText: "untrusted fake text",
  deckId: "private",
};
signed = false;
assert.equal((await ask(request)).status, 401);
signed = true;
assert.equal((await ask(request, "different")).status, 403);
assert.equal((await ask({ ...request, oracleId: "bad/id" })).status, 400);
assert.equal(catalogCalls, 0);
const result = await (await ask(request)).json();
assert.equal(result.oracleText, source.oracleText);
assert.equal(result.mode, "local");
assert.match(result.reply, /nontoken/);
assert.match(result.reply, /ward/i);
assert.equal(paid, 0);
assert.equal((await (await ask({ name: source.canonicalName })).json()).reply, result.reply);
assert.equal((await ask({ name: "Fake" })).status, 404);
const faces = await (await ask({ name: "Front", oracleId: "id2" })).json();
assert.equal(faces.oracleText, "Haste\n//\n{T}: Add {G}.");
assert.match(faces.reply, /tap/);
process.env.PROFESSOR_COACH_CALLS_PER_HOUR = "1";
allowed = false;
assert.equal((await (await ask(request)).json()).mode, "local");
assert.equal(paid, 0);
allowed = true;
assert.equal((await (await ask(request)).json()).mode, "model");
assert.equal(paid, 1);
assert.deepEqual(sent, {
  name: source.canonicalName,
  typeLine: source.typeLine,
  oracleText: source.oracleText,
});
malformed = true;
assert.equal((await (await ask(request)).json()).mode, "local");
const { readOracle } = require("@/lib/professor-deck-editor/oracle-reader");
assert.match(readOracle({ name: "Forest", typeLine: "Basic Land — Forest", oracleText: "" }), /\{G\}/);
assert.match(
  readOracle({ name: "Example", typeLine: "Instant", oracleText: "Destroy target creature." }),
  /illegal/,
);
console.log(
  "Oracle route passed — customer & store scope, no deck required, canonical text, multiple faces, model budget and safe fallback. No network.",
);
