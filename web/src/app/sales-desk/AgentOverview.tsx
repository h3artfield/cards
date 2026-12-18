import { useState } from "react";
import type { Conversion } from "@/lib/sales-campaign";
import type { Plan } from "./plans";
import { prepare, reserve, variations, work, type Batch } from "./operations";
import { countInput } from "./economics";
const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 });
export type DeskState = { limit: number; queue: Batch[]; history: string[] };
export function Operations({
  plans,
  results,
  i,
  select,
  state,
  save,
  quote,
  open,
}: {
  plans: Plan[];
  results: Conversion[];
  i: number;
  select: (i: number) => void;
  state: DeskState;
  save: (s: DeskState) => void;
  quote: number;
  open: (n: number) => void;
}) {
  const [v, variant] = useState(0),
    [note, tell] = useState(""),
    [stage, filter] = useState("All");
  const { queue, limit, history } = state;
  const held = queue.reduce((sum, p) => sum + (p.cap ?? 0), 0);
  const plan = plans[i],
    packet = prepare(plan, i, v, limit, quote);
  const room = limit - held + (queue.find((p) => p.agent === plan.name)?.cap ?? 0);
  function record(q: Batch[], action: string) {
    save({
      limit,
      queue: q,
      history: [new Date().toLocaleString() + " · " + action, ...history].slice(0, 15),
    });
    tell(action);
  }
  const counts = plans
    .map((p, index) => {
      const rows = results.filter((r) => r.agent === p.name.toLowerCase());
      return {
        p,
        index,
        starts: rows.length,
        trial: rows.filter((r) => r.stage === "Trial").length,
        active: rows.filter((r) => r.stage === "Active").length,
      };
    })
    .sort((a, b) => b.active - a.active || b.trial - a.trial || b.starts - a.starts);
  const visible = results.filter((r) => stage === "All" || r.stage === stage);
  return (
    <div className="op">
      <section className="opbank">
        <div>
          <small>Shared pilot budget · USD</small>
          <label>
            ${" "}
            <input
              aria-label="Planning limit"
              type="number"
              min="0"
              step=".01"
              value={limit || ""}
              placeholder="0"
              onChange={(e) => save({ ...state, limit: countInput(e.target.value) })}
            />
          </label>
        </div>
        <div>
          <small>Requested · {queue.length} of 5</small>
          <strong>{usd(held)}</strong>
          <progress max={limit || 1} value={held} />
        </div>
        <div>
          <small>{limit < held ? "Over limit" : "Remaining"}</small>
          <strong>{usd(Math.abs(limit - held))}</strong>
          <span>Planning only · $0 authorized</span>
        </div>
        <div>
          <small>Tagged signups</small>
          <strong>{results.length}</strong>
          <span>{results.filter((r) => r.stage === "Active").length} active subscriptions</span>
        </div>
      </section>
      <div className="opgrid">
        <div>
          <section className="sdcard opboard">
            <h2>Agent standings</h2>
            <p>Ranked by active subscriptions, then trials and starts.</p>
            <div className="oprow ophead">
              <span>Agent / channel</span>
              <span>Start</span>
              <span>Trial</span>
              <span>Active</span>
              <span>Pilot</span>
            </div>
            {counts.map(({ p, index, starts, trial, active }) => (
              <button
                key={p.name}
                className={"oprow sd" + index}
                aria-pressed={index === i}
                onClick={() => {
                  select(index);
                  tell("");
                }}
              >
                <span className="opagent">
                  <b>{p.name.slice(0, 2).toUpperCase()}</b>
                  <span>
                    <strong>{p.name}</strong>
                    <em>{p.channel}</em>
                  </span>
                </span>
                <span>{starts}</span>
                <span>{trial}</span>
                <span>{active}</span>
                <span>
                  {p.budget === null && !quote
                    ? "Quote"
                    : usd(p.agentCap + (p.budget === null ? quote : p.initialMedia))}
                  <em>{queue.some((r) => r.agent === p.name) ? "Queued" : "Proposed"}</em>
                </span>
              </button>
            ))}
          </section>
          <section className="sdcard opboard">
            <h2>Store pipeline</h2>
            <div className="opfilters">
              {["All", "Started", "Trial", "Active", "Attention"].map((s) => (
                <button key={s} aria-pressed={s === stage} onClick={() => filter(s)}>
                  {s}
                </button>
              ))}
            </div>
            {!visible.length ? (
              <p>
                {results.length
                  ? "No matches in this stage."
                  : "No tagged signups yet. Finish the sample pickup to see how each campaign reaches signup."}
              </p>
            ) : (
              visible.map((r, n) => (
                <div className="opline" key={n}>
                  <b>{r.shop}</b>
                  <span>
                    {r.agent} · {r.variant.toUpperCase()}
                  </span>
                  <span>{r.stage}</span>
                </div>
              ))
            )}
            <p className="opcaption">
              One row per shop. Campaign tags indicate the signup source. Active status comes from billing and
              does not establish revenue or retention.
            </p>
          </section>
          <section className="sdcard opboard">
            <h2>Review queue</h2>
            {!queue.length && (
              <p>Choose an agent and an opening, then prepare a request against your limit.</p>
            )}
            {queue.map((p) => (
              <details key={p.code}>
                <summary>
                  {p.agent} · {p.code.slice(-1).toUpperCase()} · {usd(p.cap ?? 0)}
                </summary>
                <p>{p.text}</p>
                <p>{p.deliverable}</p>
                <button
                  className="sdlink"
                  onClick={() =>
                    record(
                      queue.filter((t) => t !== p),
                      "Released " + p.agent + " request",
                    )
                  }
                >
                  Release request
                </button>
              </details>
            ))}
            {held > limit && <p role="alert">Requests exceed your limit. Release a request before review.</p>}
            {!!history.length && (
              <details>
                <summary>Activity · {history.length}</summary>
                {history.map((h, j) => (
                  <p key={j}>{h}</p>
                ))}
              </details>
            )}
          </section>
        </div>
        <section className="sdcard opbrief">
          <div className="opdark">
            <small>{plan.name} / Pickup pilot</small>
            <h2>{work[i][0]}</h2>
            <p>{work[i][1]}</p>
            <button onClick={() => open(0)}>Full agent plan ↗</button>
          </div>
          <div className="opbody">
            <small>Choose an opening</small>
            <div className="opfilters">
              {variations.map((t, j) => (
                <button
                  key={t.angle}
                  onClick={() => {
                    variant(j);
                    tell("");
                  }}
                  aria-pressed={v === j}
                >
                  {["A", "B", "C"][j]} · {t.angle}
                </button>
              ))}
            </div>
            <blockquote>{packet.text.split(" /try-pickup")[0]}</blockquote>
            <a href={packet.link} target="_blank" rel="noreferrer">
              Test tagged demo ↗
            </a>
            <details>
              <summary>
                {packet.checks.filter((c) => c.passed).length}/4 sample checks · inspect evidence
              </summary>
              {packet.checks.map((c) => (
                <p key={c.action}>
                  {c.passed ? "Pass" : "Fail"} · {c.action} · {c.result.join(", ") || "empty"}
                </p>
              ))}
            </details>
            <h3>Agent deliverable</h3>
            <p>{packet.deliverable}</p>
            <h3>Stop rule</h3>
            <p>{packet.stop}</p>
            <div className="opline">
              <span>Agent cap</span>
              <b>{usd(plan.agentCap)}</b>
            </div>
            <div className="opline">
              <span>Placement</span>
              {packet.cap === null ? (
                <button className="sdlink" onClick={() => open(1)}>
                  Enter quote →
                </button>
              ) : (
                <b>{usd(packet.cap - plan.agentCap)}</b>
              )}
            </div>
            <button
              className="sdaction"
              disabled={packet.blocked !== "Ready for review" || (packet.cap ?? 0) > room}
              onClick={() => {
                const next = reserve(queue, packet, limit);
                if (next !== queue) record(next, "Queued " + packet.code + " for internal review");
              }}
            >
              {packet.cap === null
                ? "Quote required"
                : !packet.checks.every((c) => c.passed)
                  ? "Demo blocked"
                  : packet.cap > room
                    ? "Needs " + usd(packet.cap - room) + " more capacity"
                    : (queue.some((p) => p.agent === plan.name) ? "Update" : "Queue") +
                      " request · " +
                      usd(packet.cap)}
            </button>
            <p role="status" className="opcaption">
              {note || "Internal review only. No wallet, publication or contact."}
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
