"use client";
import {useCustomer} from "@/context/CustomerContext";
import {assessCommanderBracket} from "@/lib/bracket-policy/december-2026";
import "./brew-interaction.css";
import {PlayerDraft} from "./PlayerDraft";
import {ProfessorBudget} from "./ProfessorBudget";
import {budgetInstructions,emptyBudget} from "@/lib/deck-synthesis/professor-budget";
import {BuildAround} from "./BuildAround";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  DEFAULT_PROFESSOR_PLAYSTYLE_V111,
  PROFESSOR_PLAYSTYLE_CHOICES_V111,
  resolveProfessorPlaystyleV111,
} from "@/lib/deck-synthesis/professor-playstyle-choices-v1-1-1";
import {
  formatDeckThemesForPipeline,
  MAX_PROFESSOR_DECK_THEME_SELECTIONS_V111,
  PROFESSOR_DECK_THEME_CHOICES_V111,
  PROFESSOR_DECK_THEME_FEATURED_V111,
  PROFESSOR_DECK_THEME_MORE_V111,
} from "@/lib/deck-synthesis/professor-deck-theme-choices-v1-1-1";
import {
  PROFESSOR_WIN_PREFERENCE_CHOICES_V111,
  resolveProfessorWinPreferenceV111,
} from "@/lib/deck-synthesis/professor-win-preference-choices-v1-1-1";
import {
  PROFESSOR_COMMANDER_STYLE_CHOICES_V111,
  resolveProfessorCommanderStyleV111,
} from "@/lib/deck-synthesis/professor-commander-style-choices-v1-1-1";
import type { CommanderBracket } from "@/lib/bracket-policy/commander-bracket-snapshot-v1";
import {
  DEFAULT_PROFESSOR_BREW_BRACKET,
  PROFESSOR_BREW_BRACKET_OPTIONS,
} from "@/lib/deck-synthesis/professor-brew-bracket-v4-v1";
import { scryfallNamedArtCropUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import { isProfessorSolDirectedGuiEnabledClient } from "@/lib/deck-synthesis/professor-sol-directed-gui-flag-v1-1-1";
import { saveSolDirectedPendingBuild } from "@/lib/deck-synthesis/professor-sol-directed-pending-build-v1-1-1";
import {
  isUserSemanticPreferencesNoneV111,
  PROFESSOR_SEMANTIC_AVOID_CHOICES_V111,
  PROFESSOR_SEMANTIC_PREFER_CHOICES_V111,
  type UserSemanticPreferencesV111,
} from "@/lib/deck-synthesis/professor-user-semantic-preferences-v1-1-1";
import {
  clearProfessorSetupPrefill,
  readProfessorSetupPrefill,
} from "@/lib/store-inventory/gathering-deck-build";
import {
  parseProfessorImportedDecklistV111,
  type ProfessorImportedDeckPreviewV111,
} from "@/lib/deck-synthesis/professor-imported-decklist-v1-1-1";
import { CommanderPickerV1 } from "./CommanderPickerV1";
import type { CommanderPickResultV1 } from "./CommanderPickerV1";
import { CustomerStoreNavV1 } from "@/components/CustomerStoreNavV1";
import { CustomerDeckNavV1 } from "./CustomerDeckNavV1";
import { ProfessorMtgPageShell } from "./ProfessorMtgPageShell";

type CommanderResult = CommanderPickResultV1;

function ThemeChip({
  label,
  selected,
  inactive,
  disabled,
  onClick,
}: {
  label: string;
  selected: boolean;
  inactive?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`rounded-full border px-3 py-1.5 text-xs transition ${
        selected
          ? "border-[var(--accent-lo)] bg-[var(--accent-wash)] text-[var(--text-hi)]"
          : inactive
            ? "border-[var(--mtg-stone-border)]/70 text-[var(--mtg-parchment-muted)]/70 hover:border-[var(--mtg-gold)]/60 hover:text-[var(--mtg-parchment-muted)]"
            : "border-[var(--mtg-stone-border)] text-[var(--mtg-parchment-muted)] hover:border-[var(--mtg-gold)]/60"
      } ${disabled ? "cursor-not-allowed opacity-40" : "cursor-pointer"}`}
    >
      {selected ? "✓ " : ""}
      {label}
    </button>
  );
}

export function ProfessorBrewSetupApp({
  slug,
  initialCommander,
  initialAdvanced = false,
}: {
  slug: string;
  initialCommander?: string;
  initialAdvanced?: boolean;
}) {
  const router = useRouter();
  const {customer,loading:authLoading}=useCustomer();
  const handoff=JSON.stringify([slug,customer?.id]);
  const apiBase = `/api/store/${slug}/professor/brew`;

  const [commander, setCommander] = useState<CommanderResult | null>(
    initialCommander ? { slug: initialCommander.toLowerCase().replace(/\s+/g, "-"), name: initialCommander } : null,
  );
  const [bracket, setBracket] = useState<CommanderBracket>(DEFAULT_PROFESSOR_BREW_BRACKET);
  const [playstyleId, setPlaystyleId] = useState("");
  const [customTheme,setCustomTheme]=useState("");
  const [fitPriority,setFitPriority]=useState<"theme"|"performance"|"" >("");
  const [professorChoosesThemes, setProfessorChoosesThemes] = useState(true);
  const [selectedThemeIds, setSelectedThemeIds] = useState<string[]>([]);
  const [showMoreThemes, setShowMoreThemes] = useState(false);
  const [commanderStyleId, setCommanderStyleId] = useState("");
  const [winPreferenceId, setWinPreferenceId] = useState("");
  const [deckPreferencesText, setDeckPreferencesText] = useState("");
  const [budget,setBudget]=useState(emptyBudget);
  const [showAdvancedCardPreferences, setShowAdvancedCardPreferences] = useState(false);
  const [preferSemanticIds, setPreferSemanticIds] = useState<string[]>([]);
  const [avoidSemanticIds, setAvoidSemanticIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const solDirectedEnabled = isProfessorSolDirectedGuiEnabledClient();
  const [error, setError] = useState<string | null>(null);
  const [pilePrefillNote, setPilePrefillNote] = useState<string | null>(null);
  const [setupMode, setSetupMode] = useState<"build" | "optimize">("build");
  // The Professor builds the deck by default. The 3D table is the other way, chosen here.
  // Coming back from the table's advanced link keeps that choice selected.
  const [builder, setBuilder] = useState<"professor" | "table">(initialAdvanced ? "table" : "professor");
  const [importText, setImportText] = useState("");
  const [importPreview, setImportPreview] = useState<ProfessorImportedDeckPreviewV111 | null>(null);
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  // On the 3D table, bracket, tempo, commander reliance and budget are sliders; the rest waits behind this link.
  const [showAdvanced, setShowAdvanced] = useState(initialAdvanced);

  const themeLimitReached = selectedThemeIds.length >= MAX_PROFESSOR_DECK_THEME_SELECTIONS_V111;
  const buildMode = setupMode === "build";
  const useWarTable = buildMode && builder === "table";
  const showFullForm = !useWarTable || showAdvanced;
  const leaderCheck = commander && buildMode && !useWarTable ? assessCommanderBracket([commander.name],bracket) : null;

  useEffect(() => {
    if(authLoading || !customer?.id)return;
    // Consume the one-time navigation only after this account view has mounted.
    let cancelled=false;
    const frame=requestAnimationFrame(()=>{
      const personal=readProfessorSetupPrefill(handoff);
      // A signed-out shopper may have explicitly chosen Build deck before sign-in.
      const fromCart=new URLSearchParams(window.location.search).get("fromPile")==="1";
      const prefill=fromCart ? readProfessorSetupPrefill(slug) : personal;
      if (!prefill) return;
      clearProfessorSetupPrefill(fromCart?slug:handoff);

      if (prefill.commanderName && prefill.decklist?.trim()) {
        setLoading(true);
        void (async () => {
          try {
            const res = await fetch(`/api/store/${encodeURIComponent(slug)}/professor/deck-editor`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({
                commanderName: prefill.commanderName,
                deckName: `${prefill.commanderName} — cart`,
                decklist: prefill.decklist,
              }),
            });
            const data = (await res.json().catch(() => null)) as {
              error?: string;
              deck?: { deckId?: string };
            } | null;
            if (cancelled) return;
            if (!res.ok || !data?.deck?.deckId) {
              setCommander({
                slug: prefill.commanderName!.toLowerCase().replace(/\s+/g, "-"),
                name: prefill.commanderName!,
              });
              if (prefill.deckPreferences) setDeckPreferencesText(prefill.deckPreferences);
              setError(data?.error ?? "Could not save this deck.");
              return;
            }
            router.push(`/s/${slug}/decks/${data.deck.deckId}`);
          } catch {
            if (!cancelled) setError("Could not save this deck.");
          } finally {
            if (!cancelled) setLoading(false);
          }
        })();
        return;
      }

      if (prefill.commanderName) {
        setCommander({ slug: prefill.commanderName.toLowerCase().replace(/\s+/g, "-"), name: prefill.commanderName });
      }
      if (prefill.deckPreferences) {
        setDeckPreferencesText(prefill.deckPreferences);
      }
      setPilePrefillNote(
        prefill.note?.trim() ||
          (prefill.cardNames.length > 0
            ? `Loaded ${prefill.cardNames.length} card${prefill.cardNames.length === 1 ? "" : "s"} from your inventory pile.`
            : null),
      );
    });
    return ()=>{cancelled=true;cancelAnimationFrame(frame)};
  }, [router, slug, handoff, authLoading, customer?.id]);

  function toggleTheme(themeId: string) {
    setProfessorChoosesThemes(selectedThemeIds.length===1 && selectedThemeIds[0]===themeId);
    setSelectedThemeIds((current) => {
      if (current.includes(themeId)) {
        return current.filter((id) => id !== themeId);
      }
      if (current.length >= MAX_PROFESSOR_DECK_THEME_SELECTIONS_V111) {
        return current;
      }
      return [...current, themeId];
    });
  }


  function enableProfessorThemes() {
    setProfessorChoosesThemes(true);
    setSelectedThemeIds([]);
  }

  async function readImportedList() {
    const decklist = importText.trim();
    if (!decklist) {
      setImportError("Paste a deck list first.");
      return;
    }
    setImportLoading(true);
    setImportError(null);
    try {
      const parsed = parseProfessorImportedDecklistV111(decklist);
      if (parsed.rawLineCount === 0) {
        throw new Error("No cards found. Use lines like “1 Sol Ring” or a Moxfield/Arena export.");
      }
      const res = await fetch(`/api/store/${slug}/professor/import-preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decklist,
          selectedCommanderName: commander?.name,
        }),
      });
      const data = (await res.json()) as { preview?: ProfessorImportedDeckPreviewV111; error?: string };
      if (!res.ok || !data.preview) throw new Error(data.error ?? "Could not read this list");
      setImportPreview(data.preview);
      if (data.preview.commanderName) {
        setCommander({
          slug: data.preview.commanderName.toLowerCase().replace(/\s+/g, "-"),
          name: data.preview.commanderName,
        });
      }
    } catch (e) {
      setImportPreview(null);
      setImportError(e instanceof Error ? e.message : "Could not read this list");
    } finally {
      setImportLoading(false);
    }
  }

  async function buildDeck() {
    if (!commander) return;
    if (setupMode === "optimize" && !importPreview?.canOptimize) {
      setError("Read a valid imported list before optimizing.");
      return;
    }

    const playstyle = resolveProfessorPlaystyleV111(playstyleId);
    const composedDeckTheme = [customTheme.trim(),professorChoosesThemes?"":formatDeckThemesForPipeline(selectedThemeIds)]
      .filter(Boolean).join(" · ")||undefined;
    const winPreference = resolveProfessorWinPreferenceV111(winPreferenceId);
    const commanderStyle = resolveProfessorCommanderStyleV111(commanderStyleId);

    const composedPlaystyle = playstyle.userIntentPatch;
    const composedWinPreference = winPreference?.userIntentPatch;
    const composedCommanderStyle =
      commanderStyle?.userIntentPatch ?? "Let Professor decide commander dependence based on this commander's mechanics and bracket";
    let budgetConstraints:string[];
    try {budgetConstraints=buildMode && !useWarTable && solDirectedEnabled ? budgetInstructions(budget) : []} catch(e){setError((e as Error).message);return;}
    const deckPreferences = [deckPreferencesText.trim(), ...budgetConstraints]
      .filter(Boolean)
      .join(" ");
    const userSemanticPreferences: UserSemanticPreferencesV111 = {
      prefer: preferSemanticIds,
      avoid: avoidSemanticIds,
    };

    setError(null);
    try {
      if (setupMode === "optimize") {
        // An imported list becomes the customer's own deck, which the Professor
        // then reviews in place: swaps are suggested, not applied.
        setLoading(true);
        const createRes = await fetch(`/api/store/${slug}/professor/deck-editor`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ commanderName: commander.name, decklist: importText.trim() }),
        });
        const created = (await createRes.json().catch(() => null)) as
          | { deck?: { deckId: string }; error?: string }
          | null;
        if (!createRes.ok || !created?.deck) throw new Error(created?.error ?? "Could not save this list");
        const deckId = created.deck.deckId;
        const review = await fetch(`/api/store/${slug}/professor/deck-review`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            deckId,
            bracket,
            playstyle: composedPlaystyle,
            deckTheme: composedDeckTheme,
            fitPriority: fitPriority || undefined,
            winPreference: composedWinPreference,
            commanderStyle: composedCommanderStyle,
            deckPreferences: deckPreferences || undefined,
          }),
        }).catch(() => null);
        const reviewFlag = review?.ok ? "" : "?review=unconfirmed";
        router.push(`/s/${slug}/decks/${encodeURIComponent(deckId)}${reviewFlag}`);
        return;
      }

      // The 3D table is opt-in. The Professor path below is the default.
      if (useWarTable) {
        const table = new URLSearchParams({ commander: commander.name });
        if (playstyleId) table.set("style", playstyleId);
        if (winPreferenceId) table.set("win", winPreferenceId);
        if (!professorChoosesThemes && selectedThemeIds.length) table.set("themes", selectedThemeIds.join(","));
        if (preferSemanticIds.length) table.set("prefer", preferSemanticIds.join(","));
        if (avoidSemanticIds.length) table.set("avoid", avoidSemanticIds.join(","));
        if (deckPreferences) table.set("prefs", deckPreferences.slice(0, 300));
        window.location.assign(`/s/${encodeURIComponent(slug)}/table?${table.toString()}`);
        return;
      }

      if (solDirectedEnabled) {
        saveSolDirectedPendingBuild(handoff, {
          commanderName: commander.name,
          bracket,
          playstyle: composedPlaystyle,
          deckTheme: composedDeckTheme,
          fitPriority: fitPriority || undefined,
          winPreference: composedWinPreference,
          commanderStyle: composedCommanderStyle,
          deckPreferences: deckPreferences || undefined,
          budgetConstraints,
          userSemanticPreferences: isUserSemanticPreferencesNoneV111(userSemanticPreferences)
            ? undefined
            : userSemanticPreferences,
          mode: "build",
        });
        router.push(`/s/${slug}/inventory/professor/build?start=1`);
        return;
      }

      setLoading(true);
      const body: Record<string, unknown> = {
        configureAndStart: {
          mode: "live",
          commanderName: commander.name,
          commanderSlug: commander.slug,
          bracket,
        },
      };
      if (composedDeckTheme) {
        const start = body.configureAndStart as Record<string, string>;
        if(selectedThemeIds.length)start.archetypeChoiceId = selectedThemeIds.join(",");
        start.archetypeIntent = composedDeckTheme;
      }
      if (commanderStyle?.legacyRelationshipId) {
        const start = body.configureAndStart as Record<string, string>;
        start.relationshipChoiceId = commanderStyle.legacyRelationshipId;
        start.relationshipLens = commanderStyle.legacyLens ?? "";
        start.relationshipIntent = commanderStyle.userIntentPatch;
      }
      if (winPreference?.legacyChoiceId) {
        const start = body.configureAndStart as Record<string, string>;
        start.winPreferenceChoiceId = winPreference.legacyChoiceId;
        start.winPreferenceIntent = winPreference.userIntentPatch;
      } else if (winPreference) {
        const start = body.configureAndStart as Record<string, string>;
        start.winPreferenceIntent = winPreference.userIntentPatch;
      }

      const res = await fetch(apiBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to start brew");
      router.push(`/s/${slug}/inventory/professor/build/legacy?sessionId=${data.session.sessionId}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }

  function renderThemeGrid(themes: typeof PROFESSOR_DECK_THEME_CHOICES_V111) {
    return (
      <div className="flex flex-wrap gap-2">
        {themes.map((theme) => {
          const selected = selectedThemeIds.includes(theme.id);
          const disabled = themeLimitReached && !selected;
          return (
            <ThemeChip
              key={theme.id}
              label={theme.label}
              selected={selected}
              inactive={professorChoosesThemes && !selected}
              disabled={disabled}
              onClick={() => toggleTheme(theme.id)}
            />
          );
        })}
      </div>
    );
  }

  return (
    <ProfessorMtgPageShell>
      {/* Width follows content: a lone search box does not want 1400px, but the
          configured form is two columns and a 42rem ribbon wastes the screen. */}
      <main
        className={`brew-setup mx-auto flex w-full flex-1 flex-col px-4 pb-16 pt-3 transition-[max-width] duration-300 ${
          commander ? "max-w-5xl" : "max-w-2xl"
        }`}
      >
        <CustomerStoreNavV1 slug={slug} active="decks" mobileOnly />
        <CustomerDeckNavV1 slug={slug} />

        <div className="mt-6 text-center">
          <h1 className="professor-mtg-title text-3xl leading-none sm:text-4xl">
            {setupMode === "optimize" ? "Review a Deck" : "Build a Deck"}
          </h1>
          <p className="professor-mtg-muted mt-3 text-sm italic">
            {setupMode === "optimize"
              ? "Paste a list you already have · bracket · playstyle"
              : useWarTable
                ? "Pick a commander · the plan is set at the 3D table"
                : "Pick a commander · the Professor builds it with you"}
          </p>
          <p className="mt-3">
            <Link
              href={`/s/${encodeURIComponent(slug)}/decks/new`}
              className="professor-mtg-link text-xs"
            >
              Build it myself — pick cards or paste a list
            </Link>
          </p>
          {pilePrefillNote ? (
            <p className="professor-mtg-body mt-2 text-sm text-[var(--mtg-gold)]">{pilePrefillNote}</p>
          ) : null}
        </div>

        <PlayerDraft slug={slug} kind="setup" disabled={loading||importLoading}
          draft={{commander,bracket,playstyleId,customTheme,fitPriority,professorChoosesThemes,selectedThemeIds,
            commanderStyleId,winPreferenceId,deckPreferencesText,budget,preferSemanticIds,avoidSemanticIds,setupMode,importText,builder}}
          resume={d=>{
            setCommander(d.commander);setBracket(d.bracket);setPlaystyleId(d.playstyleId);setCustomTheme(d.customTheme);
            setFitPriority(d.fitPriority);setProfessorChoosesThemes(d.professorChoosesThemes);setSelectedThemeIds(d.selectedThemeIds);
            setCommanderStyleId(d.commanderStyleId);setWinPreferenceId(d.winPreferenceId);setDeckPreferencesText(d.deckPreferencesText);
            setBudget(d.budget);setPreferSemanticIds(d.preferSemanticIds);setAvoidSemanticIds(d.avoidSemanticIds);
            setSetupMode(d.setupMode);setImportText(d.importText);setBuilder(d.builder);
            setImportPreview(null);setError(null);setImportError(null);
          }}/>
        <BuildAround slug={slug}/>
        <div className="professor-mtg-chamber mt-10">
          <div
            className={`professor-mtg-chamber__inner relative ${
              commander ? "professor-mtg-chamber__inner--wide" : ""
            }`}
          >
            <div className="mb-6 grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={setupMode==="build"}
                onClick={() => {
                  setSetupMode("build");
                  setImportError(null);
                }}
                className={`rounded-lg border px-3 py-2.5 text-sm transition ${
                  setupMode === "build"
                    ? "border-[var(--accent-lo)] bg-[var(--accent-wash)] text-[var(--text-hi)]"
                    : "border-[var(--mtg-stone-border)] text-[var(--mtg-parchment-muted)] hover:border-[var(--mtg-gold)]/60"
                }`}
              >
                Build new
              </button>
              <button
                type="button"
                aria-pressed={setupMode==="optimize"} onClick={() => setSetupMode("optimize")}
                className={`rounded-lg border px-3 py-2.5 text-sm transition ${
                  setupMode === "optimize"
                    ? "border-[var(--accent-lo)] bg-[var(--accent-wash)] text-[var(--text-hi)]"
                    : "border-[var(--mtg-stone-border)] text-[var(--mtg-parchment-muted)] hover:border-[var(--mtg-gold)]/60"
                }`}
              >
                Import list
              </button>
            </div>

            {buildMode ? (
              <div className="mb-6 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={builder==="professor"} onClick={() => setBuilder("professor")}
                  className={`rounded-lg border px-3 py-2.5 text-sm transition ${
                    builder === "professor"
                      ? "border-[var(--accent-lo)] bg-[var(--accent-wash)] text-[var(--text-hi)]"
                      : "border-[var(--mtg-stone-border)] text-[var(--mtg-parchment-muted)] hover:border-[var(--mtg-gold)]/60"
                  }`}
                >
                  Professor
                </button>
                <button
                  type="button"
                  aria-pressed={builder==="table"} onClick={() => setBuilder("table")}
                  className={`rounded-lg border px-3 py-2.5 text-sm transition ${
                    builder === "table"
                      ? "border-[var(--accent-lo)] bg-[var(--accent-wash)] text-[var(--text-hi)]"
                      : "border-[var(--mtg-stone-border)] text-[var(--mtg-parchment-muted)] hover:border-[var(--mtg-gold)]/60"
                  }`}
                >
                  3D deck builder
                </button>
              </div>
            ) : null}

            {setupMode === "optimize" ? (
              <div className="mb-6">
                <label className="professor-mtg-label" htmlFor="imported-decklist">
                  Existing deck list
                </label>
                <textarea
                  id="imported-decklist"
                  value={importText}
                  onChange={(e) => {
                    setImportText(e.target.value);
                    setImportPreview(null);
                  }}
                  rows={8}
                  placeholder={"Commander\n1 The Cabbage Merchant\n\nDeck\n1 Sol Ring\n1 Beast Within\n…\n\nA MTGGoldfish download works here too."}
                  className="professor-mtg-input mt-2 w-full px-3 py-3 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => void readImportedList()}
                  disabled={importLoading || !importText.trim()}
                  className="professor-mtg-btn mt-3 px-4 py-2 text-[11px]"
                >
                  {importLoading ? "Reading list…" : "Read list"}
                </button>
                {importError ? (
                  <p className="mt-2 text-xs text-red-300">{importError}</p>
                ) : null}
                {importPreview ? (
                  <div className="professor-mtg-muted mt-3 space-y-1 text-xs leading-relaxed">
                    <p>
                      Recognized {importPreview.recognized}/{importPreview.total} cards
                      {importPreview.commanderName ? ` · commander ${importPreview.commanderName}` : ""}
                      {importPreview.libraryCount > 0
                        ? ` · ${importPreview.nonlandCount} nonlands / ${importPreview.landCount} lands`
                        : ""}
                    </p>
                    {importPreview.unresolvedNames.length > 0 ? (
                      <p>Unrecognized: {importPreview.unresolvedNames.slice(0, 8).join(", ")}</p>
                    ) : null}
                    {importPreview.offColorNames.length > 0 ? (
                      <p>Off-color: {importPreview.offColorNames.slice(0, 8).join(", ")}</p>
                    ) : null}
                    {importPreview.blockers.map((blocker) => (
                      <p key={blocker} className="text-amber-200/80">
                        {blocker}
                      </p>
                    ))}
                    {importPreview.canOptimize ? (
                      <p className="text-[var(--mtg-emerald)]">List is ready for review.</p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            <label className="professor-mtg-label" htmlFor="commander-search">
              Commander
            </label>
            <div className="mt-2">
              <CommanderPickerV1
                slug={slug}
                value={commander}
                onChange={(picked) => {
                  setCommander(picked);
                  if (picked) setError(null);
                }}
              />
            </div>

            {commander ? (
              <div
                className={`mt-6 grid gap-x-10 gap-y-5 border-t border-[var(--mtg-stone-border)] pt-6 ${
                  showFullForm ? "lg:grid-cols-2" : ""
                }`}
              >
                <div className="space-y-4">
                {/* Confirms the pick with the card's own art, and gives the
                    selects column something to sit under so it does not
                    dead-end against the taller theme column. */}
                <div className="professor-mtg-card relative overflow-hidden">
                  <img
                    src={scryfallNamedArtCropUrl(commander.name, true)}
                    alt=""
                    aria-hidden
                    className="h-28 w-full object-cover object-center"
                    loading="lazy"
                    decoding="async"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[var(--mtg-stone-deep)] via-[var(--mtg-stone-deep)]/25 to-transparent" />
                  <p className="professor-mtg-title absolute bottom-2 left-3 right-3 truncate text-sm">
                    {commander.name}
                  </p>
                </div>

                {useWarTable ? (
                  <div className="space-y-2">
                    <p className="professor-mtg-body text-sm leading-relaxed">
                      At the 3D table you set four sliders (bracket, tempo, how much the deck leans on {commander.name.split(",")[0]},
                      and a price per card), watch the Professor study the commander, and see the battle plan before the
                      first pick.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowAdvanced((open) => !open)}
                      aria-expanded={showAdvanced}
                      className="professor-mtg-link text-xs"
                    >
                      {showAdvanced ? "▾" : "▸"} Advanced options: themes, win style, card preferences
                    </button>
                  </div>
                ) : null}

                {!useWarTable&&<label className="block">
                  <span className="professor-mtg-label">What theme do you want? <span className="professor-mtg-muted">Optional</span></span>
                  <textarea rows={2} maxLength={250} className="professor-mtg-input mt-2 w-full px-3 py-3 text-sm"
                    placeholder="Dwarves building treasures, with warm forge scenes. Keep it fast."
                    value={customTheme} onChange={e=>setCustomTheme(e.target.value)}/>
                  <span className="professor-mtg-muted mt-2 block text-xs">Name a creature type, art style, artist or strategy. Leave blank to let the Professor find the strongest connections.</span>
                </label>}
                {!useWarTable&&solDirectedEnabled&&<label className="block">
                  <span className="professor-mtg-label">When two cards fill the same role</span>
                  <select className="professor-mtg-input mt-2 w-full px-3 py-3 text-sm" value={fitPriority}
                    onChange={e=>setFitPriority(e.target.value as typeof fitPriority)}>
                    <option value="">Balance for my bracket</option>
                    <option value="theme">Favor my theme</option>
                    <option value="performance">Play to win · ignore artwork</option>
                  </select>
                  <span className="professor-mtg-muted mt-2 block text-xs">{fitPriority==="performance"?
                    "Keep your strategy and restrictions. Judge picks on gameplay alone.":bracket>=4?
                    "Keep fast, reliable win lines. Look for matching editions before changing cards.":bracket===1?
                    "Prioritize your story when choosing cards and illustrations.":"Balance your theme with mana, answers and ways to win."}</span>
                </label>}
                {!useWarTable ? (
                <label className="block">
                  <span className="professor-mtg-label">Target bracket</span>
                  <select
                    value={bracket}
                    onChange={(e) => setBracket(parseInt(e.target.value, 10) as CommanderBracket)}
                    className="professor-mtg-input mt-2 w-full px-3 py-3 text-sm"
                  >
                    {PROFESSOR_BREW_BRACKET_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <p className="professor-mtg-muted mt-2 text-[11px] leading-relaxed">
                    {PROFESSOR_BREW_BRACKET_OPTIONS.find((option) => option.value === bracket)?.philosophy}
                  </p>
                </label>
                ) : null}
                {leaderCheck && leaderCheck.conflicts.length>0 && (
                  <aside className="brew-spend" role="status">
                    <strong>Discuss {commander.name} with your table</strong>
                    {leaderCheck.countConflicts.length>0&&<p>This commander alone exceeds the target bracket’s allowance for {leaderCheck.gameChangers.length?"Game Changers":"permanent fast mana"}.</p>}
                    {leaderCheck.massLandDenial.length>0&&<p>Check whether the commander’s land denial fits your group’s expectations.</p>}
                    <p>Keep your selection for a house-rule draft, or change the table target before building. The finished list still needs a bracket check.</p>
                    <div className="budget-tabs">
                      {leaderCheck.minimumBracket>bracket&&<button type="button" onClick={()=>setBracket(leaderCheck.minimumBracket)}>Try bracket {leaderCheck.minimumBracket}</button>}
                      <button type="button" onClick={()=>{setCommander(null);setError(null)}}>Change commander</button>
                    </div>
                  </aside>
                )}
                {bracket===5&&buildMode&&!useWarTable&&<p className="professor-mtg-muted mt-2 text-sm">Which decks do you expect to face? Name them in Deck preferences so the Professor can plan for your table.</p>}

                {showFullForm ? (
                <>
                <p className="professor-mtg-label">Tell the Professor how you want to play</p>

                <label className="block">
                  <span className="professor-mtg-label">Playstyle</span>
                  <select
                    value={playstyleId}
                    onChange={(e) => setPlaystyleId(e.target.value)}
                    className="professor-mtg-input mt-2 w-full px-3 py-3 text-sm"
                  >
                    <option value="">{DEFAULT_PROFESSOR_PLAYSTYLE_V111.label} (default)</option>
                    {PROFESSOR_PLAYSTYLE_CHOICES_V111.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <p className="professor-mtg-muted mt-2 text-[11px] leading-relaxed">
                    {useWarTable
                      ? "Aggressive or controlling is the Tempo slider at the table; pick a style here for anything else."
                      : "How should the game feel while you're playing it?"}
                  </p>
                </label>

                <label className="block">
                  <span className="professor-mtg-label">Win preference</span>
                  <select
                    value={winPreferenceId}
                    onChange={(e) => setWinPreferenceId(e.target.value)}
                    className="professor-mtg-input mt-2 w-full px-3 py-3 text-sm"
                  >
                    <option value="">Let Professor choose (default)</option>
                    {PROFESSOR_WIN_PREFERENCE_CHOICES_V111.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>

                {!useWarTable ? (
                <label className="block">
                  <span className="professor-mtg-label">Commander style</span>
                  <select
                    value={commanderStyleId}
                    onChange={(e) => setCommanderStyleId(e.target.value)}
                    className="professor-mtg-input mt-2 w-full px-3 py-3 text-sm"
                  >
                    <option value="">Let Professor decide (default)</option>
                    {PROFESSOR_COMMANDER_STYLE_CHOICES_V111.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <p className="professor-mtg-muted mt-2 text-[11px] leading-relaxed">
                    How much should the deck depend on and revolve around the commander?
                  </p>
                </label>
                ) : null}
                </>
                ) : null}
                </div>

                {showFullForm ? (
                <div className="space-y-4">
                <div className="block">
                  <span className="professor-mtg-label">Strategy / theme</span>
                  <p className="professor-mtg-muted mt-1 text-[11px] leading-relaxed">
                    Optional — pick up to {MAX_PROFESSOR_DECK_THEME_SELECTIONS_V111}, or let Professor decide.
                    Professor will combine compatible themes into one coherent strategy.
                  </p>
                  <div className="mt-3 space-y-3">
                    <button
                      type="button"
                      onClick={enableProfessorThemes}
                      className={`w-full rounded-lg border px-4 py-2.5 text-left text-sm transition ${
                        professorChoosesThemes
                          ? "border-[var(--accent-lo)] bg-[var(--accent-wash)] text-[var(--text-hi)]"
                          : "border-[var(--mtg-stone-border)] text-[var(--mtg-parchment-muted)] hover:border-[var(--mtg-gold)]/60"
                      }`}
                    >
                      ✨ Let Professor choose
                    </button>
                    {renderThemeGrid(PROFESSOR_DECK_THEME_FEATURED_V111)}
                    {showMoreThemes ? renderThemeGrid(PROFESSOR_DECK_THEME_MORE_V111) : null}
                    <button
                      type="button"
                      onClick={() => setShowMoreThemes((v) => !v)}
                      className="professor-mtg-link text-xs"
                    >
                      {showMoreThemes ? "Show fewer themes" : "More themes…"}
                    </button>
                    {themeLimitReached ? (
                      <p className="text-[11px] text-amber-200/80">
                        Too many themes can dilute the deck&apos;s strategy — {MAX_PROFESSOR_DECK_THEME_SELECTIONS_V111}{" "}
                        selected.
                      </p>
                    ) : null}
                  </div>
                </div>

                {solDirectedEnabled ? (
                  <>
                  {buildMode&&!useWarTable&&<ProfessorBudget value={budget} onChange={setBudget}/>}
                  <label className="block">
                    <span className="professor-mtg-label">Deck preferences</span>
                    <textarea
                      value={deckPreferencesText}
                      onChange={(e) => setDeckPreferencesText(e.target.value)}
                      placeholder="e.g. mono white only, no infinite combos, tribal cats, prioritize removal"
                      rows={2}
                      className="professor-mtg-input mt-2 w-full px-3 py-3 text-sm"
                    />
                    <p className="professor-mtg-muted mt-2 text-[11px] leading-relaxed">
                      Optional. The Professor keeps these in mind for every card he offers
                      {useWarTable ? ", and you can change them at the table by telling him" : ""}.
                    </p>
                  </label>
                  </>
                ) : null}

                {solDirectedEnabled ? (
                  <div className="block">
                    <button
                      type="button"
                      onClick={() => setShowAdvancedCardPreferences((open) => !open)}
                      className="professor-mtg-link text-xs"
                    >
                      {showAdvancedCardPreferences ? "▾" : "▸"} Advanced Card Preferences
                    </button>
                    {showAdvancedCardPreferences ? (
                      <div className="mt-3 space-y-4 rounded-lg border border-[var(--mtg-stone-border)]/70 px-3 py-3">
                        <p className="professor-mtg-muted text-[11px] leading-relaxed">
                          Soft steering only. Leave closed and Professor chooses the optimal functions. These are not
                          hard requirements unless you also write them into Deck preferences.
                        </p>
                        <div>
                          <span className="professor-mtg-label">Prefer</span>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {PROFESSOR_SEMANTIC_PREFER_CHOICES_V111.map((choice) => {
                              const selected = preferSemanticIds.includes(choice.id);
                              return (
                                <ThemeChip
                                  key={`prefer-${choice.id}`}
                                  label={choice.label}
                                  selected={selected}
                                  onClick={() =>
                                    setPreferSemanticIds((ids) =>
                                      selected ? ids.filter((id) => id !== choice.id) : [...ids, choice.id],
                                    )
                                  }
                                />
                              );
                            })}
                          </div>
                        </div>
                        <div>
                          <span className="professor-mtg-label">Avoid</span>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {PROFESSOR_SEMANTIC_AVOID_CHOICES_V111.map((choice) => {
                              const selected = avoidSemanticIds.includes(choice.id);
                              return (
                                <ThemeChip
                                  key={`avoid-${choice.id}`}
                                  label={choice.label}
                                  selected={selected}
                                  onClick={() =>
                                    setAvoidSemanticIds((ids) =>
                                      selected ? ids.filter((id) => id !== choice.id) : [...ids, choice.id],
                                    )
                                  }
                                />
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                </div>
                ) : null}
              </div>
            ) : null}

            <div className="mt-8 flex flex-col gap-3">
              <button
                type="button"
                disabled={
                  !commander ||
                  authLoading || loading ||
                  (setupMode === "optimize" && !importPreview?.canOptimize)
                }
                onClick={() => void buildDeck()}
                className="professor-mtg-btn professor-mtg-btn--primary w-full px-6 py-4 text-sm"
              >
                {loading
                  ? setupMode === "optimize"
                    ? "Saving your deck…"
                    : solDirectedEnabled
                      ? "Entering the chamber…"
                      : "Starting professors…"
                  : setupMode === "optimize"
                    ? "Save and have the Professor review it"
                    : useWarTable
                      ? "Take it to the 3D table"
                      : "Build with the Professor"}
              </button>
              <p className="professor-mtg-muted text-center text-xs italic">
                {setupMode === "optimize"
                  ? "Saved to My decks. The Professor grades it and suggests swaps; you choose which to apply."
                  : useWarTable
                    ? "Set the plan with four sliders, let the Professor study your commander, then pick each card rank by rank"
                    : "The Professor builds the list from the plan on this page. Switch to the 3D deck builder to pick at the table."}
              </p>
            </div>

            {error ? (
              <p className="professor-mtg-muted mt-4 border border-red-900/40 bg-red-950/20 px-3 py-2 text-sm text-red-300/90">
                {error}
              </p>
            ) : null}
          </div>
        </div>
      </main>
    </ProfessorMtgPageShell>
  );
}
