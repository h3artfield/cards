/**
 * Writes a local HTML preview of the staff variant selector from the resolver.
 * Does not start the store and does not read Firestore.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { cardLinkKeyV1 } from "../src/lib/inventory/card-link-key";
import { resolveMagicPrinting, staffCandidateView } from "../src/lib/collectible-variant/resolve";

const fixture = JSON.parse(readFileSync(path.join("scripts", "fixtures", "ff-commander-variants.json"), "utf8")) as {
  samples: Array<{
    name: string;
    set: string;
    collector_number: string;
    id: string;
    finishes: string[];
    promo_types?: string[];
    tcgplayer_id?: number;
    prices?: { usd?: string | null; usd_foil?: string | null };
  }>;
};

function card(sample: (typeof fixture.samples)[number]) {
  return {
    name: sample.name,
    setCode: sample.set,
    collectorNumber: sample.collector_number,
    scryfallId: sample.id,
    finishes: sample.finishes,
    promoTypes: sample.promo_types,
    tcgplayerId: String(sample.tcgplayer_id ?? ""),
    prices: sample.prices,
  };
}

const aerith = fixture.samples.find((row) => row.collector_number === "76")!;
const dedicatedSurge = fixture.samples.find((row) => row.collector_number === "519")!;
const ordinary = {
  name: "Counterspell",
  setCode: "cmm",
  collectorNumber: "81",
  scryfallId: "ordinary-preview",
  finishes: ["nonfoil"],
  promoTypes: [],
  tcgplayerId: "100",
  prices: { usd: "1.25" },
};
const aerithResolution = resolveMagicPrinting(card(aerith));
const dedicatedResolution = resolveMagicPrinting(card(dedicatedSurge));
const ordinaryResolution = resolveMagicPrinting(ordinary);
const surgeKey = cardLinkKeyV1(String(aerith.tcgplayer_id), "Near Mint Surge Foil");
const legacyKey = "552274-nm";

function optionHtml(option: ReturnType<typeof staffCandidateView> & { evidence: string; image?: string }) {
  const label = option.treatment === "None" ? option.finish : option.treatment;
  const price = option.price != null ? `Exact ${option.priceSource} price $${option.price.toFixed(2)}` : "Exact price unavailable";
  const manual = option.price == null
    ? `<p class="manual">Manual value. This is not a provider price and does not change the order.</p>
       <p><input placeholder="Market value" /> <input placeholder="Source or reason" /> <button type="button">Save manual value</button></p>`
    : "";
  return `<li class="choice">
    <img alt="" src="${option.image ?? ""}" />
    <div>
      <strong>${option.name} · ${option.setAndNumber}</strong>
      <p>${label} · language unconfirmed</p>
      <p>${price}</p>
      <p class="evidence">${option.evidence}</p>
      ${manual}
    </div>
    <button type="button">Use this</button>
  </li>`;
}

const aerithOptions = aerithResolution.candidates.map((variant) => {
  const view = staffCandidateView(variant);
  return optionHtml(
    {
      ...view,
      evidence: variant.evidence.map((note) => `${note.field}: ${note.detail}`).join(" · "),
      image: "https://cards.scryfall.io/normal/front/d/0/d041a51c-9a28-4b32-9da3-0f06807959f1.jpg",
    },
  );
});

const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Variant selector preview</title>
  <style>
    body { font-family: Segoe UI, sans-serif; background: #f4f1ea; color: #14110e; margin: 24px; }
    section { background: white; border: 1px solid #d9d1c3; border-radius: 12px; padding: 16px; margin-bottom: 20px; max-width: 760px; }
    h1 { font-size: 18px; margin: 0 0 8px; }
    h2 { font-size: 13px; letter-spacing: 0.04em; text-transform: uppercase; color: #6b5e4a; margin: 0; }
    .choice { display: flex; gap: 12px; border: 1px solid #e4ddd2; border-radius: 10px; padding: 10px; margin-top: 8px; align-items: flex-start; }
    img { width: 88px; height: auto; border-radius: 6px; background: #eee; }
    button { margin-left: auto; border: 1px solid #8a7352; background: white; border-radius: 8px; padding: 8px 12px; }
    .evidence, .manual { color: #5c5348; font-size: 12px; }
    .quiet { color: #3f3428; }
  </style>
</head>
<body>
  <section id="customer-order">
    <h1>Customer order · staff confirmation</h1>
    <h2>Physical variant</h2>
    <p>More than one finish exists. Nothing is selected until you choose.</p>
    <ul>${aerithOptions.join("")}</ul>
  </section>
  <section id="shop-add">
    <h1>Shop · add a card</h1>
    <p>This printing has more than one physical finish. Choose one.</p>
    <p>
      <button type="button">Nonfoil · $0.30</button>
      <button type="button">Surge Foil · exact price unavailable</button>
    </p>
    <p class="quiet">The finish menu is hidden until one of these is chosen. Nonfoil is not selected on its own.</p>
  </section>
  <section id="ordinary">
    <h1>Ordinary card</h1>
    <p>${ordinaryResolution.selected?.name} · ${ordinaryResolution.selected?.setCode.toUpperCase()} #${ordinaryResolution.selected?.collectorNumber}</p>
    <p class="quiet">One physical finish. No extra confirmation. Exact price $${ordinaryResolution.selected?.market.amount?.toFixed(2)}.</p>
  </section>
  <section id="dedicated-surge">
    <h1>Dedicated surge foil</h1>
    <p>${dedicatedResolution.selected?.name} · ${dedicatedResolution.selected?.setCode.toUpperCase()} #${dedicatedResolution.selected?.collectorNumber}</p>
    <p class="quiet">One physical finish. Exact foil price $${dedicatedResolution.selected?.market.amount?.toFixed(2)}. No second finish to confirm.</p>
  </section>
  <section id="lookup">
    <h1>QR lookup</h1>
    <p>Existing legacy sticker ${legacyKey} stays on its current row.</p>
    <p>New surge foil inventory uses ${surgeKey} and does not join ${cardLinkKeyV1(String(aerith.tcgplayer_id), "Near Mint")}.</p>
  </section>
</body>
</html>`;

writeFileSync(path.join("scripts", "fixtures", "variant-selector-preview.html"), html);
console.log("preview written");
