/** The same results grid lives in three different scroll containers. */
export function revealInventoryPage(
  heading: Pick<HTMLElement, "focus" | "scrollIntoView">,
  pane: Pick<HTMLElement, "scrollTop">,
  mode: "desktop" | "phone" | "parent",
  scrollParent: () => void,
) {
  // Move keyboard focus off the old page button without scrolling back to it.
  heading.focus({ preventScroll: true });
  pane.scrollTop = 0;
  if (mode === "parent") scrollParent();
  if (mode === "phone") heading.scrollIntoView({ block: "start", behavior: "instant" });
}
