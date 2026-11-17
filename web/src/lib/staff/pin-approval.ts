import { getStaffContext } from "./owner-access";
import { checkPinWithLockout, createPinAttemptStore, type PinAttemptStore } from "./pin-attempts";
import { getStaffMember, validateStaffPin, verifyStaffPin, type StaffMember, type StaffRole } from "./staff-members";

export type PinApprovalResult =
  | { ok: true; staffId: string; role: StaffRole }
  | { ok: false; code: "WRONG_PIN" | "LOCKED" | "NOT_SIGNED_IN" | "NOT_OWNER" };

export type PinApprovalDeps = {
  /** The staff member signed in on this request, from their cookie. */
  signedIn: (req: Request, storeId: string) => Promise<{ staffId: string } | null>;
  member: (storeId: string, staffId: string) => Promise<StaffMember | null>;
  attempts: PinAttemptStore;
  audit: (line: Record<string, unknown>) => void;
  now?: () => number;
};

function defaultDeps(): PinApprovalDeps {
  return {
    signedIn: async (req, storeId) => (await getStaffContext(req, storeId)).staff,
    member: getStaffMember,
    attempts: createPinAttemptStore(),
    audit: (line) => console.info(JSON.stringify(line)),
  };
}

/**
 * Asks again for the PIN of the person signed in on this request, at the
 * moment they approve something. Only their own PIN counts: another staff
 * member's PIN is wrong here even if it is right for them. Wrong tries share
 * the lock-out with sign-in. One audit line per call, never holding the PIN.
 *
 * The caller still owns the proposal's state change (pending → executing, in
 * a transaction); this only says who approved.
 */
export async function verifyStaffPinForApproval(
  req: Request,
  input: { storeId: string; proposalId: string; pin: unknown; requireOwner?: boolean },
  deps: PinApprovalDeps = defaultDeps(),
): Promise<PinApprovalResult> {
  const finish = (result: PinApprovalResult, staffId: string | null): PinApprovalResult => {
    deps.audit({
      severity: result.ok ? "INFO" : "WARNING",
      event: "staff_pin_approval",
      storeId: input.storeId,
      staffId,
      proposalId: String(input.proposalId).slice(0, 100),
      outcome: result.ok ? "approved" : result.code,
    });
    return result;
  };

  const signedIn = await deps.signedIn(req, input.storeId);
  if (!signedIn) return finish({ ok: false, code: "NOT_SIGNED_IN" }, null);
  const member = await deps.member(input.storeId, signedIn.staffId);
  // A temporary PIN is known to whoever set it, so it never approves anything.
  if (!member?.active || member.pinTemporary) return finish({ ok: false, code: "NOT_SIGNED_IN" }, signedIn.staffId);
  if (input.requireOwner && member.role !== "owner") return finish({ ok: false, code: "NOT_OWNER" }, member.id);

  const pin = typeof input.pin === "string" ? input.pin : "";
  const check = await checkPinWithLockout(
    deps.attempts,
    { storeId: input.storeId, staffId: member.id, now: deps.now?.() },
    async () => validateStaffPin(pin) === null && verifyStaffPin(pin, member),
  );
  if (!check.ok) return finish(check, member.id);
  return finish({ ok: true, staffId: member.id, role: member.role }, member.id);
}

/** Plain words for each refusal, for the approval card. */
export function pinApprovalMessage(code: Exclude<PinApprovalResult, { ok: true }>["code"]): string {
  switch (code) {
    case "WRONG_PIN":
      return "Wrong PIN.";
    case "LOCKED":
      return "Too many wrong PINs. Wait 15 minutes or ask the owner to reset it.";
    case "NOT_SIGNED_IN":
      return "Sign in with your name and PIN first.";
    case "NOT_OWNER":
      return "Only the owner can approve this.";
  }
}
