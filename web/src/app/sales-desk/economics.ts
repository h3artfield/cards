export type Inputs = {
  contribution: number;
  months: number;
  onboarding: number;
  tools: number;
  quote: number;
};
export type Funnel = { demos: number; signup: number; active: number; paid: number; retained: number };

export function estimate(inputs: Inputs, agentCap: number, budget: number | null) {
  const cash = budget ?? (inputs.quote || null);
  const total = cash == null ? null : cash + agentCap + inputs.tools;
  const ceiling = Math.max(
    0,
    Math.round((inputs.contribution * inputs.months - inputs.onboarding) * 100) / 100,
  );
  const required =
    total == null || !ceiling
      ? null
      : Math.max(1, Math.ceil(Math.round(total * 100) / Math.round(ceiling * 100)));
  return { cash, total, ceiling, required };
}

export function countInput(value: string, integer = false) {
  const n = Number(value);
  return !Number.isFinite(n)
    ? 0
    : Math.min(1000000, Math.max(0, integer ? Math.floor(n) : Math.round(n * 100) / 100));
}
export function validCohort(f: Funnel) {
  return f.retained <= Math.min(f.active, f.paid) && Math.max(f.active, f.paid) <= f.signup;
}
