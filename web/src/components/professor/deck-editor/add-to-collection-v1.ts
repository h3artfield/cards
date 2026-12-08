/** One printing, as many copies as the deck plays. */
export type CollectionAddV1 = { scryfallId: string; quantity: number };

/**
 * Writes each printing through the collection endpoint the binder already uses.
 * A printing the customer already owns is incremented, which is what that
 * endpoint does for a second add of the same card.
 */
export async function addPrintingsToCollection(
  slug: string,
  items: readonly CollectionAddV1[],
): Promise<{ added: number; failed: number; failedIds: string[] }> {
  const queue = items.filter((item) => item.scryfallId && item.quantity > 0);
  let added = 0;
  let failed = 0;
  const failedIds: string[] = [];

  async function worker() {
    for (;;) {
      const item = queue.shift();
      if (!item) return;
      try {
        const res = await fetch(`/api/store/${encodeURIComponent(slug)}/collection`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            scryfallId: item.scryfallId,
            quantity: item.quantity,
          }),
        });
        if (res.ok) added += 1;
        else {
          failed += 1;
          failedIds.push(item.scryfallId);
        }
      } catch {
        failed += 1;
        failedIds.push(item.scryfallId);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, () => worker()));
  return { added, failed, failedIds };
}
