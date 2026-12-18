import { useState } from "react";
import {
  BINDER_TYPES,
  binderTypes,
  type BinderType,
  type BinderTypeInfo,
} from "@/lib/collection/binder-card-type";
import "./binder-card-types.css";

export function BinderCardLabel({ info }: { info: BinderTypeInfo }) {
  const [label] = binderTypes(info);
  const detail = info.typeLine && info.typeLine !== label ? label + " · " + info.typeLine : label;
  return (
    <span className="binder-type" data-type={label} title={detail}>
      {label}
    </span>
  );
}

export function BinderTypeFilters({
  available,
  selected = [],
  onChange,
}: {
  available: ReadonlySet<BinderType>;
  selected?: string[];
  onChange: (types: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="binder-type-picker">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg
          width="17"
          height="17"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M2 5h16M5 10h10M8 15h4" />
        </svg>
        Card type{selected.length > 0 && " · " + selected.length}
        <span aria-hidden="true">{open ? "⌃" : "⌄"}</span>
      </button>
      {(open || selected.length > 0) && (
        <div role="group" aria-label="Filter by card type" className="binder-type-options">
          {BINDER_TYPES.map((type) => {
            const active = selected.includes(type);
            if (!active && (!open || !available.has(type))) return null;
            return (
              <button
                key={type}
                data-type={type}
                type="button"
                aria-pressed={active}
                onClick={() => onChange(active ? selected.filter((t) => t !== type) : [...selected, type])}
              >
                <span aria-hidden="true">{active ? "✓" : ""}</span>
                {type}
              </button>
            );
          })}
          {selected.length > 0 && (
            <button type="button" className="binder-type-reset" onClick={() => onChange([])}>
              Clear types
            </button>
          )}
          {open && <small>Matches any selected type, including other faces and secondary types.</small>}
        </div>
      )}
    </div>
  );
}
