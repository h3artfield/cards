"use client";

import { Operations, type DeskState } from "./AgentOverview";
import type { Conversion } from "../../lib/sales-campaign";
import { useEffect, useState } from "react";
import type { Plan, gates as checks } from "./plans";
import { countInput, estimate, validCohort, type Funnel, type Inputs } from "./economics";
import "./desk.css";
import { runRehearsal } from "./rehearsal";

import { Clips, library } from "./Clips";
const pages = ["Agent plans", "Budget lab", "Forecast", "Launch checks", "Video library"];
const money = (n: number | null) =>
  n == null
    ? "Quote needed"
    : n.toLocaleString("en-US", {
        style: "currency",
        currency: "USD",
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      });
const blank: Funnel = { demos: 0, signup: 0, active: 0, paid: 0, retained: 0 };
const metrics: [keyof Funnel, string][] = [
  ["demos", "Demos held"],
  ["signup", "Signed up"],
  ["active", "Activated"],
  ["paid", "Paid"],
  ["retained", "Retained 30d"],
];

function Mark({ i }: { i: number }) {
  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {i === 0 ? (
        <>
          <rect x="9" y="12" width="21" height="27" rx="4" transform="rotate(-16 19 25)" />
          <rect x="18" y="9" width="21" height="28" rx="4" fill="var(--tint)" transform="rotate(10 28 24)" />
          <path d="m29 16 4 7-6 6-4-7z" fill="currentColor" />
        </>
      ) : i === 1 ? (
        <>
          <circle cx="21" cy="21" r="13" />
          <path d="m31 31 9 9M15 24l5-6 4 4 4-5" />
        </>
      ) : i === 2 ? (
        <>
          <path d="M6 20 24 9l18 11zM7 38h34M12 24v10m8-10v10m8-10v10m8-10v10" />
          <circle cx="24" cy="16" r="1" />
        </>
      ) : (
        <>
          <rect x="7" y="15" width="34" height="24" rx="4" />
          <path d="m7 15 1-6 32-3 1 6M16 9l-3 5m13-6-3 5m13-6-3 5M21 22l8 5-8 5z" />
        </>
      )}
    </svg>
  );
}

function NumberBox({
  label,
  value,
  change,
  integer = false,
}: {
  label: string;
  value: number;
  change: (n: number) => void;
  integer?: boolean;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        min={0}
        max={1000000}
        step={integer ? 1 : 0.01}
        placeholder="0"
        value={value || ""}
        onChange={(e) => change(countInput(e.currentTarget.value, integer))}
      />
    </label>
  );
}

export default function SalesDesk({
  plans,
  gates,
  results = [],
  localMediaBase,
}: {
  results?: Conversion[];
  localMediaBase?: string;
  plans: Plan[];
  gates: typeof checks;
}) {
  const [page, tab] = useState(-1),
    [selected, pick] = useState(0);
  const [inputs, setInputs] = useState<Inputs>({
    contribution: 0,
    months: 3,
    onboarding: 0,
    tools: 0,
    quote: 0,
  });
  const [scores, setScores] = useState<Partial<Record<number, Funnel>>>({});
  const [desk, save] = useState<DeskState>({ limit: 0, queue: [], history: [] });
  const [loaded, ready] = useState(false),
    [storage, warn] = useState("");
  const key = "cs9000.sales.pilot.1";
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const r = JSON.parse(raw);
        if (r.desk && Array.isArray(r.desk.queue) && Array.isArray(r.desk.history)) {
          save(r.desk);
          setInputs(r.inputs);
          setScores(r.scores);
        }
      }
    } catch {
      warn("Saved draft unavailable.");
    }
    ready(true);
  }, []);
  useEffect(() => {
    if (loaded)
      try {
        localStorage.setItem(key, JSON.stringify({ desk, inputs, scores }));
      } catch {
        warn("Browser storage unavailable. Export before closing.");
      }
  }, [desk, inputs, scores, loaded]);
  const plan = plans[selected];
  const rehearsal = runRehearsal();
  const figures = plans.map((p) => estimate(inputs, p.agentCap, p.budget));
  const scenario = figures[selected];
  const score = scores[selected] ?? blank;
  const update = (k: keyof Inputs) => (v: number) => setInputs({ ...inputs, [k]: v });
  const editing = Object.values(scores).some((f) => f && !validCohort(f));
  function download() {
    const data = {
      status: "Planning only. No approval, funds or external actions.",
      created: new Date().toISOString(),
      currency: "USD",
      pilot: desk,
      inputs,
      rehearsal,
      proposals: plans.map((p, i) => ({ ...p, estimate: figures[i], manualScenario: scores[i] ?? null })),
      checks: gates,
      videoLibrary: library,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "sales-desk-draft.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <main className="csdesk">
      <header>
        <div className="sdwrap">
          <div className="sdbrand">
            <span>
              <Mark i={0} />
            </span>
            Card Scanner 9000
          </div>
          <span className="sdmode">Internal review</span>
          <a href="/admin/stores">Stores ↗</a>
        </div>
      </header>
      <div className="sdwrap">
        <div className="sdtitle">
          <div>
            <small>Platform &nbsp; / &nbsp; Growth</small>
            <h1>Sales desk</h1>
            <p>Compare agent results and review the next campaign before it goes out.</p>
          </div>
          <button className="sdaction" onClick={download} disabled={editing}>
            Export review <span>↓</span>
          </button>
        </div>
        <nav aria-label="Sales desk">
          <button aria-pressed={page === -1} onClick={() => tab(-1)}>
            Overview
          </button>
          {pages.map((n, i) => (
            <button key={n} aria-pressed={page === i} onClick={() => tab(i)}>
              {n}
            </button>
          ))}
        </nav>
        {storage && <p role="alert">{storage}</p>}
        {page === -1 && (
          <Operations
            results={results}
            plans={plans}
            state={desk}
            save={save}
            i={selected}
            select={pick}
            quote={inputs.quote}
            open={tab}
          />
        )}
        {page === 4 && <Clips base={localMediaBase} />}
        {page === 0 && (
          <>
            <div className="sdsummary">
              <div>
                <small>AI sales agents</small>
                <strong>{plans.length}</strong>
              </div>
              <div>
                <small>Scout · pilot cap</small>
                <strong>{money(plans[0].agentCap)}</strong>
              </div>
              <div>
                <small>Search · media limit</small>
                <strong>{money(plans[1].budget)}</strong>
              </div>
              <div>
                <small>Approved spend</small>
                <strong>$0</strong>
              </div>
            </div>
            <div className="sdcolumns">
              <section className="sdchoices">
                <h2>Sales agents</h2>
                {plans.map((p, i) => (
                  <button
                    key={p.name}
                    className={"sdchoice sd" + i}
                    aria-pressed={selected === i}
                    onClick={() => pick(i)}
                  >
                    <span className="sdicon">
                      <Mark i={i} />
                    </span>
                    <span>
                      <b>{p.name}</b>
                      <em>{p.team}</em>
                    </span>
                    <span className="sdcost">
                      {money(p.agentCap + p.initialMedia)}
                      <em>{p.budget === null ? "+ quote" : "initial cap"}</em>
                    </span>
                  </button>
                ))}
                <p className="sdfoot">
                  Proposed caps include AI and tools. Atlas proposes $60 in ads. Pulse proposes $100. Beacon
                  needs a separate placement quote. No wallet is connected. No campaigns are running.
                </p>
                <div className="sdnote">
                  <b>Internal demo · {rehearsal.filter((x) => x.passed).length}/4 checks passed</b>
                  <p>
                    Scout’s script runs the app’s order-list logic on sample stock. No live order or phone
                    scan.
                  </p>
                  <details>
                    <summary>Inspect demo steps</summary>
                    {rehearsal.map((x) => (
                      <div className="sdtrace" key={x.action}>
                        <b>
                          {x.passed ? "✓" : "Failed"} {x.action}
                        </b>
                        <p>{x.result.join("\n") || "No items left to pull"}</p>
                      </div>
                    ))}
                  </details>
                </div>
              </section>
              <article className={"sdcard sd" + selected} aria-live="polite">
                <div className="sdhero">
                  <div>
                    <small>
                      {plan.channel} &nbsp; / &nbsp; {plan.stage}
                    </small>
                    <h2>
                      {plan.name} <em> / {plan.team}</em>
                    </h2>
                    <p>{plan.audience}</p>
                  </div>
                  <Mark i={selected} />
                </div>
                <div className="sdcontent">
                  <div className="sdbetween">
                    <div>
                      <small>Proposed starting cap</small>
                      <h3>
                        {money(plan.agentCap + plan.initialMedia)}{" "}
                        <em>
                          {plan.budget === null ? "+ placement quote · " : ""}
                          {plan.volume}
                        </em>
                      </h3>
                    </div>
                    <button className="sdlink" onClick={() => tab(1)}>
                      Compare budgets →
                    </button>
                  </div>
                  <p>{plan.rationale}</p>
                  <h3>Preparation so far</h3>
                  <p>{plan.work}</p>
                  {(plan.name === "Pulse" || plan.name === "Reel") && (
                    <button className="sdlink" onClick={() => tab(4)}>
                      Inspect video library →
                    </button>
                  )}
                  {plan.name === "Pulse" && (
                    <div className="sdnote">
                      <b>Execution blocked · $0 authorized</b>
                      <p>
                        Missing staff demo footage, verified shop signup tracking, an ad account connection
                        and wallet controls.
                      </p>
                      <p>
                        {scenario.required
                          ? "At these inputs the full test needs " +
                            scenario.required +
                            " retained shops to cover cost."
                          : "Set contribution and onboarding costs in Budget lab before evaluating this test."}
                      </p>
                    </div>
                  )}
                  <h3>Sales angle</h3>
                  <blockquote>“{plan.hook}”</blockquote>
                  <details className="sddraft">
                    <summary>Review unsent draft</summary>
                    <p>{plan.draft}</p>
                  </details>
                  <h3>How {plan.name} will sell</h3>
                  <ol>
                    {plan.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                  <div className="sdnote">
                    <b>Continue or stop</b>
                    <p>{plan.decision}</p>
                  </div>
                  <a href={plan.url} target="_blank" rel="noreferrer">
                    {plan.source} ↗
                  </a>
                </div>
              </article>
            </div>
          </>
        )}
        {page === 1 && (
          <>
            <div className="sdintro">
              <h2>What can each agent spend?</h2>
              <p>
                Every amount is a proposed limit in USD. Monthly contribution is revenue left after ongoing
                support, processing and model costs. Three months is an adjustable example.
              </p>
            </div>
            <div className="sdcard sdcontent">
              <div className="sdfields">
                <NumberBox
                  label="Contribution / month"
                  value={inputs.contribution}
                  change={update("contribution")}
                />
                <NumberBox label="Payback months" integer value={inputs.months} change={update("months")} />
                <NumberBox label="Setup per shop" value={inputs.onboarding} change={update("onboarding")} />
                <NumberBox label="Extra tools per pilot" value={inputs.tools} change={update("tools")} />
                <NumberBox label="Workshop quote" value={inputs.quote} change={update("quote")} />
              </div>
              <div className="sdnote" aria-live="polite">
                <b>
                  {!inputs.contribution || !inputs.months
                    ? "Enter contribution and payback to estimate the acquisition ceiling."
                    : scenario.ceiling
                      ? money(scenario.ceiling) + " allowable acquisition cost per retained shop"
                      : "Setup exceeds or equals the payback budget."}
                </b>
                <p>
                  Monthly contribution × months minus setup. AI and tool limits are internal proposals, not
                  vendor prices. No money is authorized. Atlas includes all three ad stages. Unquoted media
                  stays unknown.
                </p>
              </div>
              <div className="sdscroll">
                <table>
                  <thead>
                    <tr>
                      <th>Plan</th>
                      <th>Media</th>
                      <th>AI + tools</th>
                      <th>Test cost</th>
                      <th>Wins needed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plans.map((p, i) => (
                      <tr key={p.name}>
                        <th>{p.name}</th>
                        <td>{money(figures[i].cash)}</td>
                        <td>{money(p.agentCap + inputs.tools)}</td>
                        <td>{money(figures[i].total)}</td>
                        <td>{figures[i].required ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>
                Wins needed rounds up test cost divided by the ceiling, with at least one retained store to
                validate a free channel. This is a break-even target, not a forecast.
              </p>
            </div>
          </>
        )}
        {page === 2 && (
          <>
            <div className="sdintro">
              <h2>Store conversions</h2>
              <p>
                See Overview for tagged signups. This calculator is hypothetical. Agents will log results from
                verified events once connected.
              </p>
            </div>
            <div className="sdcard sdcontent">
              <div className="sdscroll">
                <table>
                  <thead>
                    <tr>
                      <th>Team</th>
                      {metrics.map(([key, label]) => (
                        <th key={key}>{label}</th>
                      ))}
                      <th>Cost / retained</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plans.map((p, i) => {
                      const r = scores[i],
                        total = figures[i].total;
                      return (
                        <tr key={p.name}>
                          <th>
                            <button aria-pressed={selected === i} className="sdlink" onClick={() => pick(i)}>
                              {p.name}
                            </button>
                          </th>
                          {metrics.map(([key]) => (
                            <td key={key}>{r?.[key] ?? "—"}</td>
                          ))}
                          <td>
                            {r?.retained && validCohort(r) && total !== null
                              ? money(total / r.retained)
                              : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <h3>Optional simulation · {plan.name}</h3>
              <div className="sdfields">
                {metrics.map(([key, label]) => (
                  <NumberBox
                    key={key}
                    integer
                    label={label}
                    value={score[key]}
                    change={(v) => setScores({ ...scores, [selected]: { ...score, [key]: v } })}
                  />
                ))}
              </div>
              {!validCohort(score) && (
                <p role="alert">
                  Check the counts. Activated and paid stores need signups. Retained stores must be both
                  active and paid.
                </p>
              )}
              <button className="sdlink" onClick={() => setScores({ ...scores, [selected]: undefined })}>
                Clear this scenario
              </button>
              <div className="sdnote">
                Compare equal budgets over the same 30 days. Count one verified merchant per shop. The winner
                has the most retained paying shops within the cost ceiling. Break ties on contribution after
                costs.
              </div>
            </div>
          </>
        )}
        {page === 3 && (
          <>
            <div className="sdintro">
              <h2>Before the first invitation</h2>
              <p>
                Each agent needs fresh evidence. These are proposed checks. Completing this review cannot
                authorize a send or purchase.
              </p>
            </div>
            <section className="sdcard sdcontent">
              {gates.map(([team, title, proof], i) => (
                <div className="sdgate" key={team}>
                  <small>
                    0{i + 1} &nbsp; {team}
                  </small>
                  <div>
                    <b>{title}</b>
                    <p>{proof}</p>
                  </div>
                </div>
              ))}
            </section>
          </>
        )}
        <footer>
          Agent proposals · USD · Drafts are saved in this browser. No emails, posts or payments are sent.
        </footer>
      </div>
    </main>
  );
}
