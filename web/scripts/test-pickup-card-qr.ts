import assert from "node:assert/strict";
import { pickupCardQr } from "../src/lib/pickup/pickup-card-qr";

const reservation = { draftOrderName: "#18480" };
const pullUrl = "https://example.test/pull/abc";
const shopifyUrl = "https://a8ye3t-su.myshopify.com/admin/orders/5678901234";

assert.deepEqual(
  pickupCardQr({
    pulled: false,
    pullUrl,
    shopifyUrl,
    reservation,
  }),
  {
    url: pullUrl,
    caption: "Scan to pull",
    title: "Scan to open this order's cards on a phone",
  },
);

assert.deepEqual(
  pickupCardQr({
    pulled: true,
    pullUrl,
    shopifyUrl,
    reservation,
  }),
  {
    url: shopifyUrl,
    payload: "18480",
    caption: "Scan in Orders search",
    title: "Tap Orders on the Shopify kiosk, tap search, then scan to find this order",
  },
);

assert.deepEqual(
  pickupCardQr({
    pulled: true,
    pullUrl,
    shopifyUrl: null,
    reservation,
  }),
  {
    url: pullUrl,
    caption: "Scan to pull",
    title: "Scan to open this order's cards on a phone",
  },
);

assert.equal(
  pickupCardQr({
    pulled: false,
    reservation,
  }),
  null,
);

console.log("pickup card qr: ok");
