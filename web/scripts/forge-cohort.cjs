// Offline cohort harness. No remote lookups, substitute cards, client routes, or shared Forge profile.
const fs = process.getBuiltinModule("node:fs"),
  path = process.getBuiltinModule("node:path"),
  cp = process.getBuiltinModule("node:child_process"),
  { createHash } = process.getBuiltinModule("node:crypto");
const web = path.resolve(__dirname, ".."),
  base = path.join(web, ".cache/local-playtests"),
  root = path.join(base, "forge");
const tools = path.join(web, "data/milestones/deck-rating/v1/tools"),
  forge = path.join(tools, "forge-2.0.14");
const jar = path.join(forge, "forge-gui-desktop-2.0.14-jar-with-dependencies.jar"),
  java = path.join(tools, "jdk-17/jdk-17.0.20.1+1/bin/java.exe");
const get = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const save = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 2) + "\n");
const hash = (s) => createHash("sha256").update(s).digest("hex");
fs.mkdirSync(root, { recursive: true });
const indexFile = path.join(root, "forge-cards.json");
const indexBuilder = String.raw`
import re,sys,json,zipfile
rows=[]
with zipfile.ZipFile(sys.argv[1]) as z:
 for p in z.namelist():
  if not p.endswith('.txt'):continue
  text=z.read(p).decode('utf-8-sig',errors='replace')
  names=[x.strip() for x in re.findall(r'^Name:(.+)',text,re.M)]
  alt=re.search(r'^AlternateMode:(.+)',text,re.M)
  if names:rows.append([names,alt.group(1).strip() if alt else ''])
with open(sys.argv[2],'w',encoding='utf8') as f:json.dump(rows,f)
`;
function python() {
  const executable = (process.env.PATH ?? "")
    .split(path.delimiter)
    .map((d) => path.join(d, "python.exe"))
    .find((p) => !p.includes("WindowsApps") && fs.existsSync(p));
  if (!executable) throw Error("Python is required to read the installed Forge ZIP.");
  return executable;
}
if (process.argv.includes("--isolate") && !fs.existsSync(path.join(root, "supplement.json")))
  cp.execFileSync(
    python(),
    [
      "-I",
      "-B",
      "-c",
      String.raw`import zipfile,os,re,json,shutil,pathlib,hashlib
base=pathlib.Path('.cache/local-playtests'); root=base/'forge'; source=pathlib.Path('data/milestones/deck-rating/v1/tools/forge-2.0.14'); target=root/'isolated-engine'
target.mkdir(exist_ok=False)
shutil.copy2(next(source.glob('forge-gui-desktop*.jar')),target)
shutil.copy2(source/'build.txt',target)
shutil.copytree(source/'res',target/'res')
fresh=[p for p in (base/'forge-public').glob('*.txt') if p.name!='g_3_3_forest_tentacle.txt']
shutil.copy2(base/'forge-public/g_3_3_forest_tentacle.txt',target/'res/tokenscripts')
assert len(fresh)==10
with zipfile.ZipFile(target/'res/cardsfolder/cardsfolder.zip','a',compression=zipfile.ZIP_DEFLATED) as z:
 aliases={}
 for s in z.read("d/daryl_hunter_of_walkers.txt").decode('utf8').splitlines():
  if s.startswith("Name:"):face=s[5:]
  if s.startswith("Variant:UniversesWithin:FlavorName:"):aliases[s.split(':')[-1]]=face
 rows=[]
 for file in fresh:
  t=file.read_text(encoding='utf-8-sig').strip()
  assert t.startswith("Name:") and "Oracle:" in t and file.stem[0].isalpha()
  p=file.stem[0]+'/'+file.name
  assert p not in z.namelist()
  z.writestr(p,t+'\n')
  rows.append({"name":t.splitlines()[0][5:],"file":file.name,"sha":hashlib.sha256(t.encode()).hexdigest()})
(root/'supplement.json').write_text(json.dumps(dict(rows=rows,aliases=aliases),indent=2))
print('copied',len(rows),'alias',len(aliases))`,
    ],
    { cwd: web, windowsHide: true, stdio: "inherit" },
  );
if (!fs.existsSync(indexFile))
  cp.execFileSync(
    python(),
    ["-I", "-B", "-c", indexBuilder, path.join(forge, "res/cardsfolder/cardsfolder.zip"), indexFile],
    { windowsHide: true, stdio: "inherit" },
  );
const canonical = (n) =>
  n
    .trim()
    .normalize("NFC")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/\s*\/\/\s*/g, " // ")
    .replace(/\s+/g, " ");
const installed = new Map();
for (const [names, mode] of get(indexFile)) {
  const engineName = mode === "Split" ? names.join(" // ") : names[0];
  installed.set(canonical(names.join(" // ")), engineName);
  installed.set(canonical(names[0]), engineName);
}
function prepare(filename) {
  const rows = get(path.join(base, filename));
  const all = new Map();
  for (const d of rows) {
    if (!/^\d\d$/.test(d.id) || all.has(d.id)) throw Error("invalid ID");
    const missing = [],
      commander = [],
      main = [],
      normalized = [];
    let quantity = 0;
    for (const c of d.cards) {
      const name = installed.get(canonical(c.name));
      if (!name) {
        missing.push(c.name);
        continue;
      }
      if (c.name !== name) normalized.push([c.name, name]);
      if (!Number.isInteger(c.quantity) || c.quantity < 1) throw Error("invalid card count");
      (c.isCommander ? commander : main).push(c.quantity + " " + name);
      quantity += c.quantity;
    }
    const ready = quantity === 100 && commander.length > 0 && commander.length <= 2 && !missing.length;
    const txt = [
      "[metadata]",
      "Name=D" + d.id,
      "Deck Type=Commander",
      "[Commander]",
      ...commander,
      "[Main]",
      ...main,
      "",
    ].join("\n");
    all.set(d.id, {
      id: d.id,
      target: d.target,
      ready,
      missing,
      normalized,
      quantity,
      txt,
      sha256: hash(txt),
    });
  }
  return all;
}
function inventory(all, name) {
  const info = [...all.values()].map((row) => {
    const entry = { ...row };
    delete entry.txt;
    return entry;
  });
  save(path.join(root, name + "-audit.json"), info);
  console.log(
    name,
    "ready",
    info.filter((d) => d.ready).length,
    "blocked",
    info.filter((d) => !d.ready).map((d) => [d.id, d.missing.length]),
    "names normalized",
    info.reduce((n, d) => n + d.normalized.length, 0),
  );
}
const baseStock = prepare("lists.json");
const ext = fs.existsSync(path.join(root, "supplement.json"))
  ? get(path.join(root, "supplement.json"))
  : null;
if (ext) {
  for (const { name } of ext.rows) installed.set(canonical(name), name);
  for (const [alias, name] of Object.entries(ext.aliases)) {
    if (!installed.has(canonical(name))) throw Error("Unknown engine alias");
    installed.set(canonical(alias), name);
  }
}
const stock = prepare("lists.json");
inventory(stock, ext ? "augmented-before" : "before");

const layoutPath = path.join(root, "pods.json");
function plan(decks) {
  const available = [...decks.values()]
    .filter((d) => d.ready)
    .sort((a, b) => b.target - a.target || a.id.localeCompare(b.id));
  const ids = available.map((d) => d.id),
    layout = [];
  if ([1, 2, 5].includes(ids.length))
    throw Error("Remaining list count cannot fill three or four player pods.");
  while (ids.length) {
    const n = ids.length % 3 === 0 ? 3 : 4;
    const index = layout.length + 1;
    layout.push({
      id: "pod-" + String(index).padStart(2, "0"),
      seed: String(2602100 + index),
      seats: ids.splice(0, n),
    });
  }
  return layout.sort((a, b) => a.seats.length - b.seats.length);
}
if (!fs.existsSync(layoutPath)) save(layoutPath, plan(baseStock));
const pods = get(layoutPath);
if (ext) {
  const prior = new Set(pods.flatMap((p) => p.seats));
  const added = plan(new Map([...stock].filter(([id]) => !prior.has(id))));
  const extra = added.map((p, i) => ({
    ...p,
    id: "pod-" + (pods.length + i + 1),
    seed: String(2602101 + pods.length + i),
    supplement: true,
  }));
  pods.push(...extra);
  save(path.join(root, "full-layout.json"), pods);
}
const phase = process.argv[2] ?? "check";
const clock = +process.env.COHORT_CLOCK || 160;
if (!Number.isInteger(clock) || clock < 10 || clock > 1800) throw Error("Invalid per-game clock.");
const workers = Math.min(6, Math.max(1, +process.env.COHORT_WORKERS || 2));
async function run(pod, phase, decks) {
  const scope = process.env.COHORT_RETRY ? "-retry-" + process.env.COHORT_RETRY : "";
  if (scope && !/^-retry-\d+$/.test(scope)) throw Error("invalid round");
  const dir = path.join(root, pod.id, phase + scope),
    dest = path.join(dir, "Forge/decks/commander");
  fs.mkdirSync(dest, { recursive: true });
  const status = path.join(dir, "status.json"),
    log = path.join(dir, "game.log");
  if (fs.existsSync(status) || fs.existsSync(log)) return;
  try {
    fs.writeFileSync(status, JSON.stringify({ status: "running", id: pod.id, phase }), { flag: "wx" });
  } catch (e) {
    if (e.code === "EEXIST") return;
    throw e;
  }
  const rows = pod.seats.map((id) => decks.get(id));
  if (rows.some((d) => !d?.ready)) {
    save(status, { status: "blocked", seats: pod.seats });
    return;
  }
  const files = rows.map((d) => {
    const file = "D" + d.id + ".dck";
    fs.writeFileSync(path.join(dest, file), d.txt);
    return file;
  });
  const seed = String(Number(pod.seed) + Number(process.env.COHORT_RETRY || 0) * 10000);
  const info = {
    ...pod,
    seed,
    phase,
    clock,
    variant: pod.supplement ? "private supplement" : "base Forge",
    hashes: rows.map((d) => d.sha256),
    started: new Date().toISOString(),
  };
  save(path.join(dir, "settings.json"), info);
  const engine = pod.supplement ? path.join(root, "isolated-engine") : forge;
  const args = [
    "-Xmx1344m",
    "-XX:ActiveProcessorCount=2",
    "-XX:+UseSerialGC",
    "-Duser.home=" + dir,
    "-Djava.io.tmpdir=" + dir,
    "-Dfile.encoding=UTF-8",
    "-jar",
    path.join(engine, path.basename(jar)),
    "sim",
    "-D",
    dest,
    "-d",
    ...files,
    "-f",
    "Commander",
    "-n",
    "1",
    "-c",
    String(clock),
    "-s",
    seed,
  ];
  const file = fs.openSync(log, "wx");
  const child = cp.spawn(java, args, {
    cwd: engine,
    env: { ...process.env, APPDATA: dir, LOCALAPPDATA: dir, USERPROFILE: dir, TEMP: dir, TMP: dir },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    timeout: (clock + 55) * 1000,
  });
  console.log(new Date().toISOString(), phase, pod.id, "started", child.pid);
  let tail = "",
    blocked = false;
  function logOutput(data) {
    fs.writeSync(file, data);
    tail = (tail + data.toString()).slice(-4096);
    if (!blocked && /unsupported card was requested|could not find this card/i.test(tail)) {
      blocked = true;
      child.kill();
    }
  }
  child.stdout.on("data", logOutput);
  child.stderr.on("data", logOutput);
  const [code, signal] = await new Promise((resolve, reject) => {
    child.on("close", (c, s) => resolve([c, s]));
    child.on("error", reject);
  });
  fs.closeSync(file);
  const text = fs.readFileSync(log, "utf8");
  const outcome = blocked
    ? "unsupported"
    : /Stopping slow match/.test(text)
      ? "timeout"
      : /Game Result:/.test(text)
        ? "recorded"
        : "incomplete";
  save(status, { ...info, status: outcome, code, signal, ended: new Date().toISOString() });
  console.log(new Date().toISOString(), phase, pod.id, outcome);
}
const rounds = [];
if (phase === "before" || phase === "both") rounds.push({ phase: "before", decks: stock });
if (phase === "after" || phase === "both") {
  const after = prepare("after.json");
  inventory(after, ext ? "augmented-after" : "after");
  rounds.push({ phase: "after", decks: after });
}
if (process.argv.includes("--reverse")) pods.reverse();
const subset = process.env.COHORT_PODS?.split(",") || [];
if (
  pods.some(
    ({ id, seats, seed }) =>
      !/^pod-\d+$/.test(id) ||
      ![3, 4].includes(seats.length) ||
      seats.some((x) => !/^\d\d$/.test(x)) ||
      !/^\d+$/.test(seed),
  )
)
  throw Error("Malformed pod definition.");
const pending = pods
  .filter((p) => !subset.length || subset.includes(p.id))
  .flatMap((pod) => rounds.map((r) => ({ ...r, pod })));
async function worker() {
  for (let task = pending.shift(); task; task = pending.shift()) await run(task.pod, task.phase, task.decks);
}
Promise.all(Array.from({ length: workers }, worker)).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
