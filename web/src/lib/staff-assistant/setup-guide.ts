import { registerNames, type RegisterProvider } from "../register-provider";
export function isSetupQuestion(q: string) {
  const words = q
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[?.!]+$/, "");
  return /^(?:shop setup|store setup|setup checklist|onboarding checklist|what(?:'s| is) (?:left|missing) (?:to set up|for (?:my |our )?(?:shop|store)(?: setup)?)|how (?:do|can) (?:i|we) set up (?:our |my |the |a |a new )?(?:store|shop)|(?:is (?:my|our|the) (?:shop|store)|are we) ready (?:to (?:launch|open|go live)|for pickups?))$/.test(
    words,
  );
}

export type SetupStep = {
  id: string;
  question: string;
  explanation: string;
  check: string;
  name: string;
  ready: boolean;
  action: string;
  href: string;
};
export function setupChecklist(check: {
  owner: boolean;
  identity: boolean;
  inbox: boolean;
  delivery: boolean;
  integration: boolean;
  stockIssue?: string;
  provider?: RegisterProvider;
  publishedCalendar: boolean;
}): SetupStep[] {
  const local = check.provider && check.provider !== "shopify" ? registerNames[check.provider] : undefined;
  return [
    {
      id: "owner",
      name: "Owner profile",
      question: "Can staff share my PIN?",
      explanation:
        "Give each clerk a separate profile and PIN. Keep your owner PIN private. Switch to a clerk profile and check that store settings are unavailable, then switch back to your owner profile.",
      check: "An owner profile exists.",
      ready: check.owner,
      action:
        "Set up an owner PIN. Invite each clerk separately and verify that they can open only their own tools.",
      href: "/admin/settings#staff",
    },
    {
      id: "identity",
      name: "Store identity",
      question: "What is a URL slug?",
      explanation:
        "The slug is the last part of your customer link. For example, river-cards gives you /s/river-cards. Use lowercase letters, numbers and hyphens. Save store settings and open the link from the QR code before printing it. Changing a slug can break old links.",
      check: "Store name, URL slug and owner email are present.",
      ready: check.identity,
      action:
        "Review your shop name, customer link and owner contact. Open the customer link on a second device.",
      href: "/admin/settings#details",
    },
    {
      id: "inbox",
      name: "Pickup inbox",
      question: "Does my login email receive pickups?",
      explanation:
        "New stores receive staff copies at the owner login address once you verify it. Send the code from this step and enter it only in the verification box. Shops with a managed inbox keep that destination. Use an isolated practice order to confirm it reaches your shop alone.",
      check: "This store has a pickup destination.",
      ready: check.inbox,
      action: check.inbox
        ? "Your pickup inbox is configured. Confirm that staff can read it."
        : "Verify the owner login email to receive pickup and card drop-off messages. Change the address in Account first if needed.",
      href: "/admin/settings#setup",
    },
    {
      id: "delivery",
      name: "Mail service",
      question: "How can I verify delivery?",
      explanation:
        "A configured mail key only means the service has credentials. The six-digit code in step 3 confirms that you can receive mail. For a full test, use a practice shop with controlled addresses. Check the customer confirmation and the merchant copy, including spam folders. Pause pickups if either is missing or misdirected.",
      check: "A mail service key is configured.",
      ready: check.delivery,
      action: check.delivery
        ? "Mail is configured. Check that the verification email reached your inbox and keep your login email current."
        : "The platform mail service is offline. Save your other settings and recheck before taking pickups.",
      href: "/admin/settings#setup",
    },
    !check.provider && !check.integration
      ? {
          id: "register",
          name: "Register & checkout",
          question: "Do I need Shopify?",
          ready: false,
          check: "A payment workflow is selected for this store.",
          explanation:
            "Choose Square, Clover, Other register or No register integration for pay-at-counter pickup. The app holds the cards. Take payment on your register and complete the pickup in the app. For connected online checkout choose Shopify and test your connection.",
          action:
            "Choose your register and save it. You can offer in-store pickup without connecting Shopify.",
          href: "/admin/settings#integration",
        }
      : local
        ? {
            id: "register",
            name: "Register & checkout",
            question: "How do I take payment?",
            ready: true,
            check: "Counter pickup selected. " + local + ".",
            explanation:
              "Reserve stock in the app. Take payment at your counter before completing the pickup here. Keep outside sales reconciled manually. CSV export is available. Sandbox previews do not sync stock or charge customers.",
            action:
              "Your shop uses pay-at-counter pickup. Update inventory for outside sales. Use the export to reconcile stock.",
            href: "/admin/settings#integration",
          }
        : {
            id: "shopify",
            name: "Shopify credentials",
            question: "Does configured mean connected?",
            explanation:
              "This check requires an enabled integration and a successful connection test. Open Shopify settings, compare the domain with your shop and test the connection. If the wrong shop appears, stop before syncing. Never paste an access token into chat.",
            check:
              "Enabled, connection tested, stock location selected and inventory updates registered. A live order still needs testing.",
            ready: check.integration && !check.stockIssue,
            action: check.integration
              ? (check.stockIssue ??
                "Your stock connection passed its setup checks. Practice a pickup before taking orders.")
              : "Enter your shop domain and credentials in Shopify settings. Test the connection, check the returned shop, choose an active location under export defaults, then enable the integration and save. Recheck settings here.",
            href: "/admin/settings#integration",
          },
    {
      id: "calendar",
      name: "Calendar (optional)",
      question: "Can I skip events?",
      explanation:
        "Yes. Leave the calendar unpublished if you do not host events. When ready, review the date, venue and seat limit, then check the customer view after publishing.",
      check: "The calendar is enabled and published.",
      ready: check.publishedCalendar,
      action:
        "Check the venue and time zone. Publish only when the event details and signup limits are correct.",
      href: "/admin/calendar",
    },
    {
      id: "practice",
      name: "Practice a pickup",
      ready: false,
      action:
        "Practice switching between two orders and finding a moved card. This exercise uses sample stock and sends no messages.",
      href: "/admin/pickups",
      question: "What should I test first?",
      explanation:
        "Use sample stock and controlled inboxes in a practice shop. Compare the printing, quantity and shelf with the phone list. Close only the practice order and check that unrelated orders stay open. Stop if any details differ.",
      check: "Practice only. A real pickup and delivery to both inboxes still need verification.",
    },
  ];
}

export function setupSummary(steps: SetupStep[]) {
  const required = steps.slice(0, 5);
  const next = required.find((step) => !step.ready);
  return {
    title: next ? "Next step · " + next.name : "Practice a pickup",
    covered: true,
    answer: next
      ? next.action + " See the setup checklist in Settings."
      : "The main settings are present. Try the sample pickups in step 7, then verify an order on a phone and confirm both recipients in a test environment.",
  };
}

export function setupHelp(step: SetupStep, query: string) {
  const q = query
    .trim()
    .toLowerCase()
    .replace(/[?.!]+$/, "");
  if (
    q === step.question.toLowerCase().replace(/[?.!]+$/, "") ||
    /^(explain( this)?|why|how|help|tell me more|what does (this|that) mean)$/.test(q)
  )
    return step.explanation;
  if (/^(what (do you check|is checked)|is (this|it) (ready|done|configured))$/.test(q))
    return step.id === "practice"
      ? step.check
      : (step.ready ? "Configured. " : "Still missing. ") + "Check: " + step.check + " " + step.action;
  return null;
}
