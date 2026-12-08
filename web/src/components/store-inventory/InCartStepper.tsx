"use client";

/** "In cart  − 1 +" — replaces an Add button once the card is in the cart. */
export function InCartStepper({
  name,
  quantity,
  max,
  onChange,
  className = "",
}: {
  name: string;
  quantity: number;
  max: number;
  onChange: (next: number) => void;
  className?: string;
}) {
  return (
    <div
      className={`flex min-h-8 w-full items-center justify-between gap-1 rounded-lg border border-[var(--accent,#F2913D)] bg-[var(--accent-wash,rgba(242,145,61,0.1))] px-1.5 text-[13px] font-semibold text-[var(--text-hi,#f4efe6)] sm:min-h-11 ${className}`}
    >
      <span className="pl-1">In cart</span>
      <span className="flex items-center gap-1">
        <button
          type="button"
          aria-label={`One fewer ${name}`}
          className="flex h-7 w-7 items-center justify-center rounded-md border border-neutral-600 text-base leading-none hover:bg-neutral-800"
          onClick={(event) => {
            event.stopPropagation();
            onChange(quantity - 1);
          }}
        >
          −
        </button>
        <span className="w-5 text-center" aria-live="polite">
          {quantity}
        </span>
        <button
          type="button"
          aria-label={`One more ${name}`}
          disabled={quantity >= max}
          className="flex h-7 w-7 items-center justify-center rounded-md border border-neutral-600 text-base leading-none hover:bg-neutral-800 disabled:opacity-30"
          onClick={(event) => {
            event.stopPropagation();
            onChange(quantity + 1);
          }}
        >
          +
        </button>
      </span>
    </div>
  );
}
