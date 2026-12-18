"use client";
import { useState } from "react";
import { runRehearsal } from "../sales-desk/rehearsal";
import { campaignCode } from "@/lib/sales-campaign";
const prompts = [
  "Which order needs the Island?",
  "You switch to pickup B. Which other card goes with Lightning Bolt?",
  "A clerk moved Island. Which shelf should the next clerk use?",
  "You completed pickup A. How many cards remain on its list?",
];
const options = [
  ["A", "B"],
  ["Island", "Sol Ring"],
  ["10-1", "4-1"],
  ["None", "Two"],
];
const correct = [0, 1, 1, 0];
export default function Pickup() {
  const [step, next] = useState(0),
    [retry, hint] = useState(false);
  const checks = runRehearsal();
  const complete = step === checks.length;
  const code = complete
    ? campaignCode(new URLSearchParams(window.location.search).get("campaign"))
    : undefined;
  return (
    <main className="min-h-screen bg-[#0e3031] px-5 py-14 text-[#102f31]">
      <section className="mx-auto max-w-xl">
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-200">
          Card Scanner 9000 · Shop owner demo
        </p>
        <h1 className="my-5 text-4xl font-bold text-white">Two orders. One shared card.</h1>
        <p className="mb-6 text-teal-100">
          Take over a pickup at a fictional card shop. Your choices only affect this practice round.
        </p>
        {!checks.every((c) => c.passed) ? (
          <p className="text-white">Practice is temporarily unavailable.</p>
        ) : (
          <div className="rounded-2xl bg-white p-6">
            <div className="mb-5 flex gap-2">
              {checks.map((c, i) => (
                <div
                  key={c.action}
                  className={"h-1 flex-1 rounded " + (i < step ? "bg-teal-600" : "bg-slate-200")}
                />
              ))}
            </div>
            {complete ? (
              <>
                <h2 className="text-2xl font-bold">Pickup A is closed.</h2>
                <p className="my-4">
                  You switched orders, found the moved card and cleared the completed list. Want to try setup
                  for your shop?
                </p>
                <a
                  href={code ? "/signup?campaign=" + code : "/signup"}
                  className="block rounded-xl bg-teal-800 p-4 text-center font-semibold text-white"
                >
                  Review store signup →
                </a>
                <button className="mt-5 text-teal-800" onClick={() => next(0)}>
                  Practice again
                </button>
              </>
            ) : (
              <>
                <p className="font-bold text-teal-800">
                  Step {step + 1} of 4 · {checks[step].action}
                </p>
                <div className="my-5 space-y-2 rounded-xl bg-slate-100 p-4 font-mono text-sm">
                  {(step === 0
                    ? [...checks[0].result, ...checks[1].result]
                    : checks[step].result.length
                      ? checks[step].result
                      : ["A · Completed · List empty"]
                  ).map((r) => (
                    <div key={r}>{r}</div>
                  ))}
                </div>
                <h2 className="text-2xl font-semibold">{prompts[step]}</h2>
                <div className="mt-4 flex gap-3">
                  {options[step].map((o, i) => (
                    <button
                      key={o}
                      className="flex-1 rounded-xl bg-teal-800 p-4 font-semibold text-white hover:bg-teal-700"
                      onClick={() => {
                        if (i !== correct[step]) return hint(true);
                        hint(false);
                        next(step + 1);
                      }}
                    >
                      {o}
                    </button>
                  ))}
                </div>
                <p role="status" className="mt-4 text-sm text-amber-800">
                  {retry ? "Look at the current order letter and its shelf numbers, then try again." : ""}
                </p>
              </>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
