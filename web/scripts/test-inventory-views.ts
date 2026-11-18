import {
  INVENTORY_VIEWS,
  inventoryHref,
  inventoryHrefFromReports,
  inventoryViewForHash,
  readInventoryView,
} from "../src/lib/admin/inventory-views";
import { STAFF_DESTINATIONS } from "../src/lib/staff-assistant/destinations";

let failed = 0;
function assert(cond: boolean, msg: string) {
  if (!cond) {
    failed++;
    console.error(`  ✗ ${msg}`);
  }
}

const fromReports = (href: string) => {
  const url = new URL(href, "http://localhost");
  return inventoryHrefFromReports(url.searchParams, url.hash);
};

assert(fromReports("/admin/reports?section=inventory") === "/admin/inventory", "the plain inventory link");
assert(fromReports("/admin/reports?section=inventory&add=1") === "/admin/inventory?add=1", "add=1 opens Add cards");
assert(fromReports("/admin/reports?section=inventory&view=sold") === "/admin/inventory?view=sold", "the sold view");
assert(fromReports("/admin/reports?section=inventory&view=purchases") === "/admin/inventory?view=purchases", "the purchases view");
assert(fromReports("/admin/reports?section=inventory#qr-labels") === "/admin/inventory#qr-labels", "the label panel's hash is kept");
assert(fromReports("/admin/reports?section=inventory&view=nonsense") === "/admin/inventory", "an unknown view is the list");
assert(fromReports("/admin/reports?section=daily") === null && fromReports("/admin/reports") === null, "other sections stay in Reports");

assert(readInventoryView("alerts") === "alerts" && readInventoryView(null) === "stock" && readInventoryView("x") === "stock", "views read from an address");
assert(inventoryViewForHash("#qr-labels") === "tools" && inventoryViewForHash("") === null, "the label hash opens the tools view");
assert(inventoryHref({ view: "stock" }) === "/admin/inventory", "the list view has the bare address");
assert(INVENTORY_VIEWS[0]!.id === "stock", "the list is the first view");

// Every link the app gives staff into inventory still lands somewhere real.
const inventoryLinks = STAFF_DESTINATIONS.map((d) => d.href)
  .filter((href) => href.includes("section=inventory"));
assert(inventoryLinks.length > 0, "the assistant's destinations include inventory links");
for (const href of inventoryLinks) assert(fromReports(href) !== null, `forwarded: ${href}`);

if (failed) {
  console.error(`inventory views: ${failed} failed`);
  process.exit(1);
}
console.log("inventory views: all assertions passed");
