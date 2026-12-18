# New shop rehearsal

Run from `web` with the project's installed dependencies. The shared development server uses live data. These tests launch isolated Node processes and do not need that server or any `.env` file.

## Offline checks

```powershell
node scripts/test-store-readiness.cjs
```

The runner starts each suite in a clean child environment with network connections disabled. It exits nonzero if any child fails. The fixtures cover activation, billing, owner and staff roles, operations in two shops, customer sessions, intake, trade credit, calendar, Professor access, assistant behavior and sales planning.

## Local Firestore rehearsal

Use a dedicated empty Firestore emulator with Java 21. The example uses the Firebase CLI cache on Windows. Use the actual path of your Java executable and emulator JAR if different.

```powershell
java -jar "$HOME/.cache/firebase/emulators/cloud-firestore-emulator-v1.22.0.jar" --host 127.0.0.1 --port 18271 --project_id demo-tgl-emulator
```

In a second terminal under `web`, run

```powershell
node scripts/run-new-store.cjs
```

The runner limits TCP connections to the emulator. It exercises the application route handlers against Firestore using synthetic identities, simulated billing and mail, and simulated Shopify responses. It uses the real Stripe SDK to sign a test webhook. It substitutes the recognition result and queue dispatch, then invokes the order worker and staff purchase flow. No card is charged. Each run uses a different fictional shop. Stop this dedicated emulator to discard the data.

## Optional provider checks

Run these separately from the offline rehearsal, from the web directory. Use only isolated test configuration. Never load the storefront environment wholesale.

- Start a separate disposable Firestore emulator on 127.0.0.1:18272. Supply STRIPE_LAB_TEST_KEY and STRIPE_LAB_TEST_PRICE from a test account. Run `node scripts/test-stripe-lab.cjs --sandbox-sdk` for test billing with local event delivery. Use `--sandbox-browser` for interactive Checkout.
- `node scripts/test-provider-lab.cjs ai` uses OPENAI_API_KEY and incurs usage fees. Confirm a budget first.
- `node scripts/test-provider-lab.cjs mail` sends real mail. Set RESEND_API_KEY, EMAIL_FROM, LAB_RECEIVER and a unique LAB_RUN_ID for an approved inbox. Reuse the run ID when retrying the same messages.
- The offline rehearsal covers two customers trying to reserve the same copy in each manual register mode. Square and Clover catalog checks in settings require sandbox access. They preview items only. Staff still take payment separately and reconcile stock.

## Before a merchant pilot

- Run the signup and renewal flow against a Stripe test account and an isolated public HTTPS callback. Confirm amount, owner access, canceled checkout recovery and webhook delivery.
- Have a test owner connect their own Shopify development shop using Dev Dashboard credentials. Confirm inventory callbacks, stock changes, a checkout and fulfillment at the correct location. Confirm that the other shop stays unchanged.
- Use separate controlled mailboxes to test owner verification, customer signup, a pickup and delivery failures. Check spam folders and the destination of every link.
- Verify a real phone scan, shelf label, Professor generation, review, saved list, staff handoff and pickup on the current candidate. Test the free-text assistant with the configured provider.
- Keep production untouched until the protected release process is authorized. A local pass does not establish live provider behavior.
