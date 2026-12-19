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

console.log("storefront theme checks passed");
