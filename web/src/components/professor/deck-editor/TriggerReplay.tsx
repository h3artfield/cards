"use client";
import { useEffect, useState } from "react";
const frames = [
  { n: 10, who: "Brago", outcome: "8 → −2 life", message: "The first token finishes Brago before blockers." },
  {
    n: 11,
    who: "Wayward Swordtooth",
    outcome: "Creature lost",
    message: "Eleven damage goes to a creature. It does not reduce a player’s life total.",
  },
  {
    n: 12,
    who: "Azusa",
    outcome: "22 → 10 life",
    message: "The next Dragon enters and targets Azusa’s player.",
  },
  {
    n: 13,
    who: "Azusa",
    outcome: "10 → −3 life",
    message: "The fourth token finishes the second opponent. The table took 35 damage across three hits.",
  },
];
export function TriggerReplay() {
  const [frame, step] = useState(0),
    [running, play] = useState(false);
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => {
      if (frame === 3) play(false);
      else step(frame + 1);
    }, 2300);
    return () => clearTimeout(timer);
  }, [running, frame]);
  const current = frames[frame];
  return (
    <section className="pw-trace">
      <div className="pw-row">
        <small>Forge log · four players · game 2</small>
        <button
          onClick={() => {
            if (frame === 3 && !running) step(0);
            play(!running);
          }}
        >
          {running ? "Pause hits" : "▶ Replay hits"}
        </button>
      </div>
      <div className="pw-strikes">
        {frames.map((x, i) => (
          <button
            key={i}
            aria-label={"Hit " + (i + 1) + " for " + x.n}
            aria-pressed={i === frame}
            onClick={() => {
              play(false);
              step(i);
            }}
          >
            <strong>{x.n}</strong>
            <span>{i === 1 ? "Creature" : "Player"}</span>
          </button>
        ))}
      </div>
      <div key={frame} aria-live="polite" className="pw-impact">
        <strong>
          {current.who} · {current.outcome}
        </strong>
        <p>{current.message}</p>
      </div>
    </section>
  );
}
