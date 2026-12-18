function choose(n: number, k: number) {
  if (k < 0 || k > n) return 0;
  let p = 1;
  for (let i = 1; i <= k; i++) p = (p * (n - i + 1)) / i;
  return p;
}
export function chance(n: number, k: number, draw: number, min: number, max = draw) {
  if (n < draw || k > n || k < 0) return null;
  let sum = 0;
  for (let i = min; i <= max; i++) sum += choose(k, i) * choose(n - k, draw - i);
  return Math.round((sum * 1000) / choose(n, draw)) / 10;
}
// Two disjoint sets in a single draw. Multiplying marginal odds would treat the same slot as two cards.
function setupProbability(n: number, lands: number, ramp: number, draw = 9) {
  if (![n, lands, ramp, draw].every((x) => Number.isInteger(x) && x >= 0) || n < draw || lands + ramp > n)
    return null;
  let ways = 0;
  for (let l = 2; l < draw; l++)
    for (let r = 1; r <= draw - l; r++) {
      ways += choose(lands, l) * choose(ramp, r) * choose(n - lands - ramp, draw - l - r);
    }
  return ways / choose(n, draw);
}

export function landAndRamp(n: number, lands: number, ramp: number, draw = 9) {
  const p = setupProbability(n, lands, ramp, draw);
  return p === null ? null : Math.round(1000 * p) / 10;
}

// P(setup by nine, follow-up by thirteen) = P(setup) − P(no follow-up) P(setup | no follow-up).
// Given no follow-up, the first nine are uniform in the smaller population.
// Exclude any accelerators from the follow-up bucket so the cards always occupy distinct slots.
export function setupThenPayoff(
  n: number,
  lands: number,
  ramp: number,
  payoffs: number,
  early = 9,
  late = 13,
) {
  const p = setupProbability(n, lands, ramp, early);
  if (
    p == null ||
    ![late, payoffs].every(Number.isInteger) ||
    late < early ||
    late > n ||
    payoffs < 0 ||
    lands + ramp + payoffs > n
  )
    return null;
  const miss = choose(n - payoffs, late) / choose(n, late);
  const conditional = setupProbability(n - payoffs, lands, ramp, early) ?? 0;
  return Math.round(1000 * (p - miss * conditional)) / 10;
}
