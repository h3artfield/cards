// Generate private audit data. Only aggregate counts go to stdout.
const fs = process.getBuiltinModule("node:fs"),
  path = process.getBuiltinModule("node:path"),
  { createHash } = process.getBuiltinModule("node:crypto");
const root = path.resolve(__dirname, "../.cache/local-playtests/forge");
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const hash = (b) => createHash("sha256").update(b).digest("hex");
const save = (name, v) => fs.writeFileSync(path.join(root, name), JSON.stringify(v, null, 2) + "\n");
const pods = read(path.join(root, "full-layout.json"));
const original = read(path.join(root, "../lists.json")),
  rewritten = read(path.join(root, "../after.json"));
const identity = (n) => n.toLowerCase().normalize("NFC").replace(/[‘’]/g, "'").split(" // ")[0].trim();
const changes = new Map(
  original.map((d) => {
    const newList = rewritten.find((x) => x.id === d.id);
    if (!newList) throw Error("Missing after deck " + d.id);
    const diff = (a, b) =>
      a.cards.filter((c) => !b.cards.some((k) => k.oracleId === c.oracleId)).map((c) => c.name);
    return [d.id, { before: diff(d, newList), after: diff(newList, d) }];
  }),
);
const diagnostics = {
  "02": "check release-date legality against the requested snapshot",
  20: "original contains off-identity card",
  44: "original mana and identity mismatch",
};
const cause = (s) =>
  /poison/i.test(s)
    ? "poison"
    : /damage from generals|commander damage/i.test(s)
      ? "commander damage"
      : /life total/i.test(s)
        ? "life total"
        : /draw|library|decked/i.test(s)
          ? "library depleted"
          : "other";
function summarize(pod, dir) {
  const phase = dir.split("-")[0],
    round = Number(dir.split("-")[2] ?? 0),
    location = path.join(root, pod.id, dir);
  const log = path.join(location, "game.log"),
    settings = path.join(location, "settings.json"),
    status = path.join(location, "status.json");
  if (!fs.existsSync(log) || !fs.existsSync(settings)) return { pod: pod.id, phase, round, state: "missing" };
  const { clock, seed, hashes } = read(settings);
  const raw = fs.readFileSync(log, "utf8");
  const metadata = fs.existsSync(status) ? read(status) : { status: "running" };
  if (metadata.status === "running") return { pod: pod.id, phase, round, state: "running" };
  const lines = raw.split(/\r?\n/),
    flags = [],
    warnings = [];
  const header = lines.find((l) => l.includes(" vs ") && l.includes("game of Commander")) ?? "";
  const seats = [...header.matchAll(/Ai\(\d+\)-D(\d+)/g)].map((m) => m[1]);
  if (seats.join() !== pod.seats.join() || !header.includes("seed " + seed))
    flags.push("wrong players or seed");
  for (const [i, id] of pod.seats.entries()) {
    const file = fs.readFileSync(path.join(location, "Forge/decks/commander/D" + id + ".dck"));
    if (
      hash(file) !== hashes[i] ||
      [...file.toString().matchAll(/^(\d+) /gm)].reduce((n, m) => n + Number(m[1]), 0) !== 100
    )
      flags.push("deck mismatch");
  }
  const result = raw.match(/Game Result: Game 1 ended in (\d+) ms\. Ai\(\d+\)-D(\d+) has won/);
  const declarations = [...raw.matchAll(/^Game Outcome: Ai\(\d+\)-D(\d+) has (won|lost) (.+)$/gm)];
  const victorious = declarations.filter((m) => m[2] === "won");
  const printedWinner = result?.[2] ?? null;
  const elapsedMs = result ? Number(result[1]) : null;
  if (
    !result ||
    victorious.length !== 1 ||
    victorious[0]?.[1] !== printedWinner ||
    declarations.length !== seats.length
  )
    flags.push("incomplete or inconsistent verdict");
  if (/Stopping slow match as draw/i.test(raw) || Number(elapsedMs) >= clock * 1000) flags.push("clock");
  if (/AI failed to play|AI Attack declaration invalid|AI eval thread at timeout|TimeoutException/i.test(raw))
    flags.push("AI failure");
  if (
    /(?:^|\s)(?:[\w.]+(?:Error|Exception))(?::|$)|unsupported card was requested|could not find this card/im.test(
      raw,
    )
  )
    flags.push("engine exception");
  if (/error|unsupported|incomplete/.test(metadata.status) || metadata.code !== 0)
    flags.push("process failure");
  for (const l of lines.filter((l) => l.startsWith("Resolve Stack: Season of the Burrow "))) {
    if (
      (l.match(/Create a 1\/1 white Rabbit/g) ?? []).length +
        2 * (l.match(/Exile target nonland permanent/g) ?? []).length +
        3 * (l.match(/Return target permanent card/g) ?? []).length >
      5
    )
      flags.push("illegal mode cost");
  }
  for (const pattern of [
    /failed to target/i,
    /not defined in Card/i,
    /Correcting zone/i,
    /default .*implementation of confirmAction/i,
  ]) {
    const hits = lines.filter((l) => pattern.test(l));
    if (hits.length) warnings.push({ message: hits[0].slice(0, 220), count: hits.length });
  }
  const turns = [...raw.matchAll(/^Turn: Turn (\d+) \(Ai\(\d+\)-D(\d+)\)/gm)];
  const changedCards = seats.map((id) => {
    const mentioned = [];
    const seen = new Set(changes.get(id)[phase].map(identity));
    let turn = 0;
    for (const [idx, l] of lines.entries()) {
      const t = l.match(/^Turn: Turn (\d+)/);
      if (t) turn = Number(t[1]);
      const m = l.match(/^Add To Stack: Ai\(\d+\)-D(\d+) (cast|triggered|activated) (.+)/);
      if (m?.[1] !== id) continue;
      const name = m[3].split(" targeting ")[0];
      if (seen.has(identity(name))) mentioned.push({ turn, line: idx + 1, action: m[2], name });
    }
    return { id, changed: changes.get(id)[phase], mentioned };
  });
  const losses = declarations
    .filter((m) => m[2] === "lost")
    .map((m) => {
      const id = m[1],
        target = "Ai(" + (seats.indexOf(id) + 1) + ")-D" + id;
      const events = [];
      let turn = 0;
      for (const [i, l] of lines.entries()) {
        const t = l.match(/^Turn: Turn (\d+)/);
        if (t) turn = Number(t[1]);
        if (l.includes(target) && (/^(?:Damage|Life|Poison):/.test(l) || /poison counter/i.test(l)))
          events.push({ turn, line: i + 1, detail: l.slice(0, 320) });
      }
      return { id, cause: cause(m[3]), reported: m[3], lastEvents: events.slice(-5) };
    });
  return {
    pod: pod.id,
    phase,
    round,
    seed,
    clock,
    elapsedMs,
    state: flags.length ? "excluded" : "usable",
    flags: [...new Set(flags)],
    warnings,
    printedWinner,
    winner: flags.length ? null : printedWinner,
    winReason: victorious[0]?.[3],
    losses,
    changedCards,
    turns: turns.length,
    starter: turns[0]?.[2],
    seats,
    log: path.relative(root, log),
    hashes,
  };
}
const attempts = pods.flatMap((p) =>
  fs.existsSync(path.join(root, p.id))
    ? fs
        .readdirSync(path.join(root, p.id))
        .filter((dir) => /^(before|after)(-retry-\d+)?$/.test(dir))
        .map((dir) => summarize(p, dir))
    : [],
);
const paired = pods.map((p) => {
  const candidates = attempts.filter((a) => a.pod === p.id);
  const rounds = [...new Set(candidates.map((a) => a.round))].sort((a, b) => a - b);
  let paired = null;
  for (const round of rounds) {
    const before = candidates.find((a) => a.phase === "before" && a.round === round && a.state === "usable");
    const after = candidates.find((a) => a.phase === "after" && a.round === round && a.state === "usable");
    if (
      before &&
      after &&
      before.seats.join() === after.seats.join() &&
      before.seed === after.seed &&
      before.clock === after.clock &&
      before.starter === after.starter
    ) {
      paired = { round, before, after };
      break;
    }
  }
  const caveats = p.seats.filter((id) => diagnostics[id]).map((id) => ({ id, reason: diagnostics[id] }));
  return { id: p.id, seats: p.seats, caveats, paired };
});
const usable = attempts.filter((a) => a.state === "usable"),
  excluded = attempts.filter((a) => a.state === "excluded");
const changedHashes = (phase, id) =>
  read(path.join(root, "augmented-" + phase + "-audit.json")).find((row) => row.id === id)?.sha256;
for (const a of attempts.filter((a) => a.state === "usable")) {
  if (a.seats.some((id, i) => changedHashes(a.phase, id) !== a.hashes[i]))
    throw Error("Fixture hash mismatch: " + a.pod);
}
const stats = {
  lists: original.length,
  totalPods: pods.length,
  attempts: usable.length + excluded.length,
  running: attempts.filter((a) => a.state === "running").length,
  excluded: excluded.length,
  usable: usable.length,
  matchedPods: paired.filter((r) => r.paired).length,
  matchedLists: paired.filter((r) => r.paired).flatMap((r) => r.seats).length,
  matchedWithoutCaveat: paired.filter((r) => r.paired && !r.caveats.length).length,
  unmatchedPods: paired.filter((r) => !r.paired).map((r) => r.id),
};
save("report.json", { stats, paired, attempts });

const valid = paired.filter((r) => r.paired);
const decisive = (p, phase) =>
  p.paired[phase].losses.map((l) => {
    const event = l.lastEvents.findLast((e) => e.detail.startsWith("Damage:"));
    const source = event?.detail.split(" deals ")[0].replace(/^Damage: /, "");
    const damageClass = event?.detail.includes(" non-combat damage")
      ? "noncombat"
      : event?.detail.includes(" combat damage")
        ? "combat"
        : "damage";
    return {
      id: l.id,
      cause: l.cause,
      lastDamageSource: source,
      damageClass: event ? damageClass : null,
      line: event?.line,
    };
  });
const winners = valid.map((p) => ({
  pod: p.id,
  round: p.paired.round,
  seats: p.seats,
  caveats: p.caveats,
  sameWinner: p.paired.before.winner === p.paired.after.winner,
  seed: p.paired.before.seed,
  phases: ["before", "after"].map((phase) => {
    const g = p.paired[phase];
    return {
      phase,
      starter: g.starter,
      turns: g.turns,
      winner: g.winner,
      reason: g.winReason,
      losses: decisive(p, phase),
      changedCardsInLog: g.changedCards
        .filter((c) => c.mentioned.length)
        .map((c) => ({ id: c.id, events: c.mentioned })),
      log: g.log,
    };
  }),
}));
const lossCounts = (phase) =>
  winners
    .flatMap((p) => p.phases.find((g) => g.phase === phase).losses)
    .reduce((a, l) => {
      a[l.cause] = (a[l.cause] ?? 0) + 1;
      return a;
    }, {});
const activity = (phase) =>
  winners.flatMap((p) => p.phases.find((g) => g.phase === phase).changedCardsInLog).map((c) => c.id);
const total = {
  ...stats,
  validComparisons: valid.filter((p) => !p.caveats.length).length,
  starterMatches: valid.filter((r) => r.paired.before.starter === r.paired.after.starter).length,
  unchangedWinner: winners.filter((p) => p.sameWinner).length,
  beforeLosses: lossCounts("before"),
  afterLosses: lossCounts("after"),
  observedCuts: activity("before").length,
  observedAdds: activity("after").length,
};
const cardAvailability = ["before", "after"].map((phase) => {
  const base = read(path.join(root, phase + "-audit.json"));
  const augmented = read(path.join(root, "augmented-" + phase + "-audit.json"));
  return {
    phase,
    originallyBlocked: base.filter((r) => !r.ready).map((r) => ({ id: r.id, missing: r.missing })),
    stillBlocked: augmented.filter((r) => !r.ready).map((r) => r.id),
    ready: augmented.filter((r) => r.ready).length,
  };
});
save("winning-mechanisms.json", { total, winners, cardAvailability });
const field = (phase, p) => {
  const g = p.phases.find((x) => x.phase === phase);
  return g.winner + " · " + g.turns + " turns · " + g.losses.map((l) => l.id + " " + l.cause).join(", ");
};
const brief = [
  "# Private Forge Commander trial",
  "",
  "**" +
    total.matchedLists +
    " of " +
    original.length +
    " lists have a usable paired game.** " +
    total.matchedPods +
    " of " +
    pods.length +
    " pods matched. " +
    stats.attempts +
    " attempts ended, " +
    stats.excluded +
    " excluded, " +
    stats.running +
    " outstanding. " +
    total.unchangedWinner +
    " paired pods had the same winner before and after.",
  "",
  "Each phase switches every deck to its corresponding input file. A win means the deck won this particular game. These games cannot estimate the benefit of one swap or an overall win-rate improvement. A pod always has one winner independent of its list quality.",
  "",
  "## Matched games",
  "",
  "A matched row uses the first run where both versions finished cleanly with the same seat order, starting player, seed and clock. Turns count individual player turns. Losses follow Forge’s own outcome field.",
  "",
  "| Pod | Seed | Stock winner and eliminations | Changed winner and eliminations | Caveats |",
  "| --- | --- | --- | --- | --- |",
  ...winners.map(
    (p) =>
      "| " +
      p.pod +
      " | " +
      p.seed +
      " | " +
      field("before", p) +
      " | " +
      field("after", p) +
      " | " +
      p.caveats.map((c) => c.id + " " + c.reason).join(", ") +
      " |",
  ),
  "",
  "The same player started in " +
    total.starterMatches +
    " matched pods. " +
    total.observedCuts +
    " stock lists and " +
    total.observedAdds +
    " changed lists had a relevant cast, activation or trigger for an exchanged card. Match events by exact name or front face. A spell on the stack may not resolve. Do not infer a payoff just because a list won.",
  "",
  "## Unmatched and excluded attempts",
  "",
  "Unmatched pods: " + (stats.unmatchedPods.join(", ") || "none") + ".",
  "",
  ...excluded.map(
    (e) =>
      "- [" + e.pod + " " + e.phase + " run " + e.round + "](" + e.log + ") — " + e.flags.join(", ") + ".",
  ),
  "",
  "## Card availability",
  "",
  ...cardAvailability.map(
    (a) =>
      "- " +
      a.phase +
      " — " +
      a.originallyBlocked.length +
      " lists originally blocked by missing card data. With the isolated supplement, " +
      a.ready +
      " are ready and " +
      a.stillBlocked.length +
      " are still blocked.",
  ),
  "",
  "## Evidence and limits",
  "",
  "- See winning-mechanisms.json for the outcome, last damage source when available and line references for every matched game. Last damage is context. It can be a different event from the actual elimination.",
  "- See report.json for all attempts, raw log paths, seat IDs, deck hashes, changes and warnings. Failed targeting and fallback heuristics may affect AI play even in a completed game.",
  "- Pods with roster caveats are diagnostic only. Each revision should also pass separate legality and opening-hand tests.",
  "- Pods 14 and 15 use a private copy of Forge with ten supplemental card scripts and the original Universes Within alias. Pod 14 was rerun with its missing token. All other pods use the unmodified engine. No card was replaced for simulation.",
  "- Each phase uses one game per pod per attempt. Both versions are retried when either side fails. A clean game on an unmatched seed has no paired result. Retries use deterministic alternative seeds except the isolated token repair, which kept the original seed.",
  "- A hard clock expiry, unresolved card, incompatible deck, inconsistent verdict, failed AI payment, evaluation timeout, engine exception or invalid Season of the Burrow mode cost invalidates the game. Excluded winners are not credited.",
  "",
];
fs.writeFileSync(path.join(root, "README.md"), brief.join("\n"));
console.log(total);
