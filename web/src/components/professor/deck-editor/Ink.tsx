const paths: Record<string, string> = {
  Deck: "M3 17 1.5 6 9 4m-2 15L6 4l8-1 1 3 M10 7h11v15H10ZM15.5 10l3 4-3 4-3-4z",
  Report: "M12 6C9 4 6 3 2 4v15q5-1 10 2 5-3 10-2V4q-6-1-10 2v15M5 8l4 1m-4 3 4 1m6-4 4-1m-4 5 4-1",
  Analyze: "M4 19V5m0 14h16M8 15l3-4 3 2 4-6",
  Matchups: "M12 2 2 8l10 6 10-6zM2 12l10 6 10-6M2 16l10 6 10-6",
  "Table fit": "M12 2l9 4-1 9-8 7-8-7-1-9zM12 6l4 5-4 5-4-5z",
  "Card map":
    "M5 17l5-11 8 7-13 4m13-4 3-9M2 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0M8 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0m7 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
  Tune: "M3 7h5m4 0h9M8 4h4v6H8zm-5 13h10m4 0h4m-8-3h4v6h-4z",
  "Draw odds":
    "M3 20a10 10 0 1 1 18 0M12 16l6-8M5 13h1m12 0h1M12 6V5M7 8l1 1M10 16a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
  Updates: "M3 4h15v14q0 3 2 3H6a3 3 0 0 1-3-3zm15 4h4v10q0 3-2 3M7 9h7m-7 4h7m-7 4h4",
  Fans: "M5 20 1 8l5-2m1 13L6 4l8-1 .5 4M10 19l3-13 9 2-3 13z",
  Grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  Stacks: "M3 4h18v4H3zm0 7h18v4H3zm0 7h18v3H3z",
  List: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  Quill: "M3 22l12-13M5 19q-1-7 6-13 4-3 11-4l-2 8-5 2 3 1q-5 6-13 6M4 22h15",
};
export function Ink({ name }: { name: string }) {
  return (
    <svg
      aria-hidden="true"
      className="pw-ink"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
