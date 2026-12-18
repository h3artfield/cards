"use client";
import { useEffect, useRef, useState } from "react";

// Browser state contains an opaque entry id. Keep the actual deck views in this mounted session.
export function useWorkshopHistory<T>(key: string, value: T, label: string, restore: (state: T) => void) {
  type Step = { key: string; value: T; label: string; id: string };
  const stack = useRef<Step[]>([]);
  const cursor = useRef(-1);
  const [backTo, show] = useState("");
  useEffect(() => {
    const position = cursor.current;
    const list = stack.current;
    const current = list[position];
    if (current?.key === key) current.value = value;
    else {
      const next = { key, value, label, id: crypto.randomUUID() };
      if (!current) {
        list.push(next);
        cursor.current = 0;
      } else {
        const state = { ...history.state };
        // Next patches pushState and supplies its own router keys on external entries.
        delete state.__NA;
        delete state.__PRIVATE_NEXTJS_INTERNALS_TREE;
        history.replaceState({ ...state, professorView: current.id }, "");
        history.pushState({ ...state, professorView: next.id }, "");
        list.splice(position + 1, Infinity, next);
        cursor.current++;
        show(current.label);
      }
    }
    function pop(e: PopStateEvent) {
      const i = list.findIndex((s) => s.id === e.state?.professorView);
      if (i < 0) return;
      cursor.current = i;
      show(list[i - 1]?.label ?? "");
      restore(list[i].value);
    }
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, [key, value, label, restore]);
  return backTo;
}
