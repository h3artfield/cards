import type { CSSProperties } from "react";
import "./bracket-stamp.css";
const points = Array.from({ length: 48 }, (_, i) => {
  const a = (i * Math.PI) / 24,
    r = i % 2 ? 44 : 48;
  return [50 + r * Math.cos(a), 50 + r * Math.sin(a)].map((n) => n.toFixed(2)).join(",");
}).join(" ");
export function BracketStamp({ value, reveal = false }: { value: number; reveal?: boolean }) {
  return (
    <span className="br-medal" data-reveal={reveal} role="img" aria-label={"Bracket " + value + " checked"}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <polygon points={points} fill="#102628" stroke="#edc677" strokeWidth="2" />
        <circle cx="50" cy="50" r="39" fill="#183537" stroke="#b98f53" strokeWidth="1.2" />
        <circle cx="50" cy="50" r="36" fill="none" stroke="#efd597" strokeWidth="1" strokeDasharray="1 3" />
        {[1, -1].map((dir) => (
          <g key={dir} transform={dir === 1 ? undefined : "translate(100 0) scale(-1 1)"} fill="#e7bf78">
            <path d="M44 77Q18 68 24 39Q21 66 44 77" />
            {[0, 1, 2, 3, 4].map((i) => (
              <path
                key={i}
                transform={"rotate(" + -i * 17 + " 50 50)"}
                d="M24 48Q18 43 22 37Q26 41 24 48M24 49Q25 42 30 41Q29 46 24 49"
              />
            ))}
          </g>
        ))}
        <path d="M50 16L52.4 22.6 59 25 52.4 27.4 50 34 47.6 27.4 41 25 47.6 22.6Z" fill="#ffe1a0" />
        <path d="m44 75 4 4 8-9" fill="none" stroke="#b1f5cf" strokeWidth="3.5" strokeLinecap="round" />
        <text
          x="50"
          y="51"
          fill="#fff0bd"
          textAnchor="middle"
          dominantBaseline="central"
          style={{ font: "bold 43px Georgia,serif", fontVariantNumeric: "lining-nums" }}
        >
          {value}
        </text>
      </svg>
      {reveal &&
        Array.from({ length: 14 }, (_, i) => {
          const a = (i * 2 * Math.PI) / 14;
          return (
            <i
              key={i}
              aria-hidden="true"
              style={
                {
                  "--dx": (Math.cos(a) * (i % 2 ? 66 : 88)).toFixed(2) + "%",
                  "--dy": (Math.sin(a) * (i % 2 ? 66 : 78)).toFixed(2) + "%",
                  "--delay": 280 + ((i * 97) % 570) + "ms",
                  "--size": 6 + (i % 4) * 2 + "px",
                } as CSSProperties
              }
            />
          );
        })}
    </span>
  );
}
export function Qualification({ value, match }: { value: number; match?: boolean }) {
  return (
    <div className="br-reveal" role="status">
      <BracketStamp value={value} reveal />
      <div>
        <strong>Deck qualifies for bracket {value}</strong>
        <small>{match ? "Matches this event’s bracket" : "Professor check · Saved deck"}</small>
      </div>
    </div>
  );
}
