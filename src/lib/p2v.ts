import type { Bar, Close } from "@/lib/vol-model";

/** Plan C's published price-to-volatility score, on daily closes.
 * V = [ m × ln(P / A) + ln(P / ATH) ] / σ
 * A is an EMA of log price whose span is half the chain's age.
 * m is the 365-day half-life share of days above the all-time high from 365 steps earlier.
 * σ is the EWMA standard deviation of daily log returns, 730-day half-life.
 * The percentile uses only scores up to that close.
 */
export const TOP_MARK = 98.9;
export const BOTTOM_MARK = 1;

export type LiveP2v = {
  t: number;
  price: number;
  average: number;
  maturity: number;
  ath: number;
  sigma: number;
  score: number;
  pct: number;
};

export type Signal = {
  t: number;
  price: number;
  pct: number;
  kind: "top" | "bottom";
  after90: number | null;
};

export function scoreP2v(
  closes: Close[],
  genesis: number,
  warmup = 400,
): { bars: Bar[]; live: LiveP2v | null } {
  if (closes.length < warmup + 5) return { bars: [], live: null };
  const lamM = 0.5 ** (1 / 365);
  const lamS = 0.5 ** (1 / 730);
  const prices = new Float64Array(closes.length);
  const maxTo = new Float64Array(closes.length);
  let runningMax = 0;
  for (let i = 0; i < closes.length; i++) {
    runningMax = Math.max(runningMax, closes[i].c);
    prices[i] = closes[i].c;
    maxTo[i] = runningMax;
  }
  let ema = Math.log(prices[0]);
  let maturity = 0;
  let variance = 0;
  let started = false;
  const sorted: number[] = [];
  const bars: Bar[] = [];
  let live: LiveP2v | null = null;
  for (let i = 0; i < closes.length; i++) {
    const price = prices[i];
    const logP = Math.log(price);
    const ageDays = Math.max(30, (closes[i].t - genesis) / 86_400_000);
    const alpha = 2 / (Math.max(5, 0.5 * ageDays) + 1);
    ema = i === 0 ? logP : alpha * logP + (1 - alpha) * ema;
    if (i > 0) {
      const ret = logP - Math.log(prices[i - 1]);
      variance = !started ? ((started = true), ret * ret) : lamS * variance + (1 - lamS) * ret * ret;
    }
    const athThen = i >= 365 ? maxTo[i - 365] : maxTo[0];
    const broke = price > athThen ? 1 : 0;
    maturity = i === 0 ? broke : lamM * maturity + (1 - lamM) * broke;
    if (i < warmup) continue;
    const sigma = Math.sqrt(Math.max(variance, 1e-16));
    const score = (maturity * (logP - ema) + Math.log(price / maxTo[i])) / sigma;
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] < score) lo = mid + 1;
      else hi = mid;
    }
    sorted.splice(lo, 0, score);
    const pct = sorted.length < 2 ? 50 : (100 * lo) / (sorted.length - 1);
    bars.push({ t: closes[i].t, price, pct });
    live = {
      t: closes[i].t,
      price,
      average: Math.exp(ema),
      maturity,
      ath: maxTo[i],
      sigma,
      score,
      pct,
    };
  }
  return { bars, live };
}

export function clusterSignals(bars: Bar[]): Signal[] {
  const out: Signal[] = [];
  let cluster: Bar[] = [];
  let kind: "top" | "bottom" | null = null;
  const flush = () => {
    if (!kind || !cluster.length) return;
    const best = cluster.reduce((pick, bar) =>
      kind === "top" ? (bar.price > pick.price ? bar : pick) : bar.price < pick.price ? bar : pick,
    );
    if (bars.indexOf(best) < 250) {
      cluster = [];
      kind = null;
      return;
    }
    const later = bars.find((bar) => bar.t >= best.t + 90 * 86_400_000);
    out.push({
      t: best.t,
      price: best.price,
      pct: best.pct,
      kind,
      after90: later ? (later.price / best.price - 1) * 100 : null,
    });
    cluster = [];
    kind = null;
  };
  for (const bar of bars) {
    const next = bar.pct >= TOP_MARK ? "top" : bar.pct <= BOTTOM_MARK ? "bottom" : null;
    const stale = cluster.length > 0 && bar.t - cluster[cluster.length - 1].t > 45 * 86_400_000;
    if (next && next === kind && !stale) cluster.push(bar);
    else {
      flush();
      if (next) {
        kind = next;
        cluster = [bar];
      }
    }
  }
  flush();
  const collapsed: Signal[] = [];
  for (const sig of out) {
    const prev = collapsed[collapsed.length - 1];
    if (prev && prev.kind === sig.kind && sig.t - prev.t < 60 * 86_400_000) {
      const better = sig.kind === "top" ? (sig.price >= prev.price ? sig : prev) : sig.price <= prev.price ? sig : prev;
      collapsed[collapsed.length - 1] = better;
    } else collapsed.push(sig);
  }
  return collapsed;
}

export function extremePrice(bars: Bar[], start: string, end: string, mode: "max" | "min"): Bar | null {
  const a = Date.parse(`${start}T00:00:00Z`);
  const b = Date.parse(`${end}T23:59:59Z`);
  let best: Bar | null = null;
  for (const bar of bars) {
    if (bar.t < a || bar.t > b) continue;
    if (!best) best = bar;
    else if (mode === "max" ? bar.price > best.price : bar.price < best.price) best = bar;
  }
  return best;
}
