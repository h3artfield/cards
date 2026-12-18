import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["sharp", "onnxruntime-node", "sql.js"],
  webpack: (config, { isServer }) => {
    config.module.rules.push({
      test: /\.md$/,
      type: "asset/source",
    });
    if (!isServer) {
      config.resolve.alias = {
        ...config.resolve.alias,
        sharp$: false,
        "onnxruntime-node$": false,
      };
    }
    return config;
  },
  outputFileTracingIncludes: {
    "/api/store/*/semantic-map/**": ["./data/milestones/catalog-shadow/professor-v2-*.gz", "./data/milestones/catalog-shadow/catalog-semantic-visualization-v1-*"],
    "/api/store/*/professor/**": ["./data/milestones/catalog-shadow/professor-v2-*.gz", "./data/milestones/catalog-shadow/catalog-semantic-visualization-v1-*"],
    "/api/store/*/professor/bracket": [
      "./data/milestones/catalog-shadow/catalog-shadow-parse-rc8-firestore-v2.jsonl.gz",
      "./data/milestones/mechanical-space/commander-optimization-score-v1/detector-complete-variants.jsonl",
      "./data/milestones/mechanical-space/spellbook-win-architecture-space-v1/normalized-combo-dictionary.jsonl",
      "./data/milestones/mechanical-space/spellbook-win-architecture-space-v1/combo-bracket-tags-v1.json",
    ],
    "/api/scan-index": ["./data/scan-index/**"],
    "/api/scan-index/[game]": ["./data/scan-index/**"],
    "/api/scan-index/[game]/pack": ["./data/scan-index/**"],
    "/api/commander-optimization-score": [
      "./data/milestones/mechanical-space/commander-optimization-score-v1/**",
      "./data/milestones/mechanical-space/spellbook-win-architecture-space-v1/normalized-combo-dictionary.jsonl",
      "./data/milestones/catalog-shadow/catalog-semantic-visualization-v1-points.json.gz",
      "./data/milestones/catalog-shadow/catalog-shadow-parse-rc8-firestore-v2.jsonl.gz",
    ],
    // The shop assistant's SQL runner reads these two files and hands them to its worker.
    "/api/admin/shop-assistant/chat": [
      "./node_modules/sql.js/dist/sql-wasm.js",
      "./node_modules/sql.js/dist/sql-wasm.wasm",
    ],
    "/api/store/[slug]/professor/sol-directed-build": [
      "./data/milestones/deck-synthesis/phase6a1-professor-plan-model-pin-v2.json",
    ],
  },
  typescript: {
    // Milestone snapshot TS under data/ and legacy parser strictness gaps — app routes typecheck in CI separately.
    ignoreBuildErrors: true,
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "firebasestorage.googleapis.com",
      },
      {
        protocol: "https",
        hostname: "cards.scryfall.io",
      },
      {
        protocol: "https",
        hostname: "c1.scryfall.com",
      },
    ],
  },
  // The War Table deckbuilder is a static three.js page; the store-scoped URL serves it.
  async rewrites() {
    return [{ source: "/s/:slug/table", destination: "/war-table/index.html" }];
  },
  async headers() {
    return [
      {
        source: "/embed/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors *",
          },
        ],
      },
    ];
  },
  // Required when opening the dev server from a phone via LAN IP (e.g. 192.168.1.125:3000).
  // Without this, Next.js blocks /_next/* chunks and client components never load.
  allowedDevOrigins: [
    "localhost",
    "127.0.0.1",
    "192.168.1.125",
    "192.168.109.1",
    "192.168.120.1",
    "*.trycloudflare.com",
  ],
};

export default nextConfig;
