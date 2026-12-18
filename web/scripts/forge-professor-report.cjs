// Derive the results from Forge output only. Re-run safely during a long match.
const fs = process.getBuiltinModule("node:fs"),
  path = process.getBuiltinModule("node:path"),
  { createHash } = process.getBuiltinModule("node:crypto");
const root = path.resolve(__dirname, "../.cache/forge-professor");
const ids = process.argv.slice(2);
if (!ids.length || ids.some((id) => !/^[a-z0-9-]+$/.test(id)))
  throw Error("Provide one or more Forge run identifiers.");
const runs = ids.map((id) => {
  const run = path.join(root, id);
  const raw = fs.readFileSync(path.join(run, "games.log"), "utf8");
  const header = raw.split(/\r?\n/).find((l) => l.includes(" vs ") && l.includes("of Commander")) || "";
  const decks = [...header.matchAll(/Ai\((\d+)\)-(\d{2}-(?:before|after|revised|final|review|draft|original|full|test))/g)].map(
    ([, seat, deck]) => {
      const txt = fs.readFileSync(path.join(run, "Forge/decks/commander", deck + ".dck"), "utf8");
      const commander = txt.match(/\[Commander\]\s+1 (.+)/)?.[1];
      const count = [...txt.matchAll(/^(\d+) /gm)].reduce((n, m) => n + Number(m[1]), 0);
      return {
        seat: Number(seat),
        deck,
        commander,
        count,
        sha256: createHash("sha256").update(txt).digest("hex"),
      };
    },
  );
  if (
    ![2, 3, 4].includes(decks.length) ||
    decks.some((d) => d.count !== 100) ||
    /unsupported card was requested|could not find this card/i.test(raw)
  )
    throw Error(id + ": missing or unsupported cards");
  const games = [];
  const wins = Object.fromEntries(decks.map((d) => [d.deck, 0]));
  const settings = fs.existsSync(path.join(run, "run.json"))
    ? JSON.parse(fs.readFileSync(path.join(run, "run.json"), "utf8"))
    : { clock: 100, seed: null };
  let start = 0;
  for (const result of raw.matchAll(
    /Game Result: Game (\d+) ended in (?:(\d+) ms\. (.+)|a Draw! Took (\d+) ms\.)/gi,
  )) {
    const block = raw.slice(start, result.index);
    start = result.index + result[0].length;
    const elapsedMs = Number(result[2] ?? result[4]);
    const timed = /Stopping slow match as draw/i.test(block) || elapsedMs >= settings.clock * 1000;
    const winner = decks.find((d) => result[3]?.includes(d.deck) && result[3]?.includes("has won"));
    const winners = [...block.matchAll(/^Game Outcome: (.*) has won/gm)];
    // Forge 2.0.14 can spend six pawprints on Season of the Burrow. Its own
    // Oracle entry limits the combined total to five. Keep the trace only.
    const illegalModeCost = [...block.matchAll(/^Resolve Stack: Season of the Burrow .*$/gm)].some(
      ([line]) => {
        const cost =
          (line.match(/Create a 1\/1 white Rabbit/g) ?? []).length +
          2 * (line.match(/Exile target nonland permanent/g) ?? []).length +
          3 * (line.match(/Return target permanent card/g) ?? []).length;
        return cost > 5;
      },
    );
    const aiFault = /AI Attack declaration invalid|AI failed to play|AI eval thread at timeout/i.test(block);
    const valid =
      !timed &&
      !aiFault &&
      !illegalModeCost &&
      winner &&
      winners.length === 1 &&
      winners[0][1].includes(winner.deck);
    if (valid) wins[winner.deck]++;
    const turns = [...block.matchAll(/^Turn: Turn (\d+) \(Ai\(\d+\)-([^)]+)\)/gm)];
    const casts = [
      ...block.matchAll(/^Add To Stack: Ai\(\d+\)-(\d{2}-(?:before|after|revised|final|review|draft|original|full|test)) cast (.+)/gm),
    ];
    const triggers = [
      ...block.matchAll(
        /^Add To Stack: Ai\(\d+\)-(\d{2}-(?:before|after|revised|final|review|draft|original|full|test)) triggered (.+)/gm,
      ),
    ];
    const seatData = decks.map((d) => ({
      id: d.deck,
      turns: turns.filter((t) => t[2] === d.deck).length,
      triggers: triggers.filter((c) => c[1] === d.deck).map((c) => c[2].split(" targeting ")[0]),
      casts: casts.filter((c) => c[1] === d.deck).map((c) => c[2].split(" targeting ")[0]),
    }));
    games.push({
      status: timed
        ? "timeout"
        : illegalModeCost
          ? "invalid-mode-cost"
          : aiFault
            ? "ai-fault"
            : valid
              ? "won"
              : result[4]
                ? "draw"
                : "unconfirmed",
      index: Number(result[1]),
      elapsedMs,
      winner: valid ? winner.deck : null,
      printedWinner: winner?.deck ?? null,
      aiFault,
      illegalModeCost,
      startingDeck: turns[0]?.[2],
      individualTurns: Number(turns.at(-1)?.[1]),
      seatData,
    });
  }
  const warnings = [
    ...new Set(
      raw
        .split(/\r?\n/)
        .filter((l) => /Exception|SVar|AI failed to play|warning:|correcting zone|error:/i.test(l))
        .map((l) => l.slice(0, 250)),
    ),
  ].slice(0, 40);
  const pending = raw.slice(start);
  const partialAIError = /AI failed to play|AI eval thread at timeout/i.test(pending);
  const summary = { id, settings, header, decks, games, wins, warnings, partialAIError };
  fs.writeFileSync(path.join(run, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  return summary;
});

const target = process.env.FORGE_TARGET ?? "02";
const aggregate = runs.flatMap(({ id, decks, games, wins, settings, warnings }) => {
  const targets = target==="all"?decks:decks.filter((d) => d.deck.startsWith(target + "-"));
  if (!targets.length) throw Error("Target deck " + target + " is absent");
  return targets.map((hero) => {
    const finished = games.filter((g) => g.status === "won");

    const variants = runs.flatMap((r) =>
      r.decks
        .filter((d) => d.deck.startsWith(target + "-") && d.deck !== hero.deck)
        .map((d) => ({ id: r.id, deck: d.deck })),
    );
    const cards = (folder, deck) =>
      fs
        .readFileSync(path.join(root, folder, "Forge/decks/commander", deck + ".dck"), "utf8")
        .trim()
        .split(/\r?\n/)
        .filter((row) => /^\d+ /.test(row))
        .map((row) => row.replace(/^\d+ /, ""));
    const deckCards = cards(id, hero.deck);
    const alternates = variants.map((v) => new Set(cards(v.id, v.deck)));
    const changed = deckCards.filter((name) => alternates.some((list) => !list.has(name)));
    const subjects = finished.map((g) => g.seatData.find((s) => s.id === hero.deck));
    const castGames = Object.fromEntries(
      [hero.commander, ...changed].map((name) => [
        name,
        subjects.filter((s) => s.casts.includes(name)).length,
      ]),
    );
    return {
      id,
      target: hero.deck,
      variant: {
        before: "stock",
        after: "original Professor",
        revised: "Professor revision 2",
        final: "Professor revision 3",
        review: "Professor revision 4",
      }[hero.deck.slice(3)],
      opponents: decks.filter((d) => d !== hero).map((d) => d.deck),
      clock: settings.clock,
      seed: settings.seed,
      recorded: games.length,
      completed: finished.length,
      timeout: games.filter((g) => g.status === "timeout").length,
      invalidModeCost: games.filter((g) => g.status === "invalid-mode-cost").length,
      aiFault: games.filter((g) => g.status === "ai-fault").length,
      unconfirmed: games.filter((g) => g.status === "unconfirmed").length,
      wins,
      castGames,
      triggerGames: Object.fromEntries(
        [hero.commander, ...changed].map((name) => [
          name,
          subjects.filter((s) => s.triggers.includes(name)).length,
        ]),
      ),
      warnings: warnings.length,
    };
  });
});
console.log(JSON.stringify(aggregate));
const file = ids.join("_") + "-comparison.json";
fs.writeFileSync(path.join(root, file), JSON.stringify(aggregate, null, 2) + "\n");
