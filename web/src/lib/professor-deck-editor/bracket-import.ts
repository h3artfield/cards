import { parseProfessorImportedDecklistV111 } from "../deck-synthesis/professor-imported-decklist-v1-1-1";

const key = (name: string) => name.trim().toLowerCase().replace(/[‘’]/g, "'").split(/\s*\/\/\s*/)[0];

export function bracketImport(text: string, selected = "") {
  const tagged: string[] = [];
  const clean = text.split(/\r?\n/).map((s) => s.trim()
    .replace(/^(?:\/\/\s*)?\[?(commanders?|mainboard|main|deck|sideboard|maybeboard)\]?:?$/i, "$1")
    .replace(/^SB:.*/i, "")
    .replace(/^(.+?)\s+\*CMDR\*$/i, (_, name) => { tagged.push(name); return ""; })).join("\n");
  const parsed = parseProfessorImportedDecklistV111(tagged.length ? clean + "\nCommander\n" + tagged.join("\n") : clean);
  const commander = parsed.commanderNames[0] || selected.trim() || "";
  const others = parsed.commanderNames.filter((n) => key(n) !== key(commander));
  const partner = others[0] || undefined;
  const cards = parsed.mainboard.filter((c) => key(c.name) !== key(commander) && (!partner || key(c.name) !== key(partner)));
  const repeated = parsed.mainboard.reduce((n, c) => n + (key(c.name) === key(commander) || (partner && key(c.name) === key(partner)) ? c.copies : 0), 0);
  const count = cards.reduce((n, c) => n + c.copies, Number(!!commander) + Number(!!partner));
  const error = !text.trim() ? "Paste or upload your deck list." :
    text.length > 100000 || text.includes("\0") || text.trim().startsWith("<") ? "Choose a plain text deck list under 100 KB." :
    !commander ? "Choose your commander or include a Commander section." :
    others.length > 1 ? "Check the Commander section. Include at most two commanders." :
    repeated > (parsed.commanderNames.length ? 0 : 1) ? "List each commander just once." :
    !cards.length ? "Add your main deck under a Deck heading, one card per line." :
    count > 100 ? "This list has more than 100 cards. Remove extras or mark the Sideboard section." : "";
  const decklist = ["Commander", "1 " + commander, ...(partner ? ["1 " + partner] : []),
    "Deck", ...cards.map((c) => c.copies + " " + c.name)].join("\n");
  return { commander, partner, cards, count, decklist, error, fromList: !!parsed.commanderNames.length };
}
