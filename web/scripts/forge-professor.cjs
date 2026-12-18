const fs = process.getBuiltinModule("fs"),
  path = process.getBuiltinModule("path"),
  { spawn } = process.getBuiltinModule("child_process");
const base = path.resolve(__dirname, ".."),
  tools = path.join(base, "data/milestones/deck-rating/v1/tools"),
  forge = path.join(tools, "forge-2.0.14"),
  jar = path.join(forge, "forge-gui-desktop-2.0.14-jar-with-dependencies.jar"),
  java = path.join(tools, "jdk-17/jdk-17.0.20.1+1/bin/java.exe");
const [label, count, ...seats] = process.argv.slice(2);
if (
  !/^[a-z0-9-]+$/.test(label) ||
  ![2, 3, 4].includes(seats.length) ||
  !seats.every((n) => /^\d\d-(before|after|revised|final|review|draft|original|full|test)$/.test(n)) ||
  !Number.isInteger(+count) ||
  +count < 1 ||
  +count > 100
)
  throw Error("Usage: node scripts/forge-professor.cjs run-id games 02-before 01-before 03-before 04-before");
const root = path.join(base, ".cache/forge-professor", label),
  decks = path.join(root, "Forge/decks/commander");
fs.mkdirSync(decks, { recursive: true });
if (fs.existsSync(path.join(root, "games.log"))) throw Error("Run already exists.");
const files = seats.map((id) => {
  const txt = fs
    .readFileSync(
      path.join(
        base,
        ".cache",
        id.endsWith("-test")
          ? "experiments/" + id + ".txt"
          : /-(draft|original)$/.test(id)
            ? "builds/" + id.slice(0, 2) + (id.endsWith("draft") ? "-after.txt" : "-before.txt")
            : id.endsWith("-full")
              ? "full/" + id + ".txt"
              : /-(revised|final|review)$/.test(id)
                ? id.slice(3) + "/" + id.slice(0, 2) + "-after.txt"
                : "trials/" + id + ".txt",
      ),
      "utf8",
    )
    .trim()
    .replace(
      /^(\d+ (?:Valakut Awakening|Shatterskull Smashing|Sephiroth, Fabled SOLDIER|Growing Rites of Itlimoc|Halvar, God of Battle|Brightcap Badger|Realm-Cloaked Giant|Promise of Aclazotz)) \/\/ .+$/gm,
      "$1",
    );
  if (
    !txt.startsWith("[Commander]") ||
    !txt.includes("[Main]") ||
    [...txt.matchAll(/^(\d+) /gm)].reduce((n, m) => n + Number(m[1]), 0) !== 100
  )
    throw Error("Unexpected deck: " + id);
  fs.writeFileSync(
    path.join(decks, id + ".dck"),
    "[metadata]\nName=" + id + "\nDeck Type=Commander\n" + txt + "\n",
  );
  return id + ".dck";
});
const clock = Number(process.env.FORGE_CLOCK || 300),
  seed = process.env.FORGE_SEED || "20261216";
if (!Number.isInteger(clock) || clock < 10 || clock > 1800 || !/^(?:random|[0-9]{1,15})$/.test(seed))
  throw Error("Invalid Forge clock or seed.");
const args = [
  "-Xmx1344m",
  "-XX:ActiveProcessorCount=2",
  "-XX:+UseSerialGC",
  "-Duser.home=" + root,
  "-Djava.io.tmpdir=" + root,
  "-Dfile.encoding=UTF-8",
  "-jar",
  jar,
  "sim",
  "-D",
  decks,
  "-d",
  ...files,
  "-f",
  "Commander",
  "-n",
  count,
  "-c",
  String(clock),
  ...(seed === "random" ? [] : ["-s", seed]),
];
const fd = fs.openSync(path.join(root, "games.log"), "wx");
fs.writeFileSync(path.join(root, "run.json"), JSON.stringify({ label, seats, count, clock, seed }, null, 2));
const proc = spawn(java, args, {
  cwd: forge,
  env: { ...process.env, APPDATA: root, LOCALAPPDATA: root, USERPROFILE: root, TEMP: root, TMP: root },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
  timeout: (60 + count * (clock + 5)) * 1000,
});
let bad = false,
  tail = "";
function capture(b) {
  fs.writeSync(fd, b);
  tail = (tail + b.toString("utf8")).slice(-2048);
  if (!bad && /unsupported card was requested|could not find this card/i.test(tail)) {
    bad = true;
    proc.kill();
  }
}
proc.stdout.on("data", capture);
proc.stderr.on("data", capture);
proc.on("close", (code, signal) => {
  fs.closeSync(fd);
  console.log(label, code, signal);
  process.exitCode = bad ? 1 : (code ?? 1);
});
