import assert from "node:assert/strict";
import { shopifyKioskScanText } from "../src/lib/pickup/kiosk-scan";

assert.equal(
  shopifyKioskScanText({
    customerName: "Big Man Huey",
    draftOrderName: "#18480",
    customerEmail: "hberes13@gmail.com",
    customerPhone: "16154208048",
  }),
  "Big Man Huey",
);
assert.equal(
  shopifyKioskScanText({
    customerName: "Online customer",
    draftOrderName: "#18480",
    customerEmail: "guest@example.test",
  }),
  "guest@example.test",
);
assert.equal(
  shopifyKioskScanText({
    customerName: "  ",
    draftOrderName: "#18470",
    customerPhone: "6155047480",
  }),
  "6155047480",
);
assert.equal(
  shopifyKioskScanText({
    customerName: "",
    draftOrderName: "#18470",
  }),
  "18470",
);
assert.doesNotMatch(
  shopifyKioskScanText({ customerName: "Kevin Lee", draftOrderName: "#18470" }),
  /#/,
);

console.log("pickup kiosk scan: ok");
