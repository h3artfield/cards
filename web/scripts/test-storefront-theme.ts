import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(__dirname, "..");
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

const globals = read("src/app/globals.css");
const lightDeck = read("src/components/professor/storefront-light-deck.css");
const nav = read("src/components/CustomerStoreNavV1.tsx");
const layout = read("src/app/layout.tsx");

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

assert(
  !/\[data-storefront="light"\] \.professor-mtg-page--identity \{\s*background-color: #07080c;/.test(globals),
  "Light mode must not keep identity deck pages on the dark ground.",
);
assert(
  /\[data-storefront="light"\] \.professor-mtg-page--identity \{\s*background-color: #f6f1e7;/.test(globals),
  "Light mode identity pages should use the cream ground.",
);
assert(
  /\[data-storefront="light"\] \.professor-mtg-page--identity \.professor-mtg-backdrop \{\s*display: block;/.test(globals) &&
    /--deck-ci-5/.test(globals) &&
    /\[data-storefront="light"\] \.professor-mtg-page--identity \{[\s\S]*--deck-ci-1/.test(globals),
  "Light mode identity pages should show the commander-color gradient in the page background.",
);
assert(
  /\[data-storefront="light"\] \.pw:has\(\.vd\) \{\s*background: #fffdf8;/.test(lightDeck) &&
    /\[data-storefront="light"\] \.pw \.vd,[\s\S]*background: #fffdf8;/.test(lightDeck) &&
    !/\[data-storefront="light"\] \.pw \.vd,[\s\S]{0,280}--deck-ci-1/.test(lightDeck),
  "The deck writing panel should stay a solid cream surface.",
);
assert(
  /\[data-storefront="light"\] \.pw/.test(lightDeck) && /color: #241c16/.test(lightDeck),
  "Deck workshop light rules should set dark readable text.",
);
assert(
  /storefront-light-deck\.css/.test(layout),
  "Light deck styles should load with the customer layout.",
);
assert(
  /storefrontTheme === "light"/.test(nav) && /text-\[#3a3128\]/.test(nav),
  "Store nav should follow the storefront theme with readable light-mode labels.",
);
assert(
  /\[data-storefront="light"\] \.brx \.brx-banner \{[\s\S]*background: linear-gradient\(115deg, #fff8ee/.test(lightDeck),
  "Light mode bracket banners should use a cream ground with dark headings.",
);
assert(
  /\[data-storefront="light"\] \.pw \.dr-actions a/.test(lightDeck) && /color: #6b3410/.test(lightDeck),
  "Light mode deck links should use a dark brown that stays readable on cream.",
);
assert(
  /\[data-storefront="light"\] \.professor-mtg-chip,/.test(lightDeck) && /background: #efe8db/.test(lightDeck),
  "Light mode role chips should use a light ground with dark labels.",
);

console.log("storefront theme checks passed");
