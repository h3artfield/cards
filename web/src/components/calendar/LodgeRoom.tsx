"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { createLodge } from "./lodge-scene";

type Posting = { title: string; date: string; time: string; action: string };

export function LodgeRoom({
  calendar,
  events,
  nightly,
  onSelect,
  paused,
}: {
  calendar?: ReactNode;
  paused: boolean;
  events: Posting[];
  nightly: { label: string; title: string; detail: string; onClick?: () => void };
  onSelect: (index: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const foreground = useRef<HTMLCanvasElement>(null);
  const room = useRef<ReturnType<typeof createLodge> | null>(null);

  const target = useRef(-1);
  function select(index: number) {
    target.current = index;
    room.current?.select(index);
  }
  const calendarOpen = Boolean(calendar);
  const calendarRef = useRef(calendarOpen);
  useEffect(() => {
    calendarRef.current = calendarOpen;
    if (calendarOpen) target.current = -1;
    room.current?.showCalendar(calendarOpen);
  }, [calendarOpen]);

  const pauseRef = useRef(paused);
  useEffect(() => {
    pauseRef.current = paused;
    room.current?.pause(paused);
  }, [paused]);

  useEffect(() => {
    const element = canvas.current!;
    let cancelled = false;
    const controller = new AbortController();
    const context = element.getContext("webgl2", { antialias: true, alpha: false });
    if (!context) return;
    const images = ["/quest-board/lodge-board.webp", "/war-table/assets/wood_diff.jpg"].map((src) => {
      const image = new Image();
      image.src = src;
      return image;
    });
    function release() {
      cancelled = true;
      controller.abort();
      room.current?.dispose();
      room.current = null;
      element.hidden = true;
      element.parentElement?.removeAttribute("data-rendered");
    }
    element.addEventListener("webglcontextlost", release);
    import("./lodge-scene")
      .then(async ({ createLodge, loadModels }) => {
        if (cancelled) return;
        const [models] = await Promise.all([
          loadModels(controller.signal),
          ...images.map((image) => image.decode()),
        ]);
        if (cancelled || context.isContextLost()) return;
        element.hidden = false;
        room.current = createLodge(element, images, models, foreground.current);
        room.current.showCalendar(calendarRef.current);
        room.current.pause(pauseRef.current);
        room.current.select(target.current);
      })
      .catch((error) => {
        if (!cancelled) {
          console.warn("Lodge scene unavailable", error);
          release();
        }
      });
    return () => {
      element.removeEventListener("webglcontextlost", release);
      release();
    };
  }, []);

  return (
    <header className="lodge-room">
      <h1 className="sr-only">Lodge Board</h1>
      <canvas ref={canvas} aria-hidden="true" />
      {calendar ?? (
        <>
          {events.map((event, i) => (
            <button
              key={i}
              type="button"
              className="lodge-posting"
              style={{ left: ["29.8%", "47.3%", "64.9%"][i] }}
              onPointerEnter={() => select(i)}
              onPointerLeave={() => select(-1)}
              onFocus={() => select(i)}
              onBlur={() => select(-1)}
              onClick={() => {
                room.current?.activate(i);
                onSelect(i);
              }}
            >
              <span aria-hidden="true">{["✦", "♜", "❧"][i]}</span>
              <strong data-long={event.title.length > 32 || undefined}>{event.title}</strong>
              <time>
                {event.date}
                <br />
                {event.time}
              </time>
              <em>{event.action}</em>
            </button>
          ))}
          <button
            type="button"
            className="lodge-night"
            disabled={!nightly.onClick}
            onPointerEnter={() => nightly.onClick && select(3)}
            onPointerLeave={() => select(-1)}
            onFocus={() => select(3)}
            onBlur={() => select(-1)}
            onClick={() => {
              room.current?.activate(3);
              nightly.onClick?.();
            }}
          >
            <span aria-hidden="true" className="night-spark">
              ✦
            </span>
            <span className="night-label">{nightly.label}</span>
            <strong data-long={nightly.title.length > 36 || undefined}>{nightly.title}</strong>
            {nightly.detail && <small>{nightly.detail}</small>}
          </button>
        </>
      )}
      <canvas ref={foreground} className="qb-fairy-layer" hidden={!calendarOpen} aria-hidden="true" />
    </header>
  );
}
