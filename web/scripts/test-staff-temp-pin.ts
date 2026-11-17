/**
 * Temporary PINs, through the real staff routes, with staff records in memory.
 * Refuses to run if Firestore credentials are set: it writes staff records.
 */
for (const name of ["FIREBASE_SERVICE_ACCOUNT_KEY", "GOOGLE_APPLICATION_CREDENTIALS", "REQUIRE_FIRESTORE", "K_SERVICE"]) {
  delete process.env[name];
}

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

const STORE = "test-store-temp-pin";

async function main() {
  const { getAdminFirestore } = await import("../src/lib/firebase/admin");
  if (getAdminFirestore()) {
    console.error("Firestore is configured; this test only runs against memory.");
    process.exit(1);
  }
  const { NextRequest } = await import("next/server");
  const { createAdminSessionToken, COOKIE_NAME } = await import("../src/lib/auth/admin-session");
  const { createStaffSessionToken, STAFF_COOKIE_NAME } = await import("../src/lib/auth/staff-session");
  const staffLib = await import("../src/lib/staff/staff-members");
  const { getStaffContext } = await import("../src/lib/staff/owner-access");
  const { verifyStaffPinForApproval } = await import("../src/lib/staff/pin-approval");
  const { createMemoryPinAttemptStore } = await import("../src/lib/staff/pin-attempts");
  const staffRoute = await import("../src/app/api/admin/staff/route");
  const memberRoute = await import("../src/app/api/admin/staff/[staffId]/route");
  const signInRoute = await import("../src/app/api/admin/staff/sign-in/route");

  const pat = await staffLib.newStaffMember({ storeId: STORE, name: "Pat Owner", role: "owner", pin: "4321" });
  await staffLib.saveStaffMember(pat);
  assert(pat.pinTemporary !== true, "the owner's own setup PIN is not temporary");

  const admin = createAdminSessionToken({ userId: "u-test", email: "owner@example.test", role: "store", storeId: STORE } as never);
  const staffCookie = (staffId: string, name: string, role: "owner" | "clerk") =>
    `${STAFF_COOKIE_NAME}=${encodeURIComponent(createStaffSessionToken({ storeId: STORE, staffId, name, role }))}`;
  const asPat = `${COOKIE_NAME}=${encodeURIComponent(admin)}; ${staffCookie(pat.id, pat.name, "owner")}`;
  const storeOnly = `${COOKIE_NAME}=${encodeURIComponent(admin)}`;
  const req = (path: string, method: string, cookie: string, body?: unknown) =>
    new NextRequest(`http://localhost${path}`, {
      method,
      headers: { cookie, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const signIn = (body: unknown) => signInRoute.POST(req("/api/admin/staff/sign-in", "POST", storeOnly, body));
  const patch = (id: string, body: unknown, cookie = asPat) =>
    memberRoute.PATCH(req(`/api/admin/staff/${id}`, "PATCH", cookie, body), { params: Promise.resolve({ staffId: id }) });
  const stored = async (id: string) => (await staffLib.getStaffMember(STORE, id))!;

  console.log("owner adds someone");
  const added = await staffRoute.POST(req("/api/admin/staff", "POST", asPat, { name: "Sam Rivera", role: "clerk", pin: "1234" }));
  const addedBody = (await added.json()) as { member?: { id: string; pinTemporary?: boolean } };
  assert(added.status === 200 && addedBody.member?.pinTemporary === true, "the PIN the owner gives is temporary, and the list says so");
  const samId = addedBody.member!.id;
  assert(!JSON.stringify(addedBody).includes("pinHash"), "the answer holds no PIN hash");
  const list = (await (await staffRoute.GET(req("/api/admin/staff", "GET", storeOnly))).json()) as { members?: Array<{ id: string }> };
  assert(Boolean(list.members?.some((m) => m.id === samId)), "their name is in the sign-in list straight away");

  console.log("first sign-in");
  const first = await signIn({ staffId: samId, pin: "1234" });
  const firstBody = (await first.json()) as { code?: string };
  assert(first.status === 409 && firstBody.code === "PIN_CHANGE_REQUIRED", "the temporary PIN asks them to choose their own");
  assert(!first.headers.get("set-cookie"), "and does not sign them in");
  const wrong = await signIn({ staffId: samId, pin: "9999", newPin: "5678" });
  assert(wrong.status === 401 && !wrong.headers.get("set-cookie"), "a wrong temporary PIN can't choose a new one");
  const same = await signIn({ staffId: samId, pin: "1234", newPin: "1234" });
  assert(same.status === 400 && !same.headers.get("set-cookie"), "keeping the temporary PIN is refused");
  const short = await signIn({ staffId: samId, pin: "1234", newPin: "12" });
  assert(short.status === 400 && !short.headers.get("set-cookie"), "a new PIN must be 4 to 6 digits");
  assert((await stored(samId)).pinTemporary === true, "still temporary after those refusals");
  const chosen = await signIn({ staffId: samId, pin: "1234", newPin: "5678" });
  assert(chosen.status === 200 && Boolean(chosen.headers.get("set-cookie")?.includes(STAFF_COOKIE_NAME)), "choosing their own signs them in");
  const sam = await stored(samId);
  assert(sam.pinTemporary === undefined, "the temporary flag is gone");
  assert((await staffLib.verifyStaffPin("5678", sam)) && !(await staffLib.verifyStaffPin("1234", sam)), "their own PIN works and the temporary one no longer does");
  const again = await signIn({ staffId: samId, pin: "5678" });
  assert(again.status === 200 && Boolean(again.headers.get("set-cookie")), "next time they sign in straight away");

  console.log("owner resets someone's PIN");
  const samCookie = `${storeOnly}; ${staffCookie(samId, "Sam Rivera", "clerk")}`;
  const before = await getStaffContext(req("/", "GET", samCookie), STORE);
  assert(before.staff?.staffId === samId, "signed in before the reset");
  const reset = await patch(samId, { pin: "2468" });
  assert(reset.status === 200 && (await stored(samId)).pinTemporary === true, "a PIN the owner sets for someone else is temporary");
  const after = await getStaffContext(req("/", "GET", samCookie), STORE);
  assert(after.staff === null, "their existing sign-in stops counting until they choose their own");
  const byClerk = await patch(pat.id, { pin: "1111" }, samCookie);
  assert(byClerk.status === 403 || byClerk.status === 401, "a clerk on a temporary PIN can't change anyone's PIN");

  const own = await patch(pat.id, { pin: "8642" });
  const patNow = await stored(pat.id);
  assert(own.status === 200 && patNow.pinTemporary === undefined, "the owner changing their own PIN is not temporary");
  assert(await staffLib.verifyStaffPin("8642", patNow), "and it works");

  console.log("approving a post");
  const deps = {
    signedIn: async () => ({ staffId: samId }),
    member: (storeId: string, staffId: string) => staffLib.getStaffMember(storeId, staffId),
    attempts: createMemoryPinAttemptStore(),
    audit: () => {},
  };
  const tempApprove = await verifyStaffPinForApproval(req("/", "POST", samCookie), { storeId: STORE, proposalId: "p1", pin: "2468" }, deps);
  assert(!tempApprove.ok && tempApprove.code === "NOT_SIGNED_IN", "a temporary PIN never approves a post, even typed correctly");
  await signIn({ staffId: samId, pin: "2468", newPin: "1357" });
  const ownApprove = await verifyStaffPinForApproval(req("/", "POST", samCookie), { storeId: STORE, proposalId: "p1", pin: "1357" }, deps);
  assert(ownApprove.ok, "their own PIN approves once chosen");

  console.log("helpers");
  assert(staffLib.ownPinProblem("5678", "1234") === null, "a different valid PIN is fine");
  assert(staffLib.ownPinProblem("1234", "1234") !== null && staffLib.ownPinProblem(5678, "1234") !== null, "same or non-string refused");
  assert(staffLib.toPublicStaff(pat).pinTemporary === false && staffLib.toPublicStaff({ ...pat, pinTemporary: true }).pinTemporary === true, "the public profile carries the flag");

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
