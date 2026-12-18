import assert from "node:assert/strict";
import { revealInventoryPage } from "./inventory-page-scroll";

for (const mode of ["desktop", "phone", "parent"] as const) {
  const pane = { scrollTop: 4000 };
  let focused = false;
  let parentCalls = 0;
  let phoneCalls = 0;
  const heading = {
    focus(options?: FocusOptions) {
      assert.equal(options?.preventScroll, true);
      focused = true;
    },
    scrollIntoView(options?: ScrollIntoViewOptions | boolean) {
      assert.deepEqual(options, { block: "start", behavior: "instant" });
      phoneCalls++;
    },
  };
  revealInventoryPage(heading, pane, mode, () => parentCalls++);
  assert.equal(focused, true);
  assert.equal(pane.scrollTop, 0);
  assert.equal(parentCalls, mode === "parent" ? 1 : 0);
  assert.equal(phoneCalls, mode === "phone" ? 1 : 0);
}
console.log("Inventory paging: desktop, phone and parent scroll targets passed.");
