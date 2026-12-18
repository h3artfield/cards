import assert from "node:assert/strict";
import { printedPlanPower } from "./score-constructed-deck-v1";

assert.equal(printedPlanPower({ power: "3", cardFaces: [] }), 3);
assert.equal(printedPlanPower({ power: 6 }), 6);
assert.equal(printedPlanPower({ power: "6", cardFaces: [{ power: "2" }, { power: "9" }] }), 2);
assert.equal(printedPlanPower({ power: "6", cardFaces: [{ power: "" }] }), 6);
assert.equal(printedPlanPower({ power: "0" }), 0);
assert.equal(printedPlanPower({ power: "-1" }), -1);
assert.equal(printedPlanPower({ power: "1+*" }), 0);
assert.equal(printedPlanPower({ cardFaces: [{}, { power: "9" }] }), null);
assert.equal(printedPlanPower({}), null);
console.log("Printed power projection passed");
