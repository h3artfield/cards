"use client";

import { useMemo, useState } from "react";
import type { SemanticMapFilters, SemanticMapPoint } from "@/lib/semantic-visualization/types";
import { PRIMITIVE_ACTION_TYPES } from "@/lib/deck-builder/golden-catalog/oracle-action-taxonomy";
import { DERIVED_ROLE_NAMES } from "@/lib/semantic-visualization/derived-features-v1";

const CARD_TYPES = [
  "Creature",
  "Instant",
  "Sorcery",
  "Artifact",
  "Enchantment",
  "Planeswalker",
  "Land",
  "Battle",
  "Kindred",
];

const ABILITY_TYPES = [
  "triggered",
  "activated",
  "static",
  "replacement",
  "modal",
  "loyalty",
  "spell_effect",
];

const ZONES = ["hand", "library", "graveyard", "battlefield", "exile", "stack"];
const SEMANTIC_OWNERS = ["source_card", "granted_object", "created_object", "granted_ability"];

function ToggleChip({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded px-2 py-1 text-xs ${active ? "bg-amber-700 text-white" : "bg-neutral-800 text-neutral-300"}`}
    >
      {label}
    </button>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-neutral-800 px-3 py-3">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">{title}</h3>
      {children}
    </section>
  );
}

function MapPicker({ points, label, value, onPick }: {
  points: SemanticMapPoint[];
  label: string;
  value?: string;
  onPick: (id?: string) => void;
}) {
  const [query, setQuery] = useState("");
  const selected = useMemo(() => value && points.find((p) => p.oracleId === value), [value, points]);
  const results = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return [];
    const matches = [];
    for (const p of points) {
      if (p.name.toLowerCase().includes(term)) matches.push(p);
      if (matches.length === 12) break;
    }
    return matches;
  }, [query, points]);
  return (
    <div className="my-2 text-xs">
      {selected ? (
        <button type="button" className="text-left text-amber-200" aria-label={"Clear " + label + ", " + selected.name} onClick={() => onPick(undefined)}>
          {selected.name} ×
        </button>
      ) : (
        <input aria-label={label} placeholder={label} value={query} onChange={(e) => setQuery(e.target.value)}
          className="w-full rounded border border-neutral-700 bg-neutral-900 px-2 py-1" />
      )}
      {results.length > 0 && !selected && (
        <div className="mt-1 max-h-32 overflow-auto rounded border border-neutral-800">
          {results.map((p) => (
            <button key={p.oracleId} type="button" onClick={() => { setQuery(""); onPick(p.oracleId); }}
              className="block w-full px-2 py-1 text-left hover:bg-neutral-800">{p.name}</button>
          ))}
        </div>
      )}
    </div>
  );
}

export function SemanticMapFiltersPanel({
  filters,
  onChange,
  points,
  onCompare,
  showEdges,
  onShowEdgesChange,
}: {
  filters: SemanticMapFilters;
  onChange: (f: SemanticMapFilters) => void;
  points: SemanticMapPoint[];
  onCompare: () => void;
  showEdges: {
    semanticNeighbors: boolean;
    sharedActions: boolean;
    zoneFlow: boolean;
    grantedAbility: boolean;
  };
  onShowEdgesChange: (v: typeof showEdges) => void;
}) {
  const commanders = useMemo(() => points.filter((p) => p.commanderEligible), [points]);
  const patch = (partial: Partial<SemanticMapFilters>) => onChange({ ...filters, ...partial });

  const toggleArray = (key: keyof SemanticMapFilters, value: string) => {
    const current = (filters[key] as string[]) ?? [];
    patch({
      [key]: current.includes(value) ? current.filter((x) => x !== value) : [...current, value],
    } as Partial<SemanticMapFilters>);
  };

  return (
    <aside className="w-full max-lg:max-h-80 lg:w-60 xl:w-72 2xl:w-80 shrink-0 overflow-y-auto border-r border-neutral-800 bg-neutral-950 text-sm">
      <Section title="Show">
        <div className="flex flex-wrap gap-2">
          <ToggleChip
            active={filters.showScope === "all"}
            label="All cards"
            onClick={() => patch({ showScope: "all" })}
          />
          <ToggleChip
            active={filters.showScope === "inventory"}
            label="Inventory only"
            onClick={() => patch({ showScope: "inventory" })}
          />
        </div>
      </Section>

      <Section title="Color">
        <div className="flex flex-wrap gap-2">
          {(["all", "W", "U", "B", "R", "G", "C", "multicolor"] as const).map((c) => (
            <ToggleChip
              key={c}
              active={filters.colorMode === c}
              label={c === "all" ? "All" : c === "multicolor" ? "Multi" : c}
              onClick={() => patch({ colorMode: c })}
            />
          ))}
        </div>
        <p className="mt-2 text-xs text-neutral-500">Includes color</p>
        <div className="mt-1 flex flex-wrap gap-2">
          {["W", "U", "B", "R", "G"].map((c) => (
            <ToggleChip
              key={c}
              active={filters.includesColors.includes(c)}
              label={c}
              onClick={() => toggleArray("includesColors", c)}
            />
          ))}
        </div>
      </Section>

      <Section title="Commander">
        <div className="flex flex-wrap gap-2">
          {(["all", "yes", "no"] as const).map((v) => (
            <ToggleChip
              key={v}
              active={filters.commanderEligible === v}
              label={v === "all" ? "All" : v === "yes" ? "Eligible" : "Not eligible"}
              onClick={() => patch({ commanderEligible: v })}
            />
          ))}
        </div>
        <MapPicker points={commanders} label="Choose commander" value={filters.commanderOracleId}
          onPick={(commanderOracleId) => patch({ commanderOracleId })} />
      </Section>

      <Section title="Center on commander">
        <MapPicker points={commanders} label="Find commander" value={filters.centerCommanderOracleId}
          onPick={(centerCommanderOracleId) => patch({
            centerCommanderOracleId, commanderOracleId: centerCommanderOracleId, neighborLimit: filters.neighborLimit ?? 20,
          })} />
        <div className="mt-2 flex flex-wrap gap-1">
          {[3, 5, 10, 20].map((n) => (
            <ToggleChip
              key={n}
              active={filters.neighborLimit === n}
              label={`Top ${n}`}
              onClick={() => patch({ neighborLimit: n })}
            />
          ))}
        </div>
      </Section>

      <Section title="Card type">
        <div className="flex flex-wrap gap-1">
          {CARD_TYPES.map((t) => (
            <ToggleChip
              key={t}
              active={filters.cardTypes.includes(t)}
              label={t}
              onClick={() => toggleArray("cardTypes", t)}
            />
          ))}
        </div>
        <input
          value={filters.subtypeQuery ?? ""}
          onChange={(e) => patch({ subtypeQuery: e.target.value })}
          placeholder="Subtype search (Elf, Equipment…)"
          className="mt-2 w-full rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-xs"
        />
      </Section>

      <Section title="Mana value">
        <div className="flex items-center gap-2 text-xs">
          <input
            type="number"
            min={0}
            max={20}
            value={filters.manaValueMin}
            onChange={(e) => patch({ manaValueMin: parseInt(e.target.value, 10) || 0 })}
            className="w-14 rounded border border-neutral-700 bg-neutral-900 px-1 py-1"
          />
          <span>to</span>
          <input
            type="number"
            min={0}
            max={99}
            value={filters.manaValueMax}
            onChange={(e) => patch({ manaValueMax: parseInt(e.target.value, 10) || 99 })}
            className="w-14 rounded border border-neutral-700 bg-neutral-900 px-1 py-1"
          />
        </div>
      </Section>

      <Section title="Semantic action">
        <div className="mb-2 flex gap-2">
          <ToggleChip
            active={filters.semanticActionMode === "any"}
            label="ANY"
            onClick={() => patch({ semanticActionMode: "any" })}
          />
          <ToggleChip
            active={filters.semanticActionMode === "all"}
            label="ALL"
            onClick={() => patch({ semanticActionMode: "all" })}
          />
        </div>
        <div className="flex max-h-40 flex-wrap gap-1 overflow-y-auto">
          {PRIMITIVE_ACTION_TYPES.map((a) => (
            <ToggleChip
              key={a}
              active={filters.semanticActions.includes(a)}
              label={a.replace(/_/g, " ")}
              onClick={() => toggleArray("semanticActions", a)}
            />
          ))}
        </div>
      </Section>

      <Section title="Ability structure">
        <div className="flex flex-wrap gap-1">
          {ABILITY_TYPES.map((a) => (
            <ToggleChip
              key={a}
              active={filters.abilityTypes.includes(a)}
              label={a}
              onClick={() => toggleArray("abilityTypes", a)}
            />
          ))}
        </div>
      </Section>

      <Section title="Zone interaction">
        <div className="flex flex-wrap gap-1">
          {ZONES.map((z) => (
            <ToggleChip
              key={z}
              active={filters.zones.includes(z)}
              label={z}
              onClick={() => toggleArray("zones", z)}
            />
          ))}
        </div>
      </Section>

      <Section title="Semantic owner">
        <div className="flex flex-wrap gap-1">
          {SEMANTIC_OWNERS.map((o) => (
            <ToggleChip
              key={o}
              active={filters.semanticOwners.includes(o)}
              label={o.replace(/_/g, " ")}
              onClick={() => toggleArray("semanticOwners", o)}
            />
          ))}
        </div>
      </Section>

      <Section title="Parser quality">
        <div className="flex flex-wrap gap-1">
          {(
            [
              ["all", "All"],
              ["publishable", "Publishable"],
              ["needs_review", "Needs review"],
              ["quarantined", "Quarantined"],
            ] as const
          ).map(([v, label]) => (
            <ToggleChip
              key={v}
              active={filters.qualityFilter === v}
              label={label}
              onClick={() => patch({ qualityFilter: v })}
            />
          ))}
        </div>
      </Section>

      <Section title="Deckbuilding functions (derived)">
        <div className="flex max-h-48 flex-wrap gap-1 overflow-y-auto">
          {DERIVED_ROLE_NAMES.map((role) => (
            <ToggleChip
              key={role}
              active={filters.derivedRoles.includes(role)}
              label={role.replace(/_/g, " ")}
              onClick={() => toggleArray("derivedRoles", role)}
            />
          ))}
        </div>
        <p className="mt-2 text-[10px] text-neutral-500">
          Derived roles are visualization-only — not canonical Oracle truth.
        </p>
      </Section>

      <Section title="Compare two cards">
        <MapPicker points={points} label="Find card A" value={filters.compareA} onPick={(compareA) => patch({ compareA })} />
        <MapPicker points={points} label="Find card B" value={filters.compareB} onPick={(compareB) => patch({ compareB })} />
        <button
          type="button"
          disabled={!filters.compareA || !filters.compareB || filters.compareA === filters.compareB}
          onClick={onCompare}
          className="rounded bg-neutral-800 px-2 py-1 text-xs text-white hover:bg-neutral-700"
        >
          Compare
        </button>
      </Section>

      <Section title="Connections · up to 12 per selection">
        <div className="space-y-1 text-xs">
          {(
            [
              ["semanticNeighbors", "Semantic neighbors"],
              ["sharedActions", "Shared actions"],
              ["zoneFlow", "Shared zones"],
              ["grantedAbility", "Shared grant owner"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={showEdges[key]}
                onChange={(e) => onShowEdgesChange({ ...showEdges, [key]: e.target.checked })}
              />
              {label}
            </label>
          ))}
        </div>
      </Section>

      <div className="px-3 py-4 text-[10px] text-neutral-600">
        Nearby dots suggest similar cards. Compare checks the full features. Arrows show possible interactions.
      </div>
    </aside>
  );
}
