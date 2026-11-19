import assert from "node:assert/strict";
import { getFlyerFromEvents, type FlyerOrientation } from "./flyer-orientation";
import type { StoreEvent, StoreEventFlyer } from "./types";

function flyer(partial: Partial<StoreEventFlyer> & Pick<StoreEventFlyer, "imageUrl" | "updatedAt">): StoreEventFlyer {
  return { prompt: "p", eventInfo: "e", createdAt: partial.updatedAt, ...partial };
}

function event(partial: Partial<StoreEvent> & Pick<StoreEvent, "id">): StoreEvent {
  return {
    storeId: "s",
    title: "FNM",
    category: "commander",
    startAt: "2026-11-13T17:00:00.000Z",
    endAt: "2026-11-14T04:00:00.000Z",
    published: true,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    seriesId: "calee-series-1",
    ...partial,
  };
}

const orientation: FlyerOrientation = "portrait";
const first = event({ id: "calee-1-2026-11-13" });
const later = event({
  id: "calee-1-2026-11-20",
  startAt: "2026-11-20T17:00:00.000Z",
  endAt: "2026-11-21T04:00:00.000Z",
  flyers: { portrait: flyer({ imageUrl: "https://img.example/nov20.png", updatedAt: "2026-11-19T10:00:00.000Z" }) },
});

assert.equal(getFlyerFromEvents([first], orientation), undefined);
const found = getFlyerFromEvents([first, later], orientation);
assert.equal(found?.event.id, "calee-1-2026-11-20");
assert.equal(found?.flyer.imageUrl, "https://img.example/nov20.png");

console.log("flyer-from-events.selftest: ok");
