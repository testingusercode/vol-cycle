import { createServerFn } from "@tanstack/react-start";
import { readTape, writeTape } from "@/lib/cycle-store";
import {
  AVG_LAG_TOP,
  buildCycleClock,
  downsample,
  formatPrice,
  halvingFromTip,
  NEXT_HALVING,
  ordinal,
  scoreSeries,
  stageFor,
  TOP_WINDOW_END,
  TOP_WINDOW_START,
  trailingDrawdown,
  windowPrint,
  type ChainHalving,
  type Close,
  type CycleClock,
  type Print,
  type Stage,
} from "@/lib/vol-model";
import { clusterSignals, extremePrice, scoreP2v, type LiveP2v, type Signal } from "@/lib/p2v";

export type AssetSnap = {
  id: "BTC" | "BCH";
  name: string;
  price: number;
  priceLabel: string;
  percentile: number;
  percentileLabel: string;
  stage: Stage;
  asOf: number;
  change24: number | null;
  drawdown: number | null;
  samples: number;
  listedAt: number;
  series: { t: number; price: number; pct: number }[];
  prints: Print[];
  anchors: { label: string; t: number; price: number; pct: number; kind: "top" | "bottom" }[];
  live: LiveP2v | null;
  signals: Signal[];
};

export type CycleSnapshot = {
  fetchedAt: number;
  btc: AssetSnap;
  bch: AssetSnap;
  nextHalving: number;
  btcHalving: ChainHalving;
  bchHalving: ChainHalving;
  topWindowStart: number;
  topWindowEnd: number;
  avgLagTop: number;
  clock: CycleClock;
  bchChart: BchHalvingChart;
  mvrv: MvrvSnap | null;
  btcPhase: PhaseCandle[];
  bchPhase: PhaseCandle[];
};

export type MvrvPoint = { t: number; mcap: number; realized: number; z: number };

export type MvrvSnap = {
  points: MvrvPoint[];
  z: number;
  asOf: number;
  realizedPrice: number;
  priceAt036: number;
  lows: { year: string; z: number; t: number }[];
};

export type PhaseCandle = { t: number; o: number; h: number; l: number; c: number; rsi: number };

const BTC_HALVINGS = [Date.UTC(2012, 10, 28), Date.UTC(2016, 6, 9), Date.UTC(2020, 4, 11), Date.UTC(2024, 3, 20)];

function withRsi(rows: Ohlc[]): PhaseCandle[] {
  const period = 14;
  const rsi = new Array<number>(rows.length).fill(50);
  if (rows.length > period) {
    let gain = 0;
    let loss = 0;
    for (let i = 1; i <= period; i++) {
      const delta = rows[i].c - rows[i - 1].c;
      if (delta >= 0) gain += delta;
      else loss -= delta;
    }
    gain /= period;
    loss /= period;
    rsi[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    for (let i = period + 1; i < rows.length; i++) {
      const delta = rows[i].c - rows[i - 1].c;
      gain = (gain * (period - 1) + Math.max(delta, 0)) / period;
      loss = (loss * (period - 1) + Math.max(-delta, 0)) / period;
      rsi[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    }
  }
  return rows.map((row, i) => ({ ...row, rsi: rsi[i] }));
}

async function buildPhase(symbol: string, period1: number): Promise<PhaseCandle[]> {
  const rows = await fetchYahooOhlc("1wk", period1, symbol);
  return withRsi(rows);
}

export type BchWeek = { t: number; o: number; h: number; l: number; c: number; px: number };

export type BchZone = {
  kind: "buy" | "sell";
  start: number;
  end: number;
  at: number;
  price: number;
  pct: number;
  days: number;
};

export type BchHalvingChart = {
  weeks: BchWeek[];
  halvings: number[];
  zones: BchZone[];
};

const BCH_PAST_HALVINGS = [Date.UTC(2020, 3, 8), Date.UTC(2024, 3, 4)];

const TTL_MS = 4 * 60 * 1000;

let cache: { at: number; data: CycleSnapshot } | null = null;

type YahooChart = {
  chart?: {
    result?: Array<{
      timestamp?: number[];
      indicators?: { quote?: Array<{ close?: Array<number | null> }> };
      meta?: { regularMarketPrice?: number };
    }>;
    error?: { description?: string } | null;
  };
};

async function fetchYahoo(symbol: string, period1: number): Promise<Close[]> {
  const period2 = Math.floor(Date.now() / 1000) + 86_400;
  const path = `/v8/finance/chart/${symbol}?period1=${period1}&period2=${period2}&interval=1d`;
  const hosts = [
    "https://query1.finance.yahoo.com",
    "https://query2.finance.yahoo.com",
  ];
  let last = "no response";
  for (const host of hosts) {
    try {
      const res = await fetch(`${host}${path}`, {
        headers: { accept: "application/json", "user-agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) {
        last = `${res.status}`;
        continue;
      }
      const body = (await res.json()) as YahooChart;
      const result = body.chart?.result?.[0];
      const stamps = result?.timestamp;
      const closes = result?.indicators?.quote?.[0]?.close;
      if (!stamps || !closes || stamps.length < 200) {
        last = body.chart?.error?.description ?? "short history";
        continue;
      }
      const rows: Close[] = [];
      for (let i = 0; i < stamps.length; i++) {
        const c = closes[i];
        if (c == null || !Number.isFinite(c) || c <= 0) continue;
        rows.push({ t: stamps[i] * 1000, c });
      }
      const live = result?.meta?.regularMarketPrice;
      if (live && Number.isFinite(live) && live > 0 && rows.length) {
        const lastRow = rows[rows.length - 1];
        const sameDay =
          new Date(lastRow.t).toISOString().slice(0, 10) ===
          new Date().toISOString().slice(0, 10);
        if (sameDay) lastRow.c = live;
        else rows.push({ t: Date.now(), c: live });
      }
      return rows;
    } catch (error) {
      last = error instanceof Error ? error.message : "fetch failed";
    }
  }
  throw new Error(`Price history for ${symbol} is unavailable (${last}).`);
}

type CmcHist = {
  data?: {
    quotes?: Array<{ timeOpen?: string; quote?: { close?: number } }>;
  };
};

/** Yahoo's BCH-USD series starts 9 Nov 2017. CoinMarketCap has the launch day. */
async function fetchBchLaunchPrefix(endMs: number): Promise<Close[]> {
  const url =
    "https://api.coinmarketcap.com/data-api/v3/cryptocurrency/historical" +
    `?id=1831&convertId=2781&timeStart=1501545600&timeEnd=${Math.floor(endMs / 1000)}&interval=1d`;
  const res = await fetch(url, {
    headers: { accept: "application/json", "user-agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`cmc ${res.status}`);
  const body = (await res.json()) as CmcHist;
  const rows: Close[] = [];
  for (const quote of body.data?.quotes ?? []) {
    const c = quote.quote?.close;
    const t = quote.timeOpen ? Date.parse(quote.timeOpen) : Number.NaN;
    if (!Number.isFinite(c) || c == null || c <= 0 || !Number.isFinite(t) || t >= endMs) continue;
    rows.push({ t, c });
  }
  rows.sort((a, b) => a.t - b.t);
  return rows;
}

function stitchCloses(base: Close[], extra: Close[]): Close[] {
  if (!extra.length) return base;
  const last = base[base.length - 1]?.t ?? 0;
  const tail = extra.filter((row) => row.t > last + 12 * 60 * 60 * 1000);
  return tail.length ? [...base, ...tail] : base;
}

async function fetchBch(): Promise<Close[]> {
  const yahoo = await fetchYahoo("BCH-USD", 1_501_545_600);
  const first = yahoo[0]?.t ?? Date.UTC(2017, 10, 9);
  try {
    const prefix = await fetchBchLaunchPrefix(first);
    if (prefix.length > 30) return [...prefix, ...yahoo];
  } catch {
    // Launch month is missing, but the Yahoo series still scores.
  }
  return yahoo;
}

const WINDOWS: { label: string; start: string; end: string; mode: "min" | "max" }[] =
  [
    { label: "2017 high", start: "2017-11-01", end: "2018-01-15", mode: "max" },
    { label: "2018 low", start: "2018-11-01", end: "2019-03-01", mode: "min" },
    { label: "2021 high", start: "2021-02-01", end: "2021-11-30", mode: "max" },
    { label: "2022 low", start: "2022-06-01", end: "2023-01-15", mode: "min" },
    { label: "2025 high", start: "2025-07-01", end: "2025-11-15", mode: "max" },
    { label: "2026 low", start: "2026-11-01", end: "2026-12-31", mode: "min" },
  ];

const ANCHORS: Record<"BTC" | "BCH", { label: string; start: string; end: string; kind: "top" | "bottom" }[]> = {
  BTC: [
    { label: "Apr 2013 high", start: "2013-04-01", end: "2013-04-12", kind: "top" },
    { label: "Dec 2013 high", start: "2013-11-25", end: "2013-12-05", kind: "top" },
    { label: "Dec 2017 high", start: "2017-12-11", end: "2017-12-18", kind: "top" },
    { label: "Nov 2021 high", start: "2021-11-01", end: "2021-11-12", kind: "top" },
    { label: "Oct 2025 high", start: "2025-10-01", end: "2025-10-10", kind: "top" },
    { label: "Jan 2015 low", start: "2015-01-12", end: "2015-01-16", kind: "bottom" },
    { label: "Dec 2018 low", start: "2018-12-14", end: "2018-12-16", kind: "bottom" },
    { label: "Nov 2022 low", start: "2022-11-07", end: "2022-11-22", kind: "bottom" },
  ],
  BCH: [
    { label: "Dec 2017 high", start: "2017-12-18", end: "2017-12-21", kind: "top" },
    { label: "May 2021 high", start: "2021-05-08", end: "2021-05-16", kind: "top" },
    { label: "Apr 2024 high", start: "2024-04-01", end: "2024-04-08", kind: "top" },
    { label: "Dec 2018 low", start: "2018-12-14", end: "2018-12-16", kind: "bottom" },
    { label: "Nov 2022 low", start: "2022-11-07", end: "2022-11-12", kind: "bottom" },
  ],
};

function buildAsset(
  id: "BTC" | "BCH",
  name: string,
  closes: Close[],
  genesis: number,
): AssetSnap {
  let bars;
  let live: LiveP2v | null;
  if (id === "BCH") {
    bars = scoreSeries(closes).bars;
    live = null;
  } else {
    const scored = scoreP2v(closes, genesis, 400);
    bars = scored.bars;
    live = scored.live;
  }
  if (bars.length < 100) {
    throw new Error(`Not enough ${id} history to score the cycle.`);
  }
  const last = bars[bars.length - 1];
  const prevClose = closes[closes.length - 2];
  const change24 = prevClose ? (last.price / prevClose.c - 1) * 100 : null;
  const prints: Print[] = [];
  for (const w of WINDOWS) {
    const hit = windowPrint(
      bars,
      w.label,
      Date.parse(`${w.start}T00:00:00Z`),
      Date.parse(`${w.end}T23:59:59Z`),
      w.mode,
    );
    if (hit) prints.push(hit);
  }
  const anchors = ANCHORS[id].flatMap((spec) => {
    const hit = extremePrice(bars, spec.start, spec.end, spec.kind === "top" ? "max" : "min");
    return hit ? [{ label: spec.label, t: hit.t, price: hit.price, pct: hit.pct, kind: spec.kind }] : [];
  });
  return {
    id,
    name,
    price: last.price,
    priceLabel: formatPrice(last.price),
    percentile: last.pct,
    percentileLabel: ordinal(last.pct),
    stage: stageFor(last.pct),
    asOf: last.t,
    change24,
    drawdown: trailingDrawdown(closes, 1460),
    samples: bars.length,
    listedAt: closes[0]?.t ?? last.t,
    series: downsample(bars, 480),
    prints,
    anchors,
    live,
    signals: clusterSignals(bars),
  };
}

async function fetchJsonHeight(url: string, read: (body: unknown) => number | null): Promise<number | null> {
  try {
    const res = await fetch(url, {
      headers: { accept: "application/json", "user-agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return null;
    return read(await res.json());
  } catch {
    return null;
  }
}

function asHeight(value: unknown): number | null {
  const height = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(height) || height < 800_000 || height > 1_200_000) return null;
  return height;
}

async function fetchBtcHeight(): Promise<number | null> {
  const chair = await fetchJsonHeight("https://api.blockchair.com/bitcoin/stats", (body) => {
    const data = (body as { data?: { blocks?: number } }).data;
    return asHeight(data?.blocks);
  });
  if (chair) return chair;
  try {
    const res = await fetch("https://mempool.space/api/blocks/tip/height", {
      headers: { accept: "text/plain", "user-agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(4_000),
    });
    if (!res.ok) return null;
    return asHeight(Number((await res.text()).trim()));
  } catch {
    return null;
  }
}

type Ohlc = { t: number; o: number; h: number; l: number; c: number };

function bchHeight(t: number): number {
  const anchors: [number, number][] = [
    [Date.UTC(2017, 7, 1), 478559],
    [Date.UTC(2020, 3, 8), 630000],
    [Date.UTC(2024, 3, 4), 840000],
    [Date.UTC(2026, 11, 12), 981469],
    [Date.UTC(2028, 3, 1), 1_050_000],
  ];
  if (t <= anchors[0][0]) return anchors[0][1];
  for (let i = 1; i < anchors.length; i++) {
    if (t <= anchors[i][0]) {
      const [t0, h0] = anchors[i - 1];
      const [t1, h1] = anchors[i];
      return h0 + ((h1 - h0) * (t - t0)) / (t1 - t0);
    }
  }
  return anchors[anchors.length - 1][1];
}

function bchSupply(height: number): number {
  let supply = 0;
  let reward = 50;
  let start = 0;
  const tip = Math.max(0, Math.floor(height));
  while (start <= tip && reward > 1e-8) {
    const end = Math.min(tip, start + 209_999);
    supply += (end - start + 1) * reward;
    reward /= 2;
    start += 210_000;
  }
  return supply;
}

function mondayUtc(t: number): number {
  const date = new Date(t);
  const back = (date.getUTCDay() + 6) % 7;
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - back);
}

function weeksFromDaily(rows: Ohlc[]): Ohlc[] {
  const weeks: Ohlc[] = [];
  let cur: Ohlc | null = null;
  for (const row of rows) {
    const start = mondayUtc(row.t);
    if (!cur || cur.t !== start) {
      if (cur) weeks.push(cur);
      cur = { t: start, o: row.o, h: row.h, l: row.l, c: row.c };
    } else {
      cur.h = Math.max(cur.h, row.h);
      cur.l = Math.min(cur.l, row.l);
      cur.c = row.c;
    }
  }
  if (cur) weeks.push(cur);
  return weeks;
}

async function fetchYahooOhlc(
  interval: "1d" | "1wk",
  period1: number,
  symbol = "BCH-USD",
): Promise<Ohlc[]> {
  const period2 = Math.floor(Date.now() / 1000) + 86_400;
  const path = `/v8/finance/chart/${symbol}?period1=${period1}&period2=${period2}&interval=${interval}`;
  for (const host of ["https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com"]) {
    try {
      const res = await fetch(`${host}${path}`, {
        headers: { accept: "application/json", "user-agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) continue;
      const body = (await res.json()) as {
        chart?: {
          result?: Array<{
            timestamp?: number[];
            indicators?: {
              quote?: Array<{
                open?: Array<number | null>;
                high?: Array<number | null>;
                low?: Array<number | null>;
                close?: Array<number | null>;
              }>;
            };
          }>;
        };
      };
      const result = body.chart?.result?.[0];
      const stamps = result?.timestamp;
      const quote = result?.indicators?.quote?.[0];
      if (!stamps || !quote?.close) continue;
      const rows: Ohlc[] = [];
      for (let i = 0; i < stamps.length; i++) {
        const c = quote.close[i];
        if (c == null || !(c > 0)) continue;
        const o = quote.open?.[i];
        const h = quote.high?.[i];
        const l = quote.low?.[i];
        rows.push({
          t: stamps[i] * 1000,
          o: o != null && o > 0 ? o : c,
          h: h != null && h > 0 ? h : c,
          l: l != null && l > 0 ? l : c,
          c,
        });
      }
      if (rows.length > 50) return rows;
    } catch {
      // Try the other host.
    }
  }
  return [];
}

async function buildBchHalvingChart(closes: Close[], nextHalving: number): Promise<BchHalvingChart> {
  const weekly = await fetchYahooOhlc("1wk", 1_501_545_600);
  let prefix: Ohlc[] = [];
  const first = weekly[0]?.t ?? closes[0]?.t ?? Date.UTC(2017, 10, 9);
  try {
    const daily = await fetchYahooOhlc("1d", 1_501_545_600);
    const head = daily.filter((row) => row.t < first);
    if (head.length < 30) {
      const url =
        "https://api.coinmarketcap.com/data-api/v3/cryptocurrency/historical" +
        `?id=1831&convertId=2781&timeStart=1501545600&timeEnd=${Math.floor(first / 1000)}&interval=1d`;
      const res = await fetch(url, {
        headers: { accept: "application/json", "user-agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(12_000),
      });
      if (res.ok) {
        const body = (await res.json()) as CmcHist;
        prefix = (body.data?.quotes ?? [])
          .map((quote) => {
            const c = quote.quote?.close;
            const t = quote.timeOpen ? Date.parse(quote.timeOpen) : Number.NaN;
            if (!(c && c > 0) || !Number.isFinite(t) || t >= first) return null;
            const raw = quote.quote as { open?: number; high?: number; low?: number; close?: number };
            return {
              t,
              o: raw.open && raw.open > 0 ? raw.open : c,
              h: raw.high && raw.high > 0 ? raw.high : c,
              l: raw.low && raw.low > 0 ? raw.low : c,
              c,
            };
          })
          .filter((row): row is Ohlc => row != null);
      }
    } else {
      prefix = head;
    }
  } catch {
    prefix = [];
  }
  const merged = weekly.length
    ? [...weeksFromDaily(prefix), ...weekly]
    : weeksFromDaily(closes.map((row) => ({ t: row.t, o: row.c, h: row.c, l: row.c, c: row.c })));
  const weeks: BchWeek[] = merged.map((row) => ({
    t: row.t,
    o: row.o,
    h: Math.max(row.o, row.h, row.c),
    l: Math.min(row.o, row.l, row.c),
    c: row.c,
    px: row.c,
  }));
  const zones = percentileZones(scoreSeries(closes).bars);
  return {
    weeks,
    halvings: [...BCH_PAST_HALVINGS, nextHalving].filter((halving) => halving > (weeks[0]?.t ?? 0)),
    zones,
  };
}

function percentileZones(bars: { t: number; price: number; pct: number }[]): BchZone[] {
  const day = 86_400_000;
  const collect = (kind: "buy" | "sell", gapDays: number): BchZone[] => {
    const hits = bars.filter((bar) => (kind === "buy" ? bar.pct <= 5 : bar.pct >= 99));
    const groups: typeof hits[] = [];
    for (const bar of hits) {
      const prev = groups[groups.length - 1];
      if (prev && bar.t - prev[prev.length - 1].t <= gapDays * day) prev.push(bar);
      else groups.push([bar]);
    }
    return groups.map((group) => {
      const extreme = group.reduce((best, bar) =>
        kind === "buy" ? (bar.price < best.price ? bar : best) : bar.price > best.price ? bar : best,
      );
      return {
        kind,
        start: group[0].t,
        end: group[group.length - 1].t,
        at: extreme.t,
        price: extreme.price,
        pct: extreme.pct,
        days: group.length,
      };
    });
  };
  return [...collect("buy", 60), ...collect("sell", 30)].sort((a, b) => a.start - b.start);
}
async function fetchBchHeight(): Promise<number | null> {
  const chair = await fetchJsonHeight("https://api.blockchair.com/bitcoin-cash/stats", (body) => {
    const data = (body as { data?: { blocks?: number; best_block_height?: number } }).data;
    return asHeight(data?.best_block_height ?? data?.blocks);
  });
  if (chair) return chair;
  return fetchJsonHeight("https://api.haskoin.com/bch/block/best", (body) =>
    asHeight((body as { height?: number }).height),
  );
}

async function coinMetrics(metric: string, start: string | null): Promise<Array<Record<string, string>>> {
  const params = new URLSearchParams({
    assets: "btc",
    metrics: metric,
    frequency: "1d",
    page_size: "10000",
  });
  if (start) params.set("start_time", start);
  let url: string | null =
    `https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?${params.toString()}`;
  const rows: Array<Record<string, string>> = [];
  for (let page = 0; page < 8 && url; page++) {
    const res = await fetch(url, {
      headers: { accept: "application/json", "user-agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`coinmetrics ${metric} ${res.status}`);
    const body = (await res.json()) as {
      data?: Array<Record<string, string>>;
      next_page_url?: string | null;
    };
    rows.push(...(body.data ?? []));
    url = body.next_page_url ?? null;
  }
  return rows;
}

function thinMvrv(rows: MvrvPoint[], target: number): MvrvPoint[] {
  if (rows.length <= target) return rows;
  const size = Math.ceil(rows.length / target);
  const out: MvrvPoint[] = [];
  for (let i = 0; i < rows.length; i += size) {
    const slice = rows.slice(i, Math.min(rows.length, i + size));
    let lo = slice[0];
    let hi = slice[0];
    for (const row of slice) {
      if (row.z < lo.z) lo = row;
      if (row.z > hi.z) hi = row;
    }
    for (const pick of lo.t <= hi.t ? [lo, hi] : [hi, lo]) {
      if (out.length === 0 || out[out.length - 1].t !== pick.t) out.push(pick);
    }
  }
  const last = rows[rows.length - 1];
  if (out[out.length - 1]?.t !== last.t) out.push(last);
  return out;
}

async function buildMvrv(): Promise<MvrvSnap | null> {
  try {
    const [caps, ratios, supplyRows] = await Promise.all([
      coinMetrics("CapMrktCurUSD", "2010-07-01"),
      coinMetrics("CapMVRVCur", "2010-07-01"),
      coinMetrics("SplyCur", new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10)),
    ]);
    const ratio = new Map(
      ratios.map((row) => [String(row.time).slice(0, 10), Number(row.CapMVRVCur)]),
    );
    const daily: { t: number; mcap: number; realized: number }[] = [];
    for (const row of caps) {
      const day = String(row.time).slice(0, 10);
      const mcap = Number(row.CapMrktCurUSD);
      const mvrv = ratio.get(day);
      if (!(mcap > 0) || !(mvrv && mvrv > 0)) continue;
      daily.push({ t: Date.parse(`${day}T00:00:00Z`), mcap, realized: mcap / mvrv });
    }
    if (daily.length < 500 || supplyRows.length === 0) return null;
    let sum = 0;
    let sumSq = 0;
    let count = 0;
    let std = 0;
    const scored: MvrvPoint[] = [];
    for (const row of daily) {
      count += 1;
      sum += row.mcap;
      sumSq += row.mcap * row.mcap;
      if (count < 90) continue;
      const mean = sum / count;
      std = Math.sqrt(Math.max(sumSq / count - mean * mean, 0));
      if (!(std > 0)) continue;
      scored.push({ t: row.t, mcap: row.mcap, realized: row.realized, z: (row.mcap - row.realized) / std });
    }
    const last = scored[scored.length - 1];
    const lastRaw = daily[daily.length - 1];
    const latestSupply = supplyRows.reduce((best, row) =>
      String(row.time) > String(best?.time ?? "") ? row : best,
    );
    const supply = Number(latestSupply?.SplyCur);
    const realizedPrice = supply > 0 ? lastRaw.realized / supply : 0;
    const priceAt036 = supply > 0 ? (-0.36 * std + lastRaw.realized) / supply : 0;
    const windows = [
      ["2011", "2011-01-01", "2011-12-31"],
      ["2015", "2015-01-01", "2015-12-31"],
      ["2018", "2018-11-01", "2018-12-31"],
      ["2022", "2022-10-01", "2022-12-31"],
      ["2026", "2026-11-01", "2026-12-31"],
    ] as const;
    const lows = windows.flatMap(([year, start, end]) => {
      const slice = scored.filter((row) => row.t >= Date.parse(`${start}T00:00:00Z`) && row.t <= Date.parse(`${end}T00:00:00Z`));
      if (!slice.length) return [];
      const low = slice.reduce((best, row) => (row.z < best.z ? row : best));
      return [{ year, z: low.z, t: low.t }];
    });
    return {
      points: thinMvrv(scored, 700),
      z: last.z,
      asOf: last.t,
      realizedPrice,
      priceAt036,
      lows,
    };
  } catch {
    return null;
  }
}
export const getCycleSnapshot = createServerFn({ method: "GET" }).handler(
  async (): Promise<CycleSnapshot> => {
    if (cache && Date.now() - cache.at < TTL_MS) return cache.data;
    const stored = await readTape<CycleSnapshot>();
    if (stored && Date.now() - stored.fetchedAt < TTL_MS) {
      cache = { at: stored.fetchedAt, data: stored };
      return stored;
    }
    try {
      const data = await buildSnapshot();
      cache = { at: Date.now(), data };
      try {
        await writeTape(data);
      } catch (err) {
        console.error("[cycle] store write failed", err);
      }
      return data;
    } catch (err) {
      if (stored) {
        cache = { at: Date.now() - TTL_MS + 60_000, data: stored };
        return stored;
      }
      throw err;
    }
  },
);

async function buildSnapshot(): Promise<CycleSnapshot> {
    const [btcYahoo, btcHistory, bchCloses, btcTip, bchTip] = await Promise.all([
      fetchYahoo("BTC-USD", 1_409_529_600),
      coinMetrics("PriceUSD", "2010-07-18").catch(() => [] as Array<Record<string, string>>),
      fetchBch(),
      fetchBtcHeight(),
      fetchBchHeight(),
    ]);
    const fromChain = btcHistory
      .map((row) => ({ t: Date.parse(String(row.time)), c: Number(row.PriceUSD) }))
      .filter((row) => row.c > 0 && Number.isFinite(row.t))
      .sort((a, b) => a.t - b.t);
    const btcCloses = fromChain.length > 4000 ? stitchCloses(fromChain, btcYahoo) : btcYahoo;
    const now = Date.now();
    const btcHalving = halvingFromTip(now, btcTip, NEXT_HALVING);
    const bchHalving = halvingFromTip(now, bchTip, Date.UTC(2028, 3, 1));
    const [bchChart, mvrv, btcPhase, bchPhase] = await Promise.all([
      buildBchHalvingChart(bchCloses, bchHalving.at),
      buildMvrv(),
      buildPhase("BTC-USD", 1_409_529_600),
      buildPhase("BCH-USD", 1_501_545_600),
    ]);
    const data: CycleSnapshot = {
      fetchedAt: now,
      btc: buildAsset("BTC", "Bitcoin", btcCloses, Date.UTC(2009, 0, 3)),
      bch: buildAsset("BCH", "Bitcoin Cash", bchCloses, Date.UTC(2017, 7, 1)),
      nextHalving: btcHalving.at,
      btcHalving,
      bchHalving,
      topWindowStart: TOP_WINDOW_START,
      topWindowEnd: TOP_WINDOW_END,
      avgLagTop: AVG_LAG_TOP,
      clock: buildCycleClock(btcCloses, now, btcHalving),
      bchChart,
      mvrv,
      btcPhase,
      bchPhase,
    };
    return data;
}
