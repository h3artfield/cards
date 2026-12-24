"use client";
import type {ClosePlan} from "@/lib/deck-synthesis/professor-close-check";
import { ClosingNotes, ClosingReplay } from "./PilotNotes";
import { TrainingMatch } from "./TrainingTable";
import { accessReport } from "@/lib/semantic-visualization/access";
import { useMemo, useState } from "react";
import { finish, matchup, lanes } from "@/lib/professor-deck-editor/matchup";
import type { Piece, Plan } from "@/lib/professor-deck-editor/workshop";
export function PodReport({ cards, pin, close,plans=[],stage,request="" }: { close?:ClosePlan; request?:string;plans?:Plan[];stage?:(p:Plan)=>void;cards: Piece[]; pin: (n: string) => void }) {
  const [lane, setLane] = useState<(typeof lanes)[number]>(()=>/graveyard|reanimat/i.test(request)?"Graveyard":/combo|storm/i.test(request)?"Combo":/dragons?|flyers|flying|angels/i.test(request)?"Air force":/tokens|swarm|aggro|goblin/i.test(request)?"Swarm":"Sweepers");
  const [turn, setTurn] = useState(4),
    [seats, table] = useState(4),
    [life, setLife] = useState(40);
  const r = matchup(cards, lane, turn);
  const change=plans.find(p=>p.out&&p.out.quantity===1&&!p.out.land&&matchup([p.add],lane,turn).num>0&&!r.hits.some(c=>c.key===p.out?.key));
  const stress = useMemo(() => {
    const before = accessReport(cards, r.n),
      after = accessReport(
        cards.filter((c) => !c.isCommander),
        r.n,
      );
    const rows = before.map((x) => ({ ...x, without: after.find((y) => y.signal === x.signal)?.ten ?? 0 }));
    return rows.sort((a, b) => b.ten - b.without - (a.ten - a.without)).slice(0, 4);
  }, [cards, r.n]);
  const wins = finish(cards, life, seats - 1);
  return (
    <section className="pw-pod">
      <small>Matchup lab · {seats} players</small>
      <h3>What can stop your plan?</h3>
      <div className="pw-row">
        {lanes.map((l) => (
          <button key={l} aria-pressed={lane === l} onClick={() => setLane(l)}>
            {l}
          </button>
        ))}
      </div>
      <label>
        Be ready by turn {turn}
        <input
          aria-label="Threat turn"
          type="range"
          min="2"
          max="8"
          value={turn}
          onChange={(e) => setTurn(+e.target.value)}
        />
      </label>
      <TrainingMatch cards={cards}/>
      <h4>{r.title}</h4>
      <div className="pw-odds">
        {[
          [r.prob, "See one"],
          [r.second, "See two"],
          [r.plus, "See one after +1 slot"],
        ].map(([value, label]) => (
          <div key={label}>
            <strong>{value == null ? "—" : value + "%"}</strong>
            <span>{label}</span>
            <meter min="0" max="100" value={Number(value ?? 0)} aria-label={String(label)} />
          </div>
        ))}
      </div>
      <p>
        {r.num} possible {r.num===1?"answer":"answers"} with printed mana value up to {turn} in {r.n} cards. {r.tip}
      </p>
      <div className="pw-row">
        {r.hits.slice(0, 12).map((c) => (
          <button key={c.key} onClick={() => pin(c.name)}>
            {c.name} ↗
          </button>
        ))}
      </div>
      {!!r.restricted.length && (
        <p>
          Conditional options excluded from these odds · {r.restricted.map((c) => c.name).join(", ")}. Check
          color, target and payment restrictions.
        </p>
      )}
      <small>
        Before mulligans and extra draws. This measures seeing cards, not casting them. Read each target and
        cost. A zero can mean the text filter missed a line.
      </small>
      {!!stress.length && (
        <article>
          <h4>What if your commander is removed?</h4>
          <p>
            Chance to see two different pieces by card ten. Compare with command-zone access and without it.
          </p>
          {stress.map((row) => (
            <div className="pw-loss" key={row.signal}>
              <span>{row.signal}</span>
              <b>
                {row.ten}% → {row.without}%
              </b>
              <div>
                <i style={{ width: row.ten + "%" }} />
                <i style={{ width: row.without + "%" }} />
              </div>
            </div>
          ))}
          {stress[0].without < stress[0].ten ? (
            <p>
              Check your backup for {stress[0].signal}. You lose{" "}
              {(stress[0].ten - stress[0].without).toFixed(1)} points of access if the commander stays off the
              board.
            </p>
          ) : (
            <p>
              These pairs can form independently of your commander. Test whether the payoff still matters.
            </p>
          )}
        </article>
      )}
      {change&&stage&&<article><h4>Try one change against {lane.toLowerCase()}</h4><p>{change.out!.name} → {change.add.name} · estimated access {r.prob}% → {r.plus}%. {change.reason}</p><button className="pw-primary" onClick={()=>stage(change)}>Preview this swap</button></article>}
      <h3>How do you close?</h3>
      <div className="pw-row">
        <label>
          Players{" "}
          <select value={seats} onChange={(e) => table(+e.target.value)}>
            {[3, 4, 5, 6].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          Life per opponent{" "}
          <select value={life} onChange={(e) => setLife(+e.target.value)}>
            {[5, 10, 15, 20, 25, 30, 35, 40, 50, 60].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      {close&&seats===4&&<ClosingReplay key={JSON.stringify(close)} plan={close} cards={cards} pin={pin} life={life}/>}
      <ClosingNotes cards={cards} seats={seats} pin={pin} hasLine={wins.length>0||!!close&&seats===4}/>
      {wins.length ? (
        wins.map((w) => (
          <article key={w.title}>
            <h4>{w.title}</h4>
            <p>{w.text}</p>
            <div className="pw-row">
              {w.pieces.map((n) => (
                <button key={n} onClick={() => pin(n)}>
                  {n} ↗
                </button>
              ))}
            </div>
          </article>
        ))
      ) : null}
    </section>
  );
}
