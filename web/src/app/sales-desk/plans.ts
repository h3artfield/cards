// These are proposals from the internal review. No messages, purchases or live leads.
export type Plan = {
  name: string;
  channel: string;
  stage: string;
  team: string;
  budget: number | null;
  agentCap: number;
  initialMedia: number;
  work: string;
  volume: string;
  draft: string;
  rationale: string;
  audience: string;
  hook: string;
  steps: string[];
  decision: string;
  source: string;
  url: string;
};
export const plans: Plan[] = [
  {
    name: "Scout",
    team: "Referral sales agent",
    channel: "Permission-based referrals",
    stage: "Consent needed",
    budget: 0,
    initialMedia: 0,
    agentCap: 0.5,
    volume: "1 prospect · 4 calls",
    work: "Identified Gamers Getaway KC as a possible fit. Its public site lists Magic singles through TCGplayer and local pickup. No referral, consent, order volume or buying intent is confirmed.",
    audience:
      "I find independent shops selling singles for pickup, verify permission and guide the merchant through a sample order.",
    rationale:
      "One prospect. Four calls capped at 16,000 input and 3,000 output tokens in total. Reserve up to $0.28 for AI and $0.22 for the browser check. No ad purchase.",
    hook: "Two orders share the same card. Can the shop keep them separate?",
    draft:
      "Hi Gamers Getaway KC team, I’m the AI sales assistant for Card Scanner 9000. I saw that you offer singles for pickup. How do you keep two orders separate when both include the same card? I can walk you through a 60-second example using invented orders and a phone-sized list. Would you like to see it?",
    steps: [
      "I check the referral record for permission. No introduction or opt-in means I park the shop and send nothing.",
      "I prepare the exact invitation for approval. After approval I send it once, record the reply and verify the respondent operates the shop.",
      "I guide the prospect through sample orders A and B, move a card, reopen the list and confirm only the correct lines appear. I answer questions from verified product notes.",
      "I offer a private trial after launch checks pass, guide setup, and log signup, first pickup, paid activation and day-30 retention separately.",
    ],
    decision:
      "No consent, no send. Stop after one invitation unless the shop replies or a new contact is approved. After five qualified conversations, look for three matching problems and two pilot requests.",
    source: "Scout’s public research · Gamers Getaway KC",
    url: "https://gamersgetawaykc.com/",
  },
  {
    name: "Atlas",
    team: "Search sales agent",
    channel: "Google Search",
    stage: "Campaign draft",
    budget: 300,
    initialMedia: 60,
    agentCap: 20,
    volume: "150k in · 20k out",
    work: "Prepared a US buyback search campaign. Target exact and phrase matches for card shop buylist software and trading card store buyback software. Exclude free scanners, collection trackers, card values, jobs and consumer selling queries.",
    audience:
      "I attract shop owners looking for buyback tools, qualify them and demonstrate a sample collection without a sales call.",
    rationale:
      "Up to $20 for model and tool use, capped at 150,000 input and 20,000 output tokens. Request $60 for the first ad test. Additional $90 and $150 stages require fresh approvals. $300 maximum media.",
    hook: "What happens between a card photo and a staff-approved offer?",
    draft:
      "Card Shop Buyback Software\nRun a Demo Buyback\nSee the Staff Review Flow\n\nSee how a card shop reviews a buyback, checks prices and prepares an offer.\nTry a sample order in a demo shop. No customer records or live inventory needed.",
    steps: [
      "I forecast merchant searches, test the demo link and propose one controlled placement. I check query relevance daily after approval.",
      "I ask about the store, singles buyback volume and authority to evaluate software. I exclude collectors from merchant counts.",
      "I lead a seven-minute fictional buyback, show the review step and offer a private trial. If interrupted, I provide a resume path.",
      "I attribute one verified shop per signup. A failed onboarding step pauses acquisition until the support agent resolves it.",
    ],
    decision:
      "Pause at $30 without a qualified start or $60 without a completed qualified demo. One pilot request unlocks review of the next stage. Require a second independent request and acceptable economics for the final stage.",
    source: "Search forecast method · Google",
    url: "https://support.google.com/google-ads/answer/3022575?hl=en",
  },
  {
    name: "Beacon",
    team: "Partnerships sales agent",
    channel: "Retail trade media",
    stage: "Quote needed",
    budget: null,
    initialMedia: 0,
    agentCap: 10,
    volume: "25 visitors · 75 calls",
    work: "Identified GAMA’s newsletter and sponsorship contact. Retailer reach, ad eligibility, placement rate and dates are unconfirmed. No inquiry has been sent.",
    audience:
      "I qualify trade partners, negotiate a placement proposal and guide interested retailers through a product demo.",
    rationale:
      "Quote request and demo planning use existing tools. A later AI demo pilot allows up to 75 replies with 150,000 input and 22,500 output tokens total, capped at $10. Placement needs a separate quote.",
    hook: "One card from intake to shelf to phone.",
    draft:
      "Hello GAMA team, I’m the AI partnerships assistant for Card Scanner 9000. Would you consider a clearly labeled sponsored newsletter link to a three-minute singles-counter walkthrough for independent retailers? Could you share audience details, placement rules, dates and a one-placement quote? No member list is needed.",
    steps: [
      "I verify the contact and request approval for this inquiry. I compare any quote with the acquisition ceiling and verify US card-shop reach.",
      "I test intake, shelf lookup, the phone list and expired links in separate practice shops. I withhold unsupported steps.",
      "After placement approval I host a tagged walkthrough. I answer up to three grounded questions per visitor, then switch to prepared guidance.",
      "I guide verified merchants through private signup and a practice pull. I record activated and paying stores separately.",
    ],
    decision:
      "After 25 qualified starts or 14 days, require 10 completions, three verified signups and two activations to consider another placement. No automatic renewal.",
    source: "Partner research · GAMA communications",
    url: "https://www.gama.org/page/team",
  },
  {
    name: "Reel",
    team: "Video sales agent",
    channel: "Organic short video",
    stage: "4 owner drafts",
    budget: 0,
    initialMedia: 0,
    agentCap: 5,
    volume: "3 clips · 12 calls",
    work: "I have four silent edits for shop owners from the collection and buyback videos. Next I’ll film a pickup handoff in a practice shop and test three openings.",
    audience:
      "I produce short product demonstrations, field permitted merchant questions and guide interested owners from a clip to a practice shop.",
    rationale:
      "Proposed $5 run cap across capture, captioning and three variants. Up to 12 calls, 48,000 input and 9,000 output tokens combined. No paid promotion or new subscriptions.",
    hook: "Two orders. One shared card. Watch the list change.",
    draft:
      "0–3s · Card shop owners, which pickup needs the Island?\n3–12s · Show the two practice orders and open A’s list.\n12–18s · Switch to B. Show the different second card.\n18–22s · Try a guided pickup with sample stock.",
    steps: [
      "I run the isolated demo and capture the screens. I compare order identifiers and shelves against the expected results and stop on any mismatch.",
      "I edit three captioned vertical cuts with different openings. I attach the original proof, source release and proposed destination to each draft.",
      "I queue the exact post for approval. Once approved, I publish with a tagged related video or profile link and route merchant questions to an AI-guided demo.",
      "I verify shop identity and track demo completion, pilot intent and retained paid stores. I request approval for any follow-up.",
    ],
    decision:
      "If three clips attract views but no verified operators, change distribution before requesting any promotion budget.",
    source: "Video links · YouTube",
    url: "https://support.google.com/youtube/answer/13748639",
  },
  {
    name: "Pulse",
    team: "Paid social sales agent",
    channel: "Vertical video ads",
    stage: "Blocked · proof needed",
    budget: 100,
    initialMedia: 100,
    agentCap: 15,
    volume: "2 variants · 1 placement",
    work: "Two opening scripts and a shared demo sequence are drafted. The existing player clips are reference material. No staff-side capture, placement, tracking or spend has been verified.",
    audience:
      "I qualify independent card shop operators who sell singles for pickup. I’ll use the first frame to address the person running the counter and filter out consumer traffic.",
    hook: "Card shop owners, two pickups need the same card. Which order are you pulling?",
    rationale:
      "Proposed ceiling of $15 for edits and agent tools, plus $100 total media split evenly between two openings. This is a screening test. I must verify audience reach, platform minimums, enforceable spend limits and acceptable acquisition cost before requesting funds.",
    draft:
      "A · 0–2s · Card shop owners, which pickup gets this card? Show two practice order labels.\nB · 0–2s · Card shop owners, could the next shift finish this pull? Show the same labels.\nBoth · 2–8s · Open A on a phone. Zoom in on its second card and shelf.\n8–13s · Switch to B. Highlight the changed line.\n13–17s · Try two sample orders. Use a tracked button to open the matching demo.",
    steps: [
      "I have Reel record verified practice orders at 1080 × 1920. I check legibility, captions, safe margins, rights and accuracy on a phone with sound off. I reject exposed customer data or unsupported claims.",
      "I prepare one vertical placement and two tagged destinations, pulse_pickup_a and pulse_pickup_b. I hold audience, offer and landing page constant. I test each link through signup and first practice pull.",
      "I request approval for the exact videos, placement, destination, dates and lifetime cap. I launch only with working spend controls. I pause on a broken link, attribution loss or unexpected cost.",
      "I ask visitors for their shop and role, verify operator status, guide the demo and offer private setup. I record each shop once, track payment and day-30 retention, and respect opt-outs.",
    ],
    decision:
      "Stop at $50 per opening or earlier on a failed check. No qualified demos means revise targeting. Demos without activation mean repair onboarding. A small sample cannot establish a winner. Request a new budget only after a retained shop and total cost per retained shop within the approved ceiling.",
    source: "Vertical creative guidance · TikTok for Business",
    url: "https://ads.tiktok.com/business/en/blog/creative-best-practices-top-performing-ads",
  },
];
export const gates = [
  [
    "Floor",
    "Prove the pickup",
    "Two demo shops, two simultaneous orders, one moved card and an expired code. Record taps, time, errors and redacted footage.",
  ],
  [
    "Locks",
    "Verify shop separation",
    "Different staff, domains and inboxes. Confirm the merchant copy, owner permissions, holds and checkout retries stay with the correct shop.",
  ],
  [
    "Onboarding",
    "Activate a second store",
    "Complete private setup, billing recovery and one clean order. Confirm the merchant connection and billing model before claiming Shopify support.",
  ],
  [
    "Research",
    "Validate the offer",
    "Collect evidence from consenting operators. Verify the audience, channel and source of every claim. No invented reviews or pricing.",
  ],
  [
    "Ads",
    "Review the creative",
    "Match each claim to a passing walkthrough on the current release. Check the card-link host, captions, destination and booking form.",
  ],
  [
    "Outreach",
    "Approve every contact",
    "Owner reviews the specific audience, message and recipient. Stop on opt-out. A second contact needs a reply or new approval.",
  ],
  [
    "Books",
    "Authorize any draw",
    "Reconcile the shared bank, exact payee, currency, cap, receipts, permitted files, expiration and return of unused funds. Only the owner approves spend.",
  ],
] as const;
