import assert from "node:assert/strict";
import { shopifyKioskScanText } from "../src/lib/pickup/kiosk-scan";

assert.equal(
  shopifyKioskScanText({
    draftOrderName: "#18480",
  }),
  "18480",
);
assert.equal(
  shopifyKioskScanText({
    draftOrderName: "#18470",
  }),
  "18470",
);
assert.equal(
  shopifyKioskScanText({
    draftOrderName: "  #18470  ",
  }),
  "18470",
);
assert.doesNotMatch(
  shopifyKioskScanText({ draftOrderName: "#18470" }),
  /#|ORDER:|DRAFT:|Kevin|@/,
);

console.log("pickup kiosk scan: ok");
