"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

export type DeckOutlineKindV1 =
  | "user"
  | "professor"
  | "game_changer"
  | "owned"
  | "buy_here"
  | "core";

export type DeckSpotlightModeV1 = DeckOutlineKindV1 | null;

const OUTLINE_CLASS: Record<DeckOutlineKindV1, string> = {
  user: "deck-card-face--user",
  professor: "deck-card-face--professor",
  game_changer: "deck-card-face--changer",
  owned: "deck-card-face--owned",
  buy_here: "deck-card-face--stock",
  core: "deck-card-face--core",
};

/** When several outlines are on, the shop and binder colors win over a letter. */
const OUTLINE_PRIORITY: readonly DeckOutlineKindV1[] = [
  "buy_here",
  "owned",
  "game_changer",
  "core",
  "user",
  "professor",
];

export type DeckOutlineKeysV1 = Record<DeckOutlineKindV1, ReadonlySet<string>>;

type DeckSpotlightStateV1 = {
  spotlight: DeckSpotlightModeV1;
  outlines: ReadonlySet<DeckOutlineKindV1>;
  keys: DeckOutlineKeysV1;
};

type DeckSpotlightApiV1 = {
  setSpotlight: (mode: DeckSpotlightModeV1) => void;
  toggleOutline: (kind: DeckOutlineKindV1) => void;
  setKeys: (keys: DeckOutlineKeysV1) => void;
};

function emptyKeys(): DeckOutlineKeysV1 {
  return {
    user: new Set(),
    professor: new Set(),
    game_changer: new Set(),
    owned: new Set(),
    buy_here: new Set(),
    core: new Set(),
  };
}

const StateContext = createContext<DeckSpotlightStateV1 | null>(null);
const ApiContext = createContext<DeckSpotlightApiV1 | null>(null);

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}

export function DeckSpotlightProvider({ children }: { children: ReactNode }) {
  const [spotlight, setSpotlight] = useState<DeckSpotlightModeV1>(null);
  const [outlines, setOutlines] = useState<ReadonlySet<DeckOutlineKindV1>>(() => new Set());
  const [keys, setKeyState] = useState<DeckOutlineKeysV1>(emptyKeys);

  const setKeys = useCallback((next: DeckOutlineKeysV1) => {
    setKeyState((prev) => {
      const kinds = Object.keys(next) as DeckOutlineKindV1[];
      if (kinds.every((kind) => sameSet(prev[kind], next[kind]))) return prev;
      return next;
    });
  }, []);

  const toggleOutline = useCallback((kind: DeckOutlineKindV1) => {
    setOutlines((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  }, []);

  const api = useMemo(
    () => ({ setSpotlight, toggleOutline, setKeys }),
    [setKeys, toggleOutline],
  );
  const state = useMemo(
    () => ({ spotlight, outlines, keys }),
    [spotlight, outlines, keys],
  );

  return (
    <ApiContext.Provider value={api}>
      <StateContext.Provider value={state}>{children}</StateContext.Provider>
    </ApiContext.Provider>
  );
}

export function useDeckSpotlightApi(): DeckSpotlightApiV1 | null {
  return useContext(ApiContext);
}

export function useDeckSpotlightState(): DeckSpotlightStateV1 | null {
  return useContext(StateContext);
}

/** Highlight, the outline a legend click turned on, and whether Add all to cart flies this card. */
export function useDeckCardChrome(cardKey: string): {
  outlineClass: string;
  spotClass: string;
  fly: boolean;
} {
  const spot = useDeckSpotlightState();
  const mode = spot?.spotlight ?? null;
  const lit = mode != null && (spot?.keys[mode].has(cardKey) ?? false);
  let outlineClass = "";
  if (spot) {
    for (const kind of OUTLINE_PRIORITY) {
      if (spot.outlines.has(kind) && spot.keys[kind].has(cardKey)) {
        outlineClass = OUTLINE_CLASS[kind];
        break;
      }
    }
  }
  return {
    outlineClass,
    spotClass: mode == null ? "" : lit ? "deck-card-spot" : "deck-card-dim",
    fly: spot?.keys.buy_here.has(cardKey) ?? false,
  };
}

/** True when this panel is already inside a spotlight provider. */
export function useHasDeckSpotlight(): boolean {
  return useContext(ApiContext) != null;
}

/**
 * Copies of the in-stock cards fly to the cart button, then disappear.
 * Cards that are not on screen have nothing to fly.
 */
export function flyDeckCardsToCart(): Promise<void> {
  if (typeof document === "undefined") return Promise.resolve();
  const cart = document.querySelector(".deck-toolbar-cart");
  const nodes = document.querySelectorAll<HTMLElement>("[data-deck-fly]");
  if (!cart || nodes.length === 0) return Promise.resolve();
  const cartRect = cart.getBoundingClientRect();
  const flies: HTMLElement[] = [];
  nodes.forEach((node) => {
    const rect = node.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const fly = document.createElement("div");
    fly.className = "deck-fly-card";
    const img = node.querySelector("img");
    if (img instanceof HTMLImageElement && img.src) {
      const image = document.createElement("img");
      image.src = img.src;
      image.alt = "";
      fly.appendChild(image);
    } else {
      fly.textContent = node.getAttribute("data-deck-fly") ?? "";
    }
    const width = Math.min(rect.width, 96);
    const height = Math.max(28, Math.min(rect.height, 134));
    fly.style.left = `${rect.left}px`;
    fly.style.top = `${rect.top}px`;
    fly.style.width = `${width}px`;
    fly.style.height = `${height}px`;
    document.body.appendChild(fly);
    flies.push(fly);
    const dx = cartRect.left + cartRect.width / 2 - rect.left - width / 2;
    const dy = cartRect.top + cartRect.height / 2 - rect.top - height / 2;
    requestAnimationFrame(() => {
      fly.style.transform = `translate(${dx}px, ${dy}px) scale(0.15)`;
      fly.style.opacity = "0.15";
    });
  });
  return new Promise((resolve) => {
    window.setTimeout(() => {
      for (const fly of flies) fly.remove();
      resolve();
    }, 560);
  });
}
