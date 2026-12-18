"use client";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useEmbedViewport } from "@/lib/store-inventory/singles-embed-bridge";
import "./oracle-explain.css";

type Identity = { slug: string; name: string; oracleId?: string | null };
type Lesson = { name: string; oracleText: string; reply: string; mode: "model" | "local" };
const Reader = createContext<((card: Identity) => void) | null>(null);

// Keep the lesson alive even if a transient commander preview disappears.
export function OracleReader({ children }: { children: ReactNode }) {
  const [active, open] = useState<Identity>();
  return (
    <Reader.Provider value={open}>
      {children}
      {active && <Reading {...active} close={() => open(undefined)} />}
    </Reader.Provider>
  );
}

export function OracleExplain({
  slug,
  name,
  oracleId,
  text,
  image = false,
}: Identity & { text?: string; image?: boolean }) {
  const open = useContext(Reader);
  const [active, set] = useState(false);
  return (
    <>
      <button
        type="button"
        className={image ? "oracle-hotspot" : text ? "oracle-copy" : "oracle-inline"}
        aria-label={"Ask the Professor to explain " + name}
        aria-haspopup="dialog"
        onClick={(e) => {
          e.stopPropagation();
          if (open) open({ slug, name, oracleId });
          else set(true);
        }}
      >
        {text && <span className="oracle-words">{text}</span>}
        <span className="oracle-invite">Ask the Professor</span>
      </button>
      {active && <Reading slug={slug} name={name} oracleId={oracleId} close={() => set(false)} />}
    </>
  );
}

// Within an inspect button only the revealed label takes a pointer click.
// The same action is a native keyboard and touch control in the details dialog.
export function OracleHint(props: Identity) {
  const open = useContext(Reader);
  if (!open) return null;
  return (
    <span className="oracle-zone" aria-hidden="true">
      <span
        className="oracle-invite"
        onClick={(e) => {
          e.stopPropagation();
          open(props);
        }}
      >
        Ask the Professor
      </span>
    </span>
  );
}

function Reading({ slug, name, oracleId, close }: Identity & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useEmbedViewport();
  const [lesson, show] = useState<Lesson>();
  const [error, fail] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => {
      el.close();
    };
  }, []);
  useEffect(() => {
    const ctl = new AbortController();
    async function read() {
      try {
        const response = await fetch("/api/store/" + encodeURIComponent(slug) + "/professor/oracle", {
          method: "POST",
          credentials: "include",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, oracleId: oracleId || undefined }),
          signal: ctl.signal,
        });
        const result = await response.json();
        if (ctl.signal.aborted) return;
        if (!response.ok || !result?.reply) fail(result?.error || "I couldn’t read this card. Please retry.");
        else show(result);
      } catch {
        if (!ctl.signal.aborted) fail("I couldn’t reach the Professor. Please try again.");
      }
    }
    const timer = window.setTimeout(() => void read(), 0);
    return () => {
      window.clearTimeout(timer);
      ctl.abort();
    };
  }, [slug, name, oracleId, attempt]);
  return createPortal(
    <dialog
      className="oracle-reading"
      ref={dialog}
      aria-label="Ask the Professor"
      style={
        frame
          ? {
              top: frame.top + frame.height / 2,
              bottom: "auto",
              marginBlock: 0,
              transform: "translateY(-50%)",
              maxHeight: Math.max(160, frame.height - 32),
            }
          : undefined
      }
      onClose={(e) => {
        if (!e.currentTarget.open) close();
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) dialog.current?.close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <article>
        <header>
          <strong>✦ Ask the Professor</strong>
          <button type="button" aria-label="Close explanation" onClick={() => dialog.current?.close()}>
            ×
          </button>
        </header>
        <h3>{lesson?.name || name}</h3>
        <div aria-live="polite">
          {lesson ? (
            <>
              <h4>Oracle text</h4>
              <blockquote>{lesson.oracleText || "No printed rules abilities."}</blockquote>
              <h4>{lesson.mode === "model" ? "Professor’s explanation" : "Professor’s rules guide"}</h4>
              <p>{lesson.reply}</p>
            </>
          ) : error ? (
            <>
              <p>{error}</p>
              <button
                type="button"
                onClick={() => {
                  fail("");
                  retry((n) => n + 1);
                }}
              >
                Try again
              </button>
            </>
          ) : (
            <p>Reading the Oracle text…</p>
          )}
        </div>
      </article>
    </dialog>,
    document.body,
  );
}
