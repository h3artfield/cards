import {readFileSync} from "node:fs";
import {join} from "node:path";
import {gunzipSync} from "node:zlib";
import {PRINT_UUID} from "./artist-credit";

let credits: Map<string,string> | undefined;

/** Existing catalog rows predate artist metadata. Lookup by printing only.
 * Bulk rows stay server-side, so sorting a binder sends no card lists to Scryfall.
 */
export function printingArtist(id?: string | null) {
  const key = id?.trim().toLowerCase();
  if (!key || !PRINT_UUID.test(key)) return undefined;
  if (!credits) {
    try {
      const file = join(process.cwd(),"data/scan-index/magic/printing-artists-v1.json.gz");
      credits = new Map<string,string>(JSON.parse(gunzipSync(readFileSync(file)).toString("utf8")));
    } catch {
      // Never block the binder if a partial installation omits the optional index.
      credits = new Map();
      console.warn("Artist index unavailable. Only catalog credits will be shown.");
    }
  }
  return credits.get(key);
}
