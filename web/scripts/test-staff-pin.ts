import {
  PIN_LOCK_MS,
  PIN_WINDOW_MS,
  checkPinWithLockout,
  createMemoryPinAttemptStore,
  validStaffId,
} from "../src/lib/staff/pin-attempts";
import { pinApprovalMessage, verifyStaffPinForApproval, type PinApprovalDeps } from "../src/lib/staff/pin-approval";
import { newStaffMember, type StaffMember } from "../src/lib/staff/staff-members";

let passed = 0;
let failed = 0;

function assert(cond: boolean, msg: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${msg}`);
  } else {
    failed++;
    console.error(`  ✗ ${msg}`);
  }
}

const STORE = "test-store";
const T0 = Date.UTC(2026, 10, 17, 12, 0, 0);

async function main() {
  console.log("lock-out");
  {
    const store = createMemoryPinAttemptStore();
    const ids = { storeId: STORE, staffId: "sam" };
    const wrong = async () => false;
    const codes: string[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await checkPinWithLockout(store, { ...ids, now: T0 + i * 1000 }, wrong);
      codes.push(r.ok ? "ok" : r.code);
    }
    assert(codes.join() === "WRONG_PIN,WRONG_PIN,WRONG_PIN,WRONG_PIN,WRONG_PIN", "five wrong PINs are each checked");
    let checked = false;
    const sixth = await checkPinWithLockout(store, { ...ids, now: T0 + 6000 }, async () => ((checked = true), true));
    assert(!sixth.ok && sixth.code === "LOCKED" && !checked, "the sixth is refused without checking, even the right PIN");
    const later = await checkPinWithLockout(store, { ...ids, now: T0 + 4000 + PIN_LOCK_MS - 1 }, async () => true);
    assert(!later.ok && later.code === "LOCKED", "still locked just before fifteen minutes");
    const after = await checkPinWithLockout(store, { ...ids, now: T0 + 4000 + PIN_LOCK_MS + 1 }, async () => true);
    assert(after.ok, "open again after fifteen minutes");
    const other = await checkPinWithLockout(createMemoryPinAttemptStore(), { storeId: STORE, staffId: "pat", now: T0 }, async () => true);
    assert(other.ok, "one person's lock-out does not touch another's");
  }
  {
    const store = createMemoryPinAttemptStore();
    const ids = { storeId: STORE, staffId: "sam" };
    for (let i = 0; i < 4; i++) await checkPinWithLockout(store, { ...ids, now: T0 + i }, async () => false);
    const ok = await checkPinWithLockout(store, { ...ids, now: T0 + 10 }, async () => true);
    assert(ok.ok, "four wrong then the right PIN gets in");
    for (let i = 0; i < 4; i++) await checkPinWithLockout(store, { ...ids, now: T0 + 20 + i }, async () => false);
    const again = await checkPinWithLockout(store, { ...ids, now: T0 + 30 }, async () => true);
    assert(again.ok, "and the right PIN cleared the count: four more wrong still leave a try");
  }
  {
    const store = createMemoryPinAttemptStore();
    const ids = { storeId: STORE, staffId: "sam" };
    for (let i = 0; i < 4; i++) await checkPinWithLockout(store, { ...ids, now: T0 + i }, async () => false);
    const r = await checkPinWithLockout(store, { ...ids, now: T0 + PIN_WINDOW_MS + 10 }, async () => false);
    const r2 = await checkPinWithLockout(store, { ...ids, now: T0 + PIN_WINDOW_MS + 20 }, async () => true);
    assert(!r.ok && r.code === "WRONG_PIN" && r2.ok, "wrong tries older than five minutes no longer count");
  }
  {
    const store = createMemoryPinAttemptStore();
    const ids = { storeId: STORE, staffId: "sam" };
    let checks = 0;
    const slowWrong = async () => {
      checks++;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return false;
    };
    const all = await Promise.all(Array.from({ length: 12 }, () => checkPinWithLockout(store, { ...ids, now: T0 }, slowWrong)));
    assert(checks === 5 && all.filter((r) => !r.ok && r.code === "LOCKED").length === 7, "twelve tries at once: only five are checked");
  }
  {
    const store = createMemoryPinAttemptStore();
    const ids = { storeId: STORE, staffId: "sam" };
    for (let i = 0; i < 5; i++) await checkPinWithLockout(store, { ...ids, now: T0 + i }, async () => false);
    await store.clear(STORE, "sam");
    const r = await checkPinWithLockout(store, { ...ids, now: T0 + 10 }, async () => true);
    assert(r.ok, "the owner setting a new PIN lifts the lock-out");
  }
  assert(validStaffId("c027f425-f475-49bc-8ab0-9807bf7733fc") && !validStaffId("a/b") && !validStaffId("") && !validStaffId("x".repeat(65)), "staff ids are checked before they name a record");

  console.log("\nPIN at approval");
  const sam = await newStaffMember({ storeId: STORE, name: "Sam Rivera", role: "clerk", pin: "1234" });
  const pat = await newStaffMember({ storeId: STORE, name: "Pat Owner", role: "owner", pin: "4321" });
  const members = new Map<string, StaffMember>([[sam.id, sam], [pat.id, pat]]);
  const audits: Array<Record<string, unknown>> = [];
  const depsFor = (signedIn: string | null, attempts = createMemoryPinAttemptStore()): PinApprovalDeps => ({
    signedIn: async () => (signedIn ? { staffId: signedIn } : null),
    member: async (storeId, staffId) => {
      const m = members.get(staffId);
      return m && m.storeId === storeId ? m : null;
    },
    attempts,
    audit: (line) => audits.push(line),
    now: () => T0,
  });
  const req = new Request("http://localhost/");
  const approve = (signedIn: string | null, pin: unknown, extra: { requireOwner?: boolean; storeId?: string } = {}, attempts?: ReturnType<typeof createMemoryPinAttemptStore>) =>
    verifyStaffPinForApproval(req, { storeId: extra.storeId ?? STORE, proposalId: "prop-1", pin, requireOwner: extra.requireOwner }, depsFor(signedIn, attempts));

  const good = await approve(pat.id, "4321", { requireOwner: true });
  assert(good.ok && good.staffId === pat.id && good.role === "owner", "the owner's own PIN approves");
  const clerk = await approve(sam.id, "1234");
  assert(clerk.ok && clerk.role === "clerk", "a clerk's own PIN approves what a clerk may approve");
  const notOwner = await approve(sam.id, "1234", { requireOwner: true });
  assert(!notOwner.ok && notOwner.code === "NOT_OWNER", "a clerk cannot approve what needs the owner");
  const borrowed = await approve(sam.id, "4321", { requireOwner: true });
  assert(!borrowed.ok && borrowed.code === "NOT_OWNER", "a clerk typing the owner's PIN is still a clerk");
  const borrowed2 = await approve(sam.id, "4321");
  assert(!borrowed2.ok && borrowed2.code === "WRONG_PIN", "another person's PIN is wrong for the one signed in");
  const nobody = await approve(null, "4321");
  assert(!nobody.ok && nobody.code === "NOT_SIGNED_IN", "nobody signed in: refused");
  const otherStore = await approve(pat.id, "4321", { storeId: "another-store" });
  assert(!otherStore.ok && otherStore.code === "NOT_SIGNED_IN", "a profile from another store is not signed in here");
  members.set(sam.id, { ...sam, active: false });
  const removed = await approve(sam.id, "1234");
  assert(!removed.ok && removed.code === "NOT_SIGNED_IN", "a removed staff member cannot approve");
  members.set(sam.id, sam);
  const odd = await Promise.all([approve(pat.id, 4321), approve(pat.id, "43 21"), approve(pat.id, undefined)]);
  assert(odd.every((r) => !r.ok && r.code === "WRONG_PIN"), "a PIN that is not 4 to 6 digits is wrong, and counted");

  const shared = createMemoryPinAttemptStore();
  for (let i = 0; i < 5; i++) await approve(pat.id, "0000", {}, shared);
  const locked = await approve(pat.id, "4321", {}, shared);
  assert(!locked.ok && locked.code === "LOCKED", "five wrong at approval lock out even the right PIN");
  const signIn = await checkPinWithLockout(shared, { storeId: STORE, staffId: pat.id, now: T0 }, async () => true);
  assert(!signIn.ok && signIn.code === "LOCKED", "and the same lock-out stops sign-in");

  const text = JSON.stringify(audits);
  assert(audits.length > 0 && audits.every((a) => a.event === "staff_pin_approval" && a.proposalId === "prop-1"), "one audit line per approval, with the proposal");
  assert(!text.includes("4321") && !text.includes("1234") && !text.includes("Sam Rivera") && !text.includes("Pat Owner"), "audit lines hold no PIN and no staff name");
  assert(pinApprovalMessage("LOCKED").includes("15 minutes") && pinApprovalMessage("NOT_OWNER").includes("owner"), "plain words for each refusal");

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
