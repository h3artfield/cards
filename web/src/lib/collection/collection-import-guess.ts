/** A printing we can lock from a list line. Newest English non-list wins ties. */
export type PrintingGuess = {
  scryfallId: string;
  collectorNumber: string;
  setCode: string;
  language?: string;
  typeLine?: string;
};

const THE_LIST = "plst";

function collectorKey(value: string | undefined): string {
  return value?.replace(/^#/, "").replace(/^0+/, "") ?? "";
}

/**
 * Best printing for a list line. Collector number wins, then the set they
 * named, then the newest English printing that is not The List.
 * Callers pass hits already ordered newest-first.
 */
export function guessCollectionPrinting<T extends PrintingGuess>(
  hits: T[],
  line: { collectorNumber?: string; setCode?: string },
): T | undefined {
  if (!hits.length) return undefined;
  let pool = hits;
  const number = collectorKey(line.collectorNumber);
  if (number) {
    const numbered = pool.filter((hit) => collectorKey(hit.collectorNumber) === number);
    if (numbered.length) pool = numbered;
  }
  const english = pool.filter((hit) => !hit.language || hit.language === "en");
  if (english.length) pool = english;
  if (line.setCode !== THE_LIST) {
    const notList = pool.filter((hit) => hit.setCode !== THE_LIST);
    if (notList.length) pool = notList;
  }
  const notToken = pool.filter((hit) => !/\btoken\b/i.test(hit.typeLine ?? ""));
  if (notToken.length) pool = notToken;
  return pool[0];
}
