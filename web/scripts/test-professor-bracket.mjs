// node scripts/test-professor-bracket.mjs. Real route, snapshot and rubric with isolated card lookup.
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
  const id = require.resolve(fileURLToPath(new URL("lib/" + name, src)));
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
mock("api-utils", {
  jsonOk: (x) => x,
  jsonError: (_, status) => ({ status }),
  handleRouteError: (e) => {
    throw e;
  },
});
const names = ["Alpha", "Beta", "Forest", "Ancient Tomb", "Tergrid, God of Fright // Tergrid's Lantern"];
const catalog = new Map(names.map((name) => [name.toLowerCase(), { oracleId: name, name, oracleText: "" }]));
mock("card-oracle-text/rc8-oracle-text-index", {
  normalizeCardNameKey: (name) => name.toLowerCase(),
  loadRc8OracleTextByName: async () => catalog,
});
let offline = false;
mock("commander-bracket-rubric/v1/combos-server", {
  comboSummaryForDeck: async () => {
    if (offline) throw Error("Missing Spellbook fixture");
    return { comboSets: [], twoCardCombos: 0, totalCombos: 0 };
  },
});
const { POST } = require("@/app/api/store/[slug]/professor/bracket/route");
const ask = (body = {}) =>
  POST(
    {
      json: async () => ({
        commander: "Alpha",
        partner: "Beta",
        declared: 1,
        cards: [{ name: "Forest", copies: 98 }],
        ...body,
      }),
    },
    { params: Promise.resolve({ slug: "fixture" }) },
  );
assert.equal((await ask()).bracket.assignedBracket, 1);
assert.equal((await ask({ partner: "Tergrid, God of Fright" })).bracket.assignedBracket, 3);
assert.equal(
  (await ask({ cards: [{ name: "Ancient Tomb" }, { name: "Forest", copies: 97 }] })).bracket.assignedBracket,
  4,
);
assert.equal((await ask({ partner: "" })).provisional, true);
assert.equal((await ask({ cards: [{ name: "Forest", copies: 0 }] })).status, 400);
const missing = await ask({ partner: "Unknown" });
assert.deepEqual(missing.unresolved, ["Unknown"]);
assert.equal(missing.provisional, true);
assert.equal(missing.bracket.assignedBracket, 2);
offline = true;
const fallback = await ask();
assert.equal(fallback.provisional, true);
assert.match(fallback.bracket.notes.join(" "), /Spellbook/);
console.log(
  "PASS bracket route partner, declared intent, partial list, copy count and missing combo coverage",
);
