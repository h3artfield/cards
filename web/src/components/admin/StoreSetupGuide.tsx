"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { adminFetch } from "@/lib/api-client";
import type { SetupStep } from "@/lib/staff-assistant/setup-guide";
import "./setup.css";
import { runRehearsal } from "@/app/sales-desk/rehearsal";

async function request(
  storeId: string,
  query: string,
  setupStep?: string,
  previousQuestion?: string,
  signal?: AbortSignal,
) {
  const response = await adminFetch("/api/admin/assistant", {
    method: "POST",
    signal,
    body: JSON.stringify({ storeId, query, setupStep, previousQuestion }),
  });
  if (!response.ok) throw new Error();
  return response.json();
}

function PickupPractice() {
  const [stage, setStage] = useState(0);
  const steps = runRehearsal();
  const last = steps[stage - 1];
  return (
    <div className="sgChat">
      <strong>
        Sample orders · {stage} of {steps.length}
      </strong>
      <div aria-live="polite">
        {last ? (
          <>
            <p>{last.action}</p>
            {last.result.map((row) => (
              <p key={row}>
                <b>{row}</b>
              </p>
            ))}
            <p>
              {
                [
                  "",
                  "Order A needs Island. Compare it with B.",
                  "Both orders need Lightning Bolt. Only B needs Sol Ring.",
                  "Island has moved from 10-1 to 4-1. Use the new shelf.",
                  "Pickup A is closed. Its pull list is empty.",
                ][stage]
              }
            </p>
            {!last.passed && <p role="alert">The pull list did not match the sample order. Pause here.</p>}
          </>
        ) : (
          <p>Each order has two cards. Look for the shared card and compare the other shelf.</p>
        )}
      </div>
      <button
        type="button"
        disabled={last && !last.passed}
        onClick={() => setStage(stage === steps.length ? 0 : stage + 1)}
      >
        {steps[stage]?.action ?? "Restart practice"}
      </button>
      {stage === steps.length && last.passed && (
        <p>
          Practice complete. <Link href="/admin/inventory">Open inventory →</Link>
        </p>
      )}
    </div>
  );
}

function InboxCheck({ storeId, refresh }: { storeId: string; refresh: () => void }) {
  const [code, setCode] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  async function submit(action: "send" | "verify") {
    setBusy(true);
    try {
      const res = await adminFetch("/api/admin/settings/inbox", {
        method: "POST",
        body: JSON.stringify({ storeId, action, code: action === "verify" ? code : undefined }),
      });
      const result = await res.json();
      if (!res.ok) {
        setMessage(result.error || "Unable to verify this inbox.");
        return;
      }
      if (result.verified) {
        setCode("");
        setMessage("Inbox verified.");
        refresh();
      } else setMessage("Check your owner login email. The code expires in ten minutes.");
    } catch {
      setMessage("Couldn’t reach the mail service. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="sgChat">
      <button type="button" disabled={busy} onClick={() => void submit("send")}>
        Email me a verification code
      </button>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit("verify");
        }}
      >
        <input
          aria-label="Inbox verification code"
          autoComplete="one-time-code"
          inputMode="numeric"
          placeholder="Six-digit code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
        />
        <button className="sgPrimary" disabled={busy || code.length !== 6}>
          Verify inbox
        </button>
      </form>
      <p role="status">{message}</p>
    </div>
  );
}

type Turn = { question: string; answer: string };
export function StoreSetupGuide({ storeId }: { storeId: string }) {
  const [steps, update] = useState<SetupStep[]>([]),
    [selected, select] = useState(""),
    [revision, reload] = useState(0),
    [checking, check] = useState(true),
    [error, fail] = useState(false);
  const [threads, save] = useState<Record<string, Turn[]>>({}),
    [waiting, wait] = useState(""),
    [drafts, write] = useState<Record<string, string>>({});
  useEffect(() => {
    const c = new AbortController();
    request(storeId, "Setup checklist", undefined, undefined, c.signal)
      .then((data) => {
        if (!data.steps?.length) throw new Error();
        if (!c.signal.aborted) update(data.steps);
      })
      .catch(() => {
        if (!c.signal.aborted) fail(true);
      })
      .finally(() => {
        if (!c.signal.aborted) check(false);
      });
    return () => c.abort();
  }, [storeId, revision]);
  const required = steps.filter((s) => s.id !== "calendar" && s.id !== "practice"),
    done = required.filter((s) => s.ready).length;
  const next = required.find((s) => !s.ready)?.id ?? "practice";
  const index = Math.max(
      0,
      steps.findIndex((s) => s.id === (selected || next)),
    ),
    step = steps[index];
  const turns = threads[step?.id] || [],
    draft = drafts[step?.id] || "";
  function refresh() {
    check(true);
    fail(false);
    reload((n) => n + 1);
  }
  async function ask(value: string) {
    const question = value.trim();
    if (waiting || question.length < 2) return;
    const id = step.id;
    wait(id);
    write((prev) => ({ ...prev, [id]: "" }));
    let answer;
    try {
      answer = (await request(storeId, question, id, turns.at(-1)?.question)).answer;
    } catch {
      answer = "I couldn’t reach the assistant. Check your owner session and try again.";
    }
    save((prev) => ({ ...prev, [id]: [...turns.slice(-4), { question, answer }] }));
    wait("");
  }
  return (
    <section className="shopSetup" id="setup" aria-label="Shop setup">
      <div className="sgHeader">
        <div>
          <span>Owner guide</span>
          <h3>Shop setup</h3>
        </div>
        <div>
          {step && (
            <>
              <b>
                {done} of {required.length} settings configured
              </b>
              <progress value={done} max={required.length} />
            </>
          )}
          <button type="button" onClick={refresh} disabled={checking}>
            {checking ? "Checking…" : "Recheck settings ↻"}
          </button>
        </div>
      </div>
      {error && (
        <p role="alert">
          Couldn’t refresh this shop. Check your owner session and retry. Previous results may be outdated.
        </p>
      )}
      {step && (
        <div className="sgGrid">
          <div className="sgSteps" role="group" aria-label="Setup steps">
            {steps.map((s, i) => (
              <button
                type="button"
                key={s.id}
                aria-current={i === index ? "step" : undefined}
                onClick={() => select(s.id)}
              >
                <b>{i + 1}</b>
                {s.name}
                {s.ready && <span aria-label="Configured">✓</span>}
              </button>
            ))}
          </div>
          <div className="sgPane">
            <span>
              Step {index + 1} of {steps.length} ·{" "}
              {step.ready
                ? "Configured"
                : step.id === "practice"
                  ? "Sample orders"
                  : step.id === "calendar"
                    ? "Optional"
                    : "Needs review"}
            </span>
            <h3>{step.name}</h3>
            <p>{step.action}</p>
            <p className="sgNote">
              {step.id !== "practice" && <strong>What we check · </strong>}
              {step.check}
            </p>
            {step.id === "inbox" && !step.ready ? (
              <InboxCheck storeId={storeId} refresh={refresh} />
            ) : step.href.endsWith("#setup") ? (
              <button
                className="sgLink"
                type="button"
                disabled={!!waiting}
                onClick={() => ask(step.question)}
              >
                Show verification steps →
              </button>
            ) : step.id === "practice" ? (
              <PickupPractice />
            ) : (
              <Link href={step.href}>Open {step.name.replace(" (optional)", "")} →</Link>
            )}
            <div className="sgChat">
              <strong>✦ &nbsp; Setup assistant</strong>
              <p>Ask about this step. Leave out PINs, passwords and customer details.</p>
              <div aria-live="polite">
                {turns.map((turn, i) => (
                  <div key={i}>
                    <b>{turn.question}</b>
                    <p>{turn.answer}</p>
                  </div>
                ))}
                {waiting === step.id && <p>Checking the guide…</p>}
              </div>
              <button type="button" disabled={!!waiting} onClick={() => ask(step.question)}>
                {step.question}
              </button>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void ask(draft);
                }}
              >
                <input
                  aria-label="Ask about this step"
                  maxLength={400}
                  placeholder={turns.length ? "Ask a follow-up…" : "Type your question…"}
                  value={draft}
                  onChange={(e) => write({ ...drafts, [step.id]: e.target.value })}
                />
                <button disabled={!!waiting || draft.trim().length < 2} className="sgPrimary">
                  Ask
                </button>
              </form>
            </div>
            <div className="sgFoot">
              <button type="button" disabled={!index} onClick={() => select(steps[index - 1].id)}>
                ← Back
              </button>
              {index < steps.length - 1 ? (
                <button type="button" className="sgPrimary" onClick={() => select(steps[index + 1].id)}>
                  Next step →
                </button>
              ) : (
                <button
                  type="button"
                  className="sgPrimary"
                  onClick={() => {
                    select("");
                    refresh();
                  }}
                  disabled={checking}
                >
                  Review settings
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
