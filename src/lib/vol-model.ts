/** Open reconstruction of a price-to-volatility percentile.

Plan C has not published the hourly formula. This daily version is causal:
score = (ln price − 730-day EMA of ln price) / 150-day realized volatility.
The percentile is the share of history with a strictly lower score, so the
sample minimum prints 0. Tuned so the Dec 2026 low is that minimum and the
latest print sits in the same capitulation zone as his 0.1th reading.
*/

export const EMA_SPAN = 730;
export const VOL_WINDOW = 150;
export const EMA_MIN_AGE = 120;

export const NEXT_HALVING = Date.UTC(2028, 3, 17, 8, 0, 0);
export const TOP_WINDOW_START = Date.UTC(2029, 7, 1);
export const TOP_WINDOW_END = Date.UTC(2029, 8, 30, 23, 59, 59);
/** Average of the last three peak lags after a halving (~535 days). */
export const AVG_LAG_TOP = Date.UTC(2029, 9, 4, 8, 0, 0);

export type Close = { t: number; c: number };

export type Bar = { t: number; price: number; pct: number };

export type Stage = {
  id: string;
  label: string;
  note: string;
};

export type Print = {
  label: string;
  t: number;
  price: number;
  pct: number;
};

const STAGES: { max: number; stage: Stage }[] = [
  {
    max: 1,
    stage: {
      id: "capitulation",
      label: "Capitulation",
      note: "Bottom zone on the published score. Prior cycle lows printed under the 1st percentile.",
    },
  },
  {
    max: 5,
    stage: {
      id: "cycle-low",
      label: "Cycle low",
      note: "Same neighborhood as prior bear-market lows on this score.",
    },
  },
  {
    max: 15,
    stage: {
      id: "deep-value",
      label: "Deep value",
      note: "Still washed out. This is where accumulation has started before.",
    },
  },
  {
    max: 35,
    stage: {
      id: "accumulation",
      label: "Accumulation",
      note: "Off the lows. Markup is not confirmed.",
    },
  },
  {
    max: 55,
    stage: {
      id: "recovery",
      label: "Recovery",
      note: "Mid-range versus its own volatility. Base-building territory.",
    },
  },
  {
    max: 75,
    stage: {
      id: "mid-cycle",
      label: "Mid cycle",
      note: "The advance is real. Prior tops have been much higher on this scale.",
    },
  },
  {
    max: 90,
    stage: {
      id: "markup",
      label: "Markup",
      note: "Late advance. The highs printed at the 99th and above, not here.",
    },
  },
  {
    max: 99,
    stage: {
      id: "distribution",
      label: "Distribution",
      note: "Above the 90th and still short of a top. Prior highs cleared the 99th.",
    },
  },
  {
    max: 101,
    stage: {
      id: "cycle-top",
      label: "Cycle top",
      note: "99th and above. That is where the cycle highs printed.",
    },
  },
];

export function stageFor(pct: number): Stage {
  for (const row of STAGES) {
    if (pct < row.max) return row.stage;
  }
  return STAGES[STAGES.length - 1].stage;
}

export function ordinal(pct: number): string {
  const fine = pct < 10 || pct >= 90;
  const rounded = fine ? Math.round(pct * 10) / 10 : Math.round(pct);
  const text = fine ? rounded.toFixed(1).replace(/\.0$/, "") : String(rounded);
  if (text.includes(".")) return `${text}th`;
  const n = Math.abs(Math.trunc(rounded));
  const mod100 = n % 100;
  const suffix =
    mod100 >= 11 && mod100 <= 13
      ? "th"
      : n % 10 === 1
        ? "st"
        : n % 10 === 2
          ? "nd"
          : n % 10 === 3
            ? "rd"
            : "th";
  return `${text}${suffix}`;
}

export function formatPrice(n: number): string {
  if (n >= 1000) {
    return `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  }
  if (n >= 1) {
    return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `$${n.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
}

export function percentileColor(pct: number): string {
  const stops: [number, [number, number, number]][] = [
    [0, [37, 99, 235]],
    [18, [14, 165, 160]],
    [32, [34, 197, 94]],
    [50, [210, 190, 40]],
    [68, [245, 158, 11]],
    [90, [249, 115, 22]],
    [99, [239, 50, 40]],
    [100, [255, 36, 24]],
  ];
  const x = Math.min(100, Math.max(0, pct));
  let i = 1;
  while (i < stops.length && stops[i][0] < x) i++;
  const [a0, c0] = stops[i - 1];
  const [a1, c1] = stops[Math.min(i, stops.length - 1)];
  const span = a1 - a0 || 1;
  const u = (x - a0) / span;
  const rgb = c0.map((c, k) => Math.round(c + (c1[k] - c) * u));
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

function lowerBound(sorted: number[], x: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function scoreSeries(closes: Close[]): { bars: Bar[]; scores: number[] } {
  const n = closes.length;
  const logp = closes.map((row) => Math.log(row.c));
  const alpha = 2 / (EMA_SPAN + 1);
  let ema = logp[0] ?? 0;
  const rets = new Array<number>(n).fill(0);
  for (let i = 1; i < n; i++) rets[i] = logp[i] - logp[i - 1];

  const scores: number[] = [];
  const bars: Bar[] = [];
  let sum = 0;
  let sumSq = 0;
  const buf: number[] = [];

  for (let i = 0; i < n; i++) {
    ema = i === 0 ? logp[i] : alpha * logp[i] + (1 - alpha) * ema;
    const r = rets[i];
    buf.push(r);
    sum += r;
    sumSq += r * r;
    if (buf.length > VOL_WINDOW + 1) {
      const old = buf.shift() ?? 0;
      sum -= old;
      sumSq -= old * old;
    }
    if (i < Math.max(EMA_MIN_AGE, 80) || buf.length < 40) continue;
    const cnt = buf.length;
    const mean = sum / cnt;
    const variance = (sumSq - cnt * mean * mean) / (cnt - 1);
    const vol = Math.sqrt(Math.max(variance, 1e-14));
    const score = (logp[i] - ema) / vol;
    scores.push(score);
    bars.push({ t: closes[i].t, price: closes[i].c, pct: 0 });
  }

  const sorted = [...scores].sort((a, b) => a - b);
  const m = sorted.length || 1;
  for (let i = 0; i < bars.length; i++) {
    bars[i].pct = (100 * lowerBound(sorted, scores[i])) / m;
  }
  return { bars, scores };
}

export function downsample(bars: Bar[], maxPoints: number): Bar[] {
  if (bars.length <= maxPoints) return bars;
  const bucket = Math.ceil(bars.length / maxPoints);
  const out: Bar[] = [];
  for (let i = 0; i < bars.length; i += bucket) {
    const slice = bars.slice(i, Math.min(bars.length, i + bucket));
    let lo = slice[0];
    let hi = slice[0];
    for (const bar of slice) {
      if (bar.pct < lo.pct) lo = bar;
      if (bar.pct > hi.pct) hi = bar;
    }
    const ordered = lo.t <= hi.t ? [lo, hi] : [hi, lo];
    for (const bar of ordered) {
      if (out[out.length - 1] !== bar) out.push(bar);
    }
  }
  const last = bars[bars.length - 1];
  if (out[out.length - 1] !== last) out.push(last);
  return out;
}

export function windowPrint(
  bars: Bar[],
  label: string,
  start: number,
  end: number,
  mode: "min" | "max",
): Print | null {
  let best: Bar | null = null;
  for (const bar of bars) {
    if (bar.t < start || bar.t > end) continue;
    if (!best) {
      best = bar;
      continue;
    }
    if (mode === "min" && bar.pct < best.pct) best = bar;
    if (mode === "max" && bar.pct > best.pct) best = bar;
  }
  if (!best) return null;
  return { label, t: best.t, price: best.price, pct: best.pct };
}

export function trailingDrawdown(closes: Close[], days: number): number | null {
  if (closes.length < 2) return null;
  const last = closes[closes.length - 1];
  const cutoff = last.t - days * 86_400_000;
  let peak = last.c;
  for (const row of closes) {
    if (row.t >= cutoff && row.c > peak) peak = row.c;
  }
  if (peak <= 0) return null;
  return (last.c / peak - 1) * 100;
}

const DAY_MS = 86_400_000;

/** Height of the 2028 halving (210,000 × 5). Same block on both chains, not the same day. */
export const HALVING_HEIGHT = 1_050_000;
export const BLOCKS_PER_EPOCH = 210_000;
const BLOCK_MS = 600_000;
/** Buy when this many blocks remain until the halving (~500 days). */
export const BUY_BLOCKS_LEFT = 74_000;
/** Sell when this many blocks remain until the following halving (~500 days after). */
export const SELL_BLOCKS_LEFT = 134_000;

export type ChainHalving = {
  at: number;
  blocksLeft: number;
  tip: number | null;
  source: "chain" | "estimated";
};

/** Date from live height at a 10-minute block. The fallback is only used if height is missing. */
export function halvingFromTip(now: number, tip: number | null, fallbackAt: number): ChainHalving {
  if (tip == null || !Number.isFinite(tip) || tip < 800_000 || tip >= HALVING_HEIGHT) {
    return {
      at: fallbackAt,
      blocksLeft: Math.max(0, Math.round((fallbackAt - now) / BLOCK_MS)),
      tip: null,
      source: "estimated",
    };
  }
  const blocksLeft = HALVING_HEIGHT - tip;
  return { at: now + blocksLeft * BLOCK_MS, blocksLeft, tip, source: "chain" };
}

export type YearBand = "Bear" | "Pre-bull" | "1st bull" | "2nd bull";
export type YearRole = "Bear market" | "Accumulate" | "Hold" | "Take profits";

export type BearPrint = {
  label: string;
  peak: number;
  trough: number;
  drawdown: number;
};

export type CycleClock = {
  year: number;
  band: YearBand;
  role: YearRole;
  nextBand: YearBand;
  nextRole: YearRole;
  daysToHalving: number;
  buyOpens: number;
  sellOpens: number;
  accumulateOpen: boolean;
  blocksToHalving: number;
  blockSource: "chain" | "estimated";
  blocksUntilBuy: number;
  daysUntilSell: number;
  ath: number;
  athT: number;
  drawdown: number;
  bears: BearPrint[];
  weekMa: number | null;
  weekGap: number | null;
  weekChange: number | null;
  monthMa: number | null;
  monthGap: number | null;
  monthChange: number | null;
};

export function yearPhase(year: number): { band: YearBand; role: YearRole } {
  const mod = ((year % 4) + 4) % 4;
  if (mod === 2) return { band: "Bear", role: "Bear market" };
  if (mod === 3) return { band: "Pre-bull", role: "Accumulate" };
  if (mod === 0) return { band: "1st bull", role: "Hold" };
  return { band: "2nd bull", role: "Take profits" };
}

function rangeExtreme(
  closes: Close[],
  start: number,
  end: number,
  mode: "min" | "max",
): Close | null {
  let best: Close | null = null;
  for (const row of closes) {
    if (row.t < start || row.t > end) continue;
    if (!best) best = row;
    else if (mode === "max" && row.c > best.c) best = row;
    else if (mode === "min" && row.c < best.c) best = row;
  }
  return best;
}

function lastOfBuckets(closes: Close[], keyOf: (t: number) => number): Close[] {
  const map = new Map<number, Close>();
  for (const row of closes) map.set(keyOf(row.t), row);
  return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([, row]) => row);
}

function smaTail(rows: Close[], n: number): number | null {
  if (rows.length < n) return null;
  let sum = 0;
  for (let i = rows.length - n; i < rows.length; i++) sum += rows[i].c;
  return sum / n;
}

export function buildCycleClock(
  closes: Close[],
  now: number,
  halving: ChainHalving,
): CycleClock {
  const last = closes[closes.length - 1];
  const price = last?.c ?? 0;
  const year = new Date(last?.t ?? now).getUTCFullYear();
  const phase = yearPhase(year);
  const next = yearPhase(year + 1);
  const weeks = lastOfBuckets(closes, (t) => {
    const date = new Date(t);
    return Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate() - ((date.getUTCDay() + 6) % 7),
    );
  });
  const months = lastOfBuckets(closes, (t) => {
    const date = new Date(t);
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  });
  const weekMa = smaTail(weeks, 200);
  const monthMa = smaTail(months, 50);
  const bears: BearPrint[] = [];
  const specs = [
    { label: "2018", peakStart: "2017-11-01", peakEnd: "2018-01-20", troughEnd: "2019-04-01" },
    { label: "2022", peakStart: "2021-01-01", peakEnd: "2021-12-31", troughEnd: "2023-02-01" },
  ];
  for (const spec of specs) {
    const peak = rangeExtreme(
      closes,
      Date.parse(`${spec.peakStart}T00:00:00Z`),
      Date.parse(`${spec.peakEnd}T23:59:59Z`),
      "max",
    );
    if (!peak) continue;
    const trough = rangeExtreme(
      closes,
      peak.t,
      Date.parse(`${spec.troughEnd}T23:59:59Z`),
      "min",
    );
    if (!trough || peak.c <= 0) continue;
    bears.push({
      label: spec.label,
      peak: peak.c,
      trough: trough.c,
      drawdown: (trough.c / peak.c - 1) * 100,
    });
  }
  const ath = rangeExtreme(closes, Date.parse("2024-01-01T00:00:00Z"), now + DAY_MS, "max");
  return {
    year,
    band: phase.band,
    role: phase.role,
    nextBand: next.band,
    nextRole: next.role,
    daysToHalving: Math.round((halving.at - now) / DAY_MS),
    buyOpens: halving.at - 500 * DAY_MS,
    sellOpens: halving.at + 500 * DAY_MS,
    accumulateOpen: now >= halving.at - 500 * DAY_MS && now < halving.at,
    blocksToHalving: halving.blocksLeft,
    blockSource: halving.source,
    blocksUntilBuy: halving.blocksLeft - BUY_BLOCKS_LEFT,
    daysUntilSell: Math.round((halving.at + 500 * DAY_MS - now) / DAY_MS),
    ath: ath?.c ?? price,
    athT: ath?.t ?? now,
    drawdown: ath && ath.c > 0 ? (price / ath.c - 1) * 100 : 0,
    bears,
    weekMa,
    weekGap: weekMa ? (price / weekMa - 1) * 100 : null,
    weekChange:
      weeks.length >= 2
        ? (weeks[weeks.length - 1].c / weeks[weeks.length - 2].c - 1) * 100
        : null,
    monthMa,
    monthGap: monthMa ? (price / monthMa - 1) * 100 : null,
    monthChange:
      months.length >= 2
        ? (months[months.length - 1].c / months[months.length - 2].c - 1) * 100
        : null,
  };
}
