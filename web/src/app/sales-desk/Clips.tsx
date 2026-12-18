import { useEffect, useState, useRef } from "react";

export const footage = [
  {
    title: "Collection & decks",
    agent: "Beacon",
    slug: "collection",
    version: "v8",
    duration: 20,
    hook: "Can a player see what’s missing from a deck?",
    brief:
      "0–7s · Binder and card entry. 8–10s · Collection value. 11–16s · Compare deck completion and open a missing card list.",
    next: "Pair with a partner demo. Ask the owner to try one sample deck. Keep player collections private.",
  },
  {
    title: "Sell to the shop",
    agent: "Atlas",
    slug: "sell",
    version: "v10",
    duration: 15,
    hook: "What could your shop know before drop-off?",
    brief:
      "0–4s · Select cards. 5–7s · Compare cash and credit as condition changes. 8–12s · Choose a day and see the request number.",
    next: "Offer a sample buyback. Verify current rates and timing before using any price or speed claim.",
  },
  {
    title: "Pickup handoff",
    agent: "Scout",
    hook: "Two orders share a card. Which copy goes where?",
    brief:
      "0–4s · Show two practice orders. 4–12s · Open each phone list and compare the second card. 12–18s · Check the shelf and close one order.",
    next: "Capture first. Verify the second order stays open. Invite the owner to try switching orders.",
  },
  {
    title: "Inventory & shelves",
    agent: "Reel",
    hook: "Can the next clerk find a card you just moved?",
    brief:
      "0–5s · Scan a practice card. 5–12s · Confirm the printing and assign a shelf. 12–18s · Move it and look it up again.",
    next: "Verify the new location on a second session. Offer a single-bin trial.",
  },
  {
    title: "Professor",
    agent: "Beacon",
    hook: "Which cards in this deck can the shop supply?",
    brief:
      "0–5s · Start a sample Professor request. 5–14s · Show the resulting list. 14–20s · Compare one available card with one unavailable printing.",
    next: "Verify held stock is excluded before filming. Invite the owner to test a sample list.",
  },
  {
    title: "Events & signup",
    agent: "Scout",
    hook: "Can players reserve a seat from their phone?",
    brief:
      "0–5s · Open a sample event. 5–12s · Show date, capacity and registration. 12–18s · Check the practice roster.",
    next: "Use fictitious attendees in a test shop. Offer to walk through one weekly event.",
  },
  {
    title: "Guided setup",
    agent: "Reel",
    hook: "Where does a new owner start?",
    brief:
      "0–5s · Open shop setup. 5–12s · Review the customer link. 12–18s · Ask the assistant how to verify it and recheck progress.",
    next: "Hide contact details and credentials. Invite the owner to explore setup in a practice shop.",
  },
];
export const library = footage.map((item) => ({
  ...item,
  files: item.slug
    ? ["landscape", "portrait"].flatMap((shape) => [
        "game-lodge-" + item.slug + "-" + shape + "-" + item.version + ".mp4",
        "merchant-" + item.slug + "-" + shape + ".mp4",
      ])
    : [],
}));

export function Clips({ base }: { base?: string }) {
  const [index, choose] = useState(1),
    [portrait, rotate] = useState(false),
    [merchant, cut] = useState(true),
    [files, attach] = useState<File[]>([]);
  const item = library[index],
    name = item.files[(portrait ? 2 : 0) + (merchant ? 1 : 0)];
  const file = files.find((f) => f.name === name);
  const link = useRef<HTMLAnchorElement>(null),
    video = useRef<HTMLVideoElement>(null);
  const url = base && name ? base + name : undefined;
  useEffect(() => {
    if (!file || url || !link.current || !video.current) return;
    const blob = URL.createObjectURL(file);
    link.current.href = video.current.src = blob;
    return () => URL.revokeObjectURL(blob);
  }, [file, url]);
  return (
    <div className="sdclips">
      <div className="sdcard sdcontent">
        <small>Video library</small>
        <h2>2 of 7 topics filmed</h2>
        <p>Four originals · Four owner drafts</p>
        {library.map((clip, i) => (
          <button type="button" key={clip.title} aria-pressed={index === i} onClick={() => choose(i)}>
            <strong>{clip.title}</strong>
            <span>{clip.slug ? "View cuts" : i === 2 ? "Film next" : "Brief"}</span>
          </button>
        ))}
      </div>
      <article className="sdcard sdcontent">
        <small>
          {item.agent} · {item.slug ? "Available for editing" : "Capture brief"}
        </small>
        <h2>{item.hook}</h2>
        {name && (
          <>
            <div className="sdformats">
              {["Owner draft", "Original", "Landscape", "Portrait"].map((t, i) => (
                <button
                  key={t}
                  aria-pressed={[merchant, !merchant, !portrait, portrait][i]}
                  onClick={() => (i < 2 ? cut(!i) : rotate(i === 3))}
                >
                  {t}
                </button>
              ))}
            </div>
            {url || file ? (
              <video
                ref={video}
                key={url}
                controls
                muted
                playsInline
                preload="metadata"
                src={url}
                aria-label={item.title}
              />
            ) : (
              <label>
                Open local MP4s for preview. Files stay on this device.
                <input
                  type="file"
                  multiple
                  accept="video/mp4"
                  onChange={(e) => attach(Array.from(e.target.files || []))}
                />
              </label>
            )}
            <p>
              {url || file ? (
                <a ref={link} href={url} download={name}>
                  {name} ↓
                </a>
              ) : (
                name
              )}
            </p>
            <p>
              {merchant
                ? "Silent edit · Confirm a working demo link before publishing."
                : "Original · " + item.duration + "s · Ends at The Game Lodge’s player site."}
            </p>
          </>
        )}
        <h3>{name ? "Original footage" : "Shot list"}</h3>
        <p>{item.brief}</p>
        <h3>Agent’s next move</h3>
        <p>{item.next}</p>
      </article>
    </div>
  );
}
