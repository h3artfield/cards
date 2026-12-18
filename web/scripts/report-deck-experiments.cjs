/* eslint-disable @typescript-eslint/no-require-imports */
// Local only. Inputs never leave the workspace. --publish-evidence writes only sanitized summaries to the server lookup.
const fs = require("node:fs"),
  path = require("node:path"),
  { createHash } = require("node:crypto"),
  assert = require("node:assert/strict");
const web = path.resolve(__dirname, ".."),
  folder = path.join(web, ".cache/experiments-2026");
const read = (f) => JSON.parse(fs.readFileSync(path.join(folder, f + ".json"), "utf8"));
const games = read("revised/reviewed-details"),
  tally = read("revised/reviewed-tally"),
  observed = read("revised/findings");
const openers = read("../paired-experiments/reviewed-results"),
  plans = read("../paired-experiments/reviewed-plans"),
  lists = read("../local-playtests/lists"),
  history = read("players-history");
const hash = (cards) =>
  createHash("sha256")
    .update(
      JSON.stringify(
        cards
          .map((c) => [c.isCommander ? 1 : 0, c.oracleId, c.quantity])
          .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b), "en")),
      ),
    )
    .digest("hex");
const stress = read("stress");
const records = [],
  rows = [];
const fields = {
  turn4: "Commander by turn four",
  spell: "Cheap spell by turn two",
  earlyBody: "Cheap creature by turn two",
  earlyDeathtouch: "Cheap deathtouch body",
  ramp3: "Ramp by turn three",
  land3: "Third land",
  onCurve: "Commander on curve",
  turn6: "Commander by turn six",
};
const esc = (str) =>
  String(str).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const fmt = (n) => n.toFixed(2) + "%";
const strong = (m) => Math.abs(m.delta) > m.halfWidth;
const direction = (m) => (strong(m) ? (m.delta > 0 ? "up" : "down") : "flat");
for (const d of openers) {
  const list = lists.find((l) => l.id === d.id),
    deck = plans.find((l) => l.id === d.id);
  const before = hash(list.cards),
    league = history.find((l) => l.id === d.id);
  for (const o of d.output) {
    const p = deck.plans.find((v) => v.out.name === o.out && v.add.name === o.add);
    assert.ok(p);
    const matches = (c) => c.key === p.out.key;
    assert.equal(list.cards.filter(matches).length, 1);
    const after = hash(list.cards.map((c) => (matches(c) ? p.add : c)));
    const drill = stress.find((t) => t.id === d.id && t.out === o.out && t.add === o.add);
    assert.ok(drill);
    const g = games.find((v) => v.deckId === d.id && v.out === o.out && v.add === o.add);
    const checks = Object.entries(fields)
      .filter(([key]) => o.metrics[key])
      .map(([key, label]) => ({ name: label, ...o.metrics[key] }));
    const losses = checks.filter((m) => direction(m) === "down");
    const gains = checks.filter((m) => direction(m) === "up");
    let verdict = losses.length ? "Tradeoff" : gains.length ? "Promising opening" : "No clear opening gain";
    const paired = g?.comparison.filter((x) => x.valid) ?? [];
    if (g && paired.length && paired[0].opponents) g.opponents = paired[0].opponents;
    const eligible = paired.length && !g.caveats.length;
    const onStack = (pair, k) => pair[k].events.some((e) => e.event.startsWith("Add To Stack:"));
    const used = paired.filter((x) => onStack(x, "variant")).length,
      prev = paired.filter((x) => onStack(x, "base")).length;
    const summary = observed.find(
      (e) =>
        e.edition === "reviewed" &&
        e.id === d.id &&
        e.out === o.out &&
        e.add === o.add &&
        paired.some((p) => p.seed === e.seed),
    );
    const game = eligible
      ? used
        ? "Addition on stack"
        : "No named stack action"
      : g?.caveats?.length
        ? "Diagnostic only"
        : g
          ? "No valid pair"
          : "Awaiting pair";
    const flags = [
      ...new Set(g?.comparison.flatMap((x) => [...x.base.exclusions, ...x.variant.exclusions]) ?? []),
    ].join(" · ");
    const keyMove = losses[0] ?? gains[0];
    const opening = keyMove
      ? keyMove.name + " " + fmt(keyMove.before) + " → " + fmt(keyMove.after) + "."
      : "No clear change in measured opening checks.";
    const evidence = paired.length
      ? "Named stack action in " +
        used +
        "/" +
        paired.length +
        " for the addition, " +
        prev +
        "/" +
        paired.length +
        " for the cut. " +
        (summary?.note || "This does not tell us what caused a win.")
      : "No valid pair.";
    if (g) {
      assert.equal(before, g.before);
      assert.equal(after, g.after);
      assert.equal(paired.length, g.variant.valid);
    }
    if (eligible)
      records.push({
        before,
        after,
        out: o.out,
        add: o.add,
        opponents: g.opponents,
        base: g.base,
        variant: g.variant,
        note: [
          evidence,
          paired.some((x) => x.rematch) ? "Matched against a fresh opponent group." : "",
          g.supplement ? "Uses supplemental engine scripts." : "",
          paired.some((x) => x.recovered) ? "Includes a recovered baseline." : "",
          d.rounds + " paired opening tests · " + opening,
        ]
          .filter(Boolean)
          .join(" "),
      });
    rows.push({
      drill,
      id: d.id,
      leaders: d.leaders.join(" + "),
      rounds: d.rounds,
      cut: o.out,
      add: o.add,
      checks,
      opening,
      verdict,
      game,
      used,
      g,
      league,
      evidence,
      flags,
      eligible,
      summary,
    });
  }
}
assert.equal(rows.length, 141);
assert.equal(rows.filter((x) => x.eligible).length, tally.eligibleMatches);
if (process.argv.includes("--publish-evidence")) {
  assert.equal(tally.remaining, 0, "Wait for scheduled games before exporting");
  const previous = read("revised/details");
  for (const f of observed.filter((e) => e.edition === "previous")) {
    const g = previous.find((x) => x.deckId === f.id && x.add === f.add && x.out === f.out);
    if (!g || g.caveats.length || !g.comparison.some((c) => c.valid && c.seed === f.seed)) continue;
    records.push({
      before: g.before,
      after: g.after,
      out: g.out,
      add: g.add,
      opponents: g.opponents,
      base: g.base,
      variant: g.variant,
      note: "Earlier suggestion, now withdrawn. " + f.note,
    });
  }
  const pilot = read("evidence")
    .filter(
      (p) =>
        p.variant.valid &&
        !/diagnostic/i.test(p.note) &&
        !records.some((x) => x.before === p.before && x.after === p.after),
    )
    .map((p) => ({ ...p, note: "Earlier pilot. " + p.note }));
  fs.writeFileSync(
    path.join(web, "src/lib/professor-deck-editor/forge-evidence.json"),
    JSON.stringify([...records, ...pilot], null, 2) + "\n",
  );
}
const count = (filter) => rows.filter(filter).length;
const trials = rows.reduce((n, r) => n + r.rounds, 0);
const exposed = count((r) => r.eligible && r.used);
const figure = (n, label) => "<div><strong>" + n + "</strong>" + label + "</div>";
const html = String.raw`<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><title>Professor · trials</title>
<style>
*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse 70% 480px at 15% 0%,#143e42,transparent),#08141c;color:#e7eeec;font:15px/1.5 system-ui}main{width:min(1180px,94%);margin:42px auto}h1,h2,strong{font:400 clamp(33px,5vw,63px)/1.12 Georgia,serif;color:#ffe0ae;margin:10px 0}h2{font-size:28px}small,label{color:#9be4d4;letter-spacing:1px;text-transform:uppercase;font-size:11px;font-weight:700}p{max-width:84ch;color:#bdd0d7}strong{display:block;font-size:32px}section{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:25px 0}section div,article,details{border:1px solid #2b4855;border-radius:12px;padding:15px;background:linear-gradient(135deg,#142c38,#0e212b);margin-bottom:7px}section div{font-size:14px;color:#c8d7d9}details[open]{border-color:#558d93}summary{cursor:pointer}summary:hover{color:#ffdda4}aside{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px}nav{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#08141cf5;padding:14px 0;position:sticky;top:0;z-index:2}input,select,button{background:#132b36;color:white;border:1px solid #46606d;border-radius:8px;padding:10px;font:inherit;max-width:100%}input{flex:1;min-width:150px}button{cursor:pointer}button:hover{border-color:#ffdda4}.row summary{display:grid;grid-template-columns:1.1fr 1.45fr 1fr 1fr 20px;align-items:center;gap:12px}.row summary:after{content:"＋";color:#90caca}.row[open] summary:after{content:"−"}.row small{display:block;font-size:10px}.row b{font-weight:600}.row i{color:#f9c58e;display:block;font-style:normal}.up,.row em{color:#90e4ce;font-style:normal}.down{color:#ffad9b}.flat{color:#b1c4d0}table{width:100%;border-collapse:collapse;text-align:right;font-variant-numeric:tabular-nums;font-size:14px}td,th{padding:6px;border-bottom:1px solid #364951}td:first-child,th:first-child{text-align:left}article p{margin:5px auto}article small{color:#edc591}.table{overflow:auto}a{color:#8bdcc6}.row p{max-width:100ch}.row summary span:nth-child(3),.row summary span:nth-child(4){font-size:13px} @media(max-width:800px){aside{display:block}section,.row summary{grid-template-columns:1fr 1fr}.row summary:after{display:none}nav{position:static}nav>*{width:100%}td{min-width:65px}.row{padding:11px}body{font-size:14px}}
</style><main>
<small>Professor / Saved decks &nbsp; ✦ &nbsp; 17 December 2026</small>
<h1>What changed at the table?</h1>
<p>Each trial starts from the same saved list and changes one slot. Select a swap for the before and after numbers, opposing commanders and any engine issues.</p>
<section>${figure(openers.length, "saved lists")}${figure(trials.toLocaleString("en-US"), "paired opening comparisons")}${figure(tally.eligibleMatches + " / " + rows.length, "swaps with eligible multiplayer pairs")}${figure(exposed, "swaps where the addition reached the stack in an eligible pair")}</section>
<h2>Decisions the games changed</h2>
<aside>${[...observed.filter(x=>x.edition==="previous"),...observed.filter(x=>x.edition==="reviewed"&&x.add==="Nightshade Dryad"),...observed.filter(x=>x.edition==="reviewed"&&x.add!=="Nightshade Dryad")]
  .slice(0, 3)
  .map(
    (x) =>
      "<article><small>" + esc(x.out) + " → " + esc(x.add) + "</small><p>" + esc(x.note) + "</p></article>",
  )
  .join("")}</aside>
<details><summary>How to read the evidence</summary>
<p>The interactive Professor marked ${count(r=>r.drill.verdict.startsWith("Worth"))} changes as worth trying, ${count(r=>r.drill.verdict.startsWith("Tradeoff"))} as tradeoffs and ${count(r=>/^(No|Keep)/.test(r.drill.verdict))} as unclear or better left unchanged. These are opening checks, not win-rate forecasts.</p>
<p>We ran 4,096 paired openings per proposal with the same seed, multiplayer turn-one draw, one free redraw, mulligans to five, color matching, land drops and supported acceleration. Tests check payment independently. A playable cost can still lack targets. A limited subset of mana abilities is modeled. “Commander” uses the first commander for partners and omits absent costs. Variable costs use X of one. Opportunities are measured before playing out responses.</p>
<p>Highlights require a change larger than the approximate paired 95% sampling margin. We did not adjust for multiple tests. A small change can clear this test with little practical value. The app also requires a half-point change for advice from its separate 2,048-draw check. This uses an opening seven without mulligans, direct land mana and support for some additional costs. The two tests can disagree. No measured gain means this screen did not find one.</p>
<p>Forge ran ${tally.attempts} attempts, ${tally.usable} passed engine checks, ${tally.excluded} were excluded and ${tally.remaining} were outstanding at export. Each trial reuses a stock game against the same opponents and seat order. Results may diverge before the new card is drawn. A spell on the stack can be countered, and a static ability may never appear there. Engine errors, timeouts and compromised rosters are excluded from primary results. These samples cannot establish win rates.</p>
</details>
<details><summary>Players league · a second source of evidence</summary>
<p>317 verified four-player outcomes. Of 47 saved lists, 16 matched played decks across 50 seat appearances. Eighteen had sudden-death life loss and 43 came from games represented in training. These sets overlap. Historical appearances below are for context only.</p>
<p>For practice, we extracted 92 combat positions with a single attacker and a block or pass choice. Games with observed sudden death were removed for combat and card-choice counts. For initial hands we kept all eligible matches to avoid conditioning on future game duration.</p><p>In 200 initial seven-card decisions from 103 games the opening rule agreed with 179 teacher choices. A logistic model evaluated in five folds separated by game agreed with 174. We kept the rule and added examples of similar hands.</p>
</details>
<nav><input type=search placeholder="Find a commander, cut or addition" aria-label="Search" id=q><select id=f aria-label="Filter trials"><option value="">Every trial</option><option value="valid">Eligible game pairs</option><option value="stack">Addition on stack</option><option value="story">Annotated replay</option><option value="loss">Opening tradeoffs</option><option value="gain">Promising openings</option><option value="warning">Flagged by the Professor</option><option value="league">Also in Players</option><option value="excluded">No eligible game pair</option></select><button id=clear>Clear</button><span id=count role=status></span></nav>
${rows
  .map((r) => {
    const { g, league: l } = r;
    const flags = [
      r.drill.warning ? "warning" : "",
      r.summary&&r.eligible?"story":"",
      r.eligible ? "valid" : "excluded",
      r.used && r.eligible ? "stack" : "",
      r.verdict === "Tradeoff" ? "loss" : r.verdict === "Promising opening" ? "gain" : "",
      l ? "league" : "",
    ];
    return (
      '<details class=row data-flags="' +
      flags.join(" ") +
      '"><summary><span><small>List ' +
      esc(r.id) +
      "</small><b>" +
      esc(r.leaders) +
      "</b></span><span><i>− " +
      esc(r.cut) +
      "</i><em>+ " +
      esc(r.add) +
      "</em></span><span>" +
      esc(r.verdict) +
      "</span><span>" +
      r.game +
      "</span></summary>" +
      "<p>" +
      esc(r.opening) +
      "</p><div class=table><table><thead><tr><th>Mana check</th><th>Stock</th><th>Trial</th><th>Gained</th><th>Lost</th><th>Change ± margin (pp)</th></tr></thead><tbody>" +
      r.checks
        .map(
          (m) =>
            "<tr><td>" +
            m.name +
            "</td><td>" +
            fmt(m.before) +
            "</td><td>" +
            fmt(m.after) +
            "</td><td>" +
            m.gained +
            "</td><td>" +
            m.lost +
            "</td><td class=" +
            direction(m) +
            ">" +
            (m.delta > 0 ? "+" : "") +
            m.delta.toFixed(2) +
            " ± " +
            m.halfWidth.toFixed(2) +
            "</td></tr>",
        )
        .join("") +
      "</tbody></table></div>" +
      "<h2>Stress test · turn four</h2><p>We put the changed slot in all " +
      r.drill.sampleSize +
      " opening hands with the same six other cards and draws. Direct land mana only. No ramp, tap timing, opponents or alternate costs.</p>" +
      (r.drill.focused.length
        ? "<div class=table><table><thead><tr><th>Changed check</th><th>Stock</th><th>Trial</th><th>Gained</th><th>Lost</th></tr></thead><tbody>" +
          r.drill.focused
            .map(
              (m) =>
                "<tr><td>" +
                esc(m.label) +
                "</td><td>" +
                fmt((100 * m.before) / r.drill.sampleSize) +
                "</td><td>" +
                fmt((100 * m.after) / r.drill.sampleSize) +
                "</td><td>" +
                m.plus +
                "</td><td>" +
                m.minus +
                "</td></tr>",
            )
            .join("") +
          "</tbody></table></div>"
        : "<p>No observed shift on these checks.</p>") +
      "<p><small>Professor · normal draw mode</small> · " +
      esc([r.drill.warning, r.drill.verdict, ...r.drill.costs].filter(Boolean).join(" ")) +
      "</p>" +
      (g
        ? "<h2>Multiplayer evidence</h2><p>Against " +
          esc(g.opponents.join(" · ")) +
          "</p>" +
          (r.eligible
            ? "<p>Stock won " +
              g.base.wins +
              " of " +
              g.base.valid +
              ". Trial won " +
              g.variant.wins +
              " of " +
              g.variant.valid +
              ". " +
              esc(r.evidence) +
              "</p>"
            : "") +
          "<p>" +
          esc(
            [
              ...g.caveats,
              r.flags?"Exclusions across attempts · "+r.flags:"",
              g.supplement ? "Supplemental engine scripts" : "",
              g.comparison.some((x) => x.recovered) ? "Includes a recovered baseline" : "",
            ]
              .filter(Boolean)
              .join(" · "),
          ) +
          "</p>" +
          g.comparison
            .map(
              (x) =>
                "<p>Seed " +
                esc(x.seed) +
                (x.rematch ? " · Rematch" : "") +
                (x.opponents ? " · " + esc(x.opponents.join(" / ")) : "") +
                " · " +
                (x.valid
                  ? (g.caveats.length?"Diagnostic only · ":"Winners in order · ") + esc(x.base.winner) + " → " + esc(x.variant.winner)
                  : "Excluded pair") +
                "</p>",
            )
            .join("")
        : "<p>Awaiting a paired game.</p>") +
      (l
        ? "<p><small>Players history</small> · " +
          l.games +
          " verified seat appearances · " +
          l.suddenDeath +
          " sudden death · " +
          l.trained +
          " also in training. Opponents included " +
          esc(l.opponents.slice(0, 4).join(", ")) +
          ".</p>"
        : "") +
      "</details>"
    );
  })
  .join("")}
<script>
const q=document.querySelector("#q"),f=document.querySelector("#f"),rows=[...document.querySelectorAll(".row")];
function render(){let n=0;for(const r of rows){r.hidden=!(r.dataset.flags.includes(f.value)&&r.querySelector("summary").textContent.toLowerCase().includes(q.value.trim().toLowerCase()));if(!r.hidden)n++}document.querySelector("#count").textContent=n+" of "+rows.length}
q.oninput=render;f.onchange=render;document.querySelector("#clear").onclick=()=>{q.value=f.value="";render()};render()
</script></main></html>`;
fs.writeFileSync(path.join(folder, "report.html"), html);
console.log(tally, "game summaries", records.length, "added on stack", exposed);
