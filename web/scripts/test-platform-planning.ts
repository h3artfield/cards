import { runRehearsal } from "../src/app/sales-desk/rehearsal";
import assert from "node:assert/strict";
import { countInput, estimate, validCohort } from "../src/app/sales-desk/economics";
import { plans } from "../src/app/sales-desk/plans";
import { canOpenStoreSettings } from "../src/lib/staff/settings-access";
import { library } from "../src/app/sales-desk/Clips";
import {
  isSetupQuestion,
  setupHelp,
  setupChecklist,
  setupSummary,
} from "../src/lib/staff-assistant/setup-guide";

const user = { role: "store" as const, storeId: "first" };
assert.equal(canOpenStoreSettings(user, "first", "owner"), true);
assert.equal(canOpenStoreSettings(user, "second", "owner"), false);
assert.equal(canOpenStoreSettings(user, "first", "clerk"), false);
assert.equal(canOpenStoreSettings(user, "first"), false);
assert.equal(canOpenStoreSettings(null, "first", "owner"), false);
assert.equal(canOpenStoreSettings({ role: "platform" }, "first"), true);
assert.equal(canOpenStoreSettings({ role: "platform" }, undefined), false);
for (const q of [
  "How do I set up my shop?",
  "Setup checklist",
  "Are we ready for pickups?",
  "What is left to set up?",
])
  assert.ok(isSetupQuestion(q), q);
assert.equal(isSetupQuestion("What were my sales today?"), false);
const ok = {
  owner: true,
  identity: true,
  inbox: true,
  delivery: true,
  integration: true,
  publishedCalendar: false,
};
assert.match(setupSummary(setupChecklist(ok)).title, /Practice/);
assert.match(setupSummary(setupChecklist({ ...ok, inbox: false })).title, /inbox/);
assert.match(setupSummary(setupChecklist({ ...ok, delivery: false })).title, /Mail/);
assert.match(setupSummary(setupChecklist({ ...ok, integration: false })).title, /Register/);
const inputs = { contribution: 70, months: 3, onboarding: 40, tools: 10, quote: 0 };
assert.deepEqual(estimate(inputs, 20, 300), { cash: 300, total: 330, ceiling: 170, required: 2 });
assert.equal(estimate(inputs, 8, null).total, null);
assert.equal(estimate({ ...inputs, quote: 500 }, 8, null).total, 518);
assert.equal(estimate({ ...inputs, contribution: 0 }, 5, 300).required, null);
assert.equal(estimate({ ...inputs, contribution: 0.1, months: 3, onboarding: 0.3 }, 5, 300).required, null);
assert.equal(countInput("-10"), 0);
assert.equal(countInput("3.8", true), 3);
assert.equal(validCohort({ demos: 3, signup: 3, active: 1, paid: 2, retained: 2 }), false);
assert.equal(validCohort({ demos: 3, signup: 3, active: 1, paid: 2, retained: 1 }), true);
assert.ok(plans.every((p) => p.agentCap > 0 && p.steps.length >= 3 && (p.budget === null || p.budget >= 0)));
console.log("Platform roles, setup guidance and sales planning passed");

assert.ok(runRehearsal().every((step) => step.passed));

for (const provider of ["square","clover","other","standalone"] as const) {
 assert.match(setupSummary(setupChecklist({...ok,provider,integration:false})).title,/Practice/);
}
assert.match(setupSummary(setupChecklist({...ok,provider:"shopify",integration:false})).title,/Shopify/);
const guide = setupChecklist(ok);
assert.equal(new Set(guide.map((s) => s.id)).size, 7);
for (const step of guide) assert.equal(setupHelp(step, step.question), step.explanation);
assert.equal(setupHelp(guide[0], "What is my monthly revenue?"), null);
assert.equal(library.length, 7);
assert.equal(new Set(library.flatMap((x) => x.files)).size, 8);
const pulse = plans.find((p) => p.name === "Pulse")!;
assert.equal(pulse.initialMedia + pulse.agentCap, 115);
assert.equal(estimate(inputs, pulse.agentCap, pulse.budget).required, 1);

import {prepare,reserve} from "../src/app/sales-desk/operations";
import {conversions} from "../src/lib/sales-campaign";
import type {StoreSettings} from "../src/lib/types";
const packets=plans.flatMap((p,i)=>[0,1,2].map(v=>prepare(p,i,v,100,0)));
assert.equal(new Set(packets.map(p=>p.link)).size,15);
assert.equal(packets[6].blocked,"Await quote");
assert.equal(packets[12].blocked,"Over limit");
const queue=reserve([],packets[3],100);
assert.equal(queue.length,1);
assert.equal(reserve(queue,packets[4],100).length,1);
assert.equal(reserve(queue,packets[9],82),queue);
const failed=prepare(plans[0],0,0,100,0,[]);
assert.equal(reserve(queue,failed,100),queue);
const sample={id:"one",storeName:"Mock",signupCampaign:packets[0].code,signupPending:true} as StoreSettings;
assert.equal(conversions([sample,sample,{...sample,id:"two",signupCampaign:"spoof"}]).length,1);
assert.equal(conversions([sample])[0].stage,"Started");
console.log("Campaign isolation, approvals, capacity, replacement, and attribution passed");
