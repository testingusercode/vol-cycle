import { useEffect, useState } from "react";
import { Bell, BellOff, RefreshCw } from "lucide-react";
import { RainbowChart } from "@/components/rainbow-chart";
import { CycleClockPanel } from "@/components/cycle-clock";
import { BchHalvingChart } from "@/components/halving-candles";
import { MvrvChart } from "@/components/mvrv-chart";
import { P2vTiming } from "@/components/p2v-timing";
import { PhaseChart } from "@/components/phase-chart";
import type { AssetSnap, CycleSnapshot } from "@/lib/cycle.functions";
import { getCycleSnapshot } from "@/lib/cycle.functions";
import { ordinal } from "@/lib/vol-model";

const REFRESH_MS = 5 * 60 * 1000;
const STORE_KEY = "volcycle.v1";

type WatchState = {
  armed: boolean;
  notify: boolean;
  lastStage: Record<string, string>;
  events: { t: number; text: string }[];
  windowPing: string | null;
};

const DEFAULT_WATCH: WatchState = {
  armed: true,
  notify: false,
  lastStage: {},
  events: [],
  windowPing: null,
};

const LADDER = [
  "Capitulation",
  "Cycle low",
  "Deep value",
  "Accumulation",
  "Recovery",
  "Mid cycle",
  "Markup",
  "Distribution",
  "Cycle top",
];

function loadWatch(): WatchState {
  if (typeof window === "undefined") return DEFAULT_WATCH;
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return DEFAULT_WATCH;
    const parsed = JSON.parse(raw) as WatchState;
    return { ...DEFAULT_WATCH, ...parsed, events: parsed.events ?? [] };
  } catch {
    return DEFAULT_WATCH;
  }
}

function utcStamp(t: number): string {
  return new Date(t).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function parisDate(t: number): string {
  return new Date(t).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/Paris",
  });
}
function parisStamp(t: number): string {
  return new Date(t).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Europe/Paris",
  });
}
function daysUntil(t: number): number {
  return Math.ceil((t - Date.now()) / 86_400_000);
}

function inWindow(start: number, end: number): boolean {
  const now = Date.now();
  return now >= start && now <= end;
}

export function CycleDesk({ initial }: { initial: CycleSnapshot }) {
  const [data, setData] = useState(initial);
  const [focus, setFocus] = useState<"BTC" | "BCH">("BTC");
  const [span, setSpan] = useState<"all" | "4y" | "1y">("all");
  const [status, setStatus] = useState<"live" | "refreshing" | "stale">("live");
  const [watch, setWatch] = useState<WatchState>(DEFAULT_WATCH);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setWatch(loadWatch());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(STORE_KEY, JSON.stringify(watch));
  }, [watch, ready]);

  useEffect(() => {
    if (!ready) return;
    const asset = focus === "BTC" ? data.btc : data.bch;
    setWatch((prev) => {
      const events = [...prev.events];
      const last = prev.lastStage[asset.id];
      if (last && last !== asset.stage.id) {
        events.unshift({
          t: Date.now(),
          text: `${asset.id} moved from ${stageForLabel(last)} to ${asset.stage.label} \u00b7 ${asset.percentileLabel} percentile at ${asset.priceLabel}.`,
        });
        if (prev.notify && typeof Notification !== "undefined" && Notification.permission === "granted") {
          new Notification(`${asset.id} \u00b7 ${asset.stage.label}`, {
            body: `${asset.percentileLabel} percentile \u00b7 ${asset.priceLabel}`,
          });
        }
      } else if (!last) {
        events.unshift({
          t: Date.now(),
          text: `Watching ${asset.id}. ${asset.stage.label}, ${asset.percentileLabel} percentile, ${asset.priceLabel}.`,
        });
      }
      const open = inWindow(data.topWindowStart, data.topWindowEnd);
      const day = new Date().toISOString().slice(0, 10);
      if (prev.armed && open && prev.windowPing !== day && focus === "BTC") {
        events.unshift({
          t: Date.now(),
          text: `BTC top window is open (Aug 1\u2013Sep 30, 2029). Percentile is ${data.btc.percentileLabel}.`,
        });
        if (prev.notify && typeof Notification !== "undefined" && Notification.permission === "granted") {
          new Notification("BTC top window is open", {
            body: `${data.btc.percentileLabel} percentile \u00b7 ${data.btc.priceLabel}`,
          });
        }
      }
      return {
        ...prev,
        lastStage: { ...prev.lastStage, [asset.id]: asset.stage.id },
        events: events.slice(0, 24),
        windowPing: open ? day : prev.windowPing,
      };
    });
  }, [data, focus, ready]);

  useEffect(() => {
    let timer = 0;
    const pull = async () => {
      setStatus("refreshing");
      try {
        const next = await getCycleSnapshot();
        setData(next);
        setStatus("live");
      } catch {
        setStatus("stale");
      }
    };
    const loop = window.setInterval(() => {
      void pull();
    }, REFRESH_MS);
    const onVis = () => {
      if (document.visibilityState === "visible") void pull();
    };
    document.addEventListener("visibilitychange", onVis);
    timer = loop;
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  async function refreshNow() {
    setStatus("refreshing");
    try {
      const next = await getCycleSnapshot();
      setData(next);
      setStatus("live");
    } catch {
      setStatus("stale");
    }
  }

  async function enableNotifications() {
    if (typeof Notification === "undefined") return;
    const result = await Notification.requestPermission();
    setWatch((prev) => ({ ...prev, notify: result === "granted", armed: true }));
  }

  const asset = focus === "BTC" ? data.btc : data.bch;
  const focusedHalving = focus === "BTC" ? data.btcHalving : data.bchHalving;
  const windowStart = focus === "BTC" ? data.topWindowStart : focusedHalving.at + 470 * 86_400_000;
  const windowEnd = focus === "BTC" ? data.topWindowEnd : focusedHalving.at + 530 * 86_400_000;
  const windowOpen = inWindow(data.topWindowStart, data.topWindowEnd);
  const daysToWindow = daysUntil(data.topWindowStart);

  return (
    <div id="top" className="min-h-screen bg-bg text-fg">
      <header className="sticky top-0 z-20 border-b border-line bg-bg/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 md:px-8">
          <a href="#top" className="text-sm font-semibold tracking-wide">
            Vol Cycle
          </a>
          <nav className="flex items-center gap-4 text-sm text-muted">
            <a href="#tape" className="hover:text-fg">Tape</a>
            <a href="#method" className="hover:text-fg">Method</a>
            <a href="#record" className="hover:text-fg">Record</a>
          </nav>
        </div>
      </header>
      <main className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-8 md:px-8 md:py-12">
        <section className="flex flex-col gap-6 border-b border-line pb-8 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <p className="font-mono text-xs tracking-widest text-accent uppercase">
              Bitcoin and Bitcoin Cash
            </p>
            <h1 className="mt-2 text-4xl font-semibold tracking-tight md:text-5xl">
              Where the cycle actually is
            </h1>
            <p className="mt-4 text-base leading-relaxed text-muted">
              Each close is scored against that coin\u2019s own volatility, then ranked against every earlier day. The top zone is the 99th percentile and above, because that is where the cycle highs printed. The bottom is under the 5th, and the exact lows were near the 0th. The rank uses only the past, so a later price cannot move an earlier reading.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refreshNow()}
            className="inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-lg border border-line bg-surface px-4 text-sm text-fg"
          >
            <RefreshCw className={status === "refreshing" ? "animate-spin" : ""} size={16} />
            {status === "refreshing" ? "Updating" : status === "stale" ? "Retry" : "Updated"}
            <span className="font-mono text-xs text-muted">
              {parisStamp(data.fetchedAt)} Paris
            </span>
          </button>
        </section>

        <section className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="font-mono text-xs tracking-wide text-accent uppercase">Bottom</p>
            <p className="mt-1 text-lg font-semibold">Under the 5th</p>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              The cycle lows printed at the 0th to about the 2nd.
            </p>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="font-mono text-xs tracking-wide text-muted uppercase">Middle</p>
            <p className="mt-1 text-lg font-semibold">5th to 99th</p>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              Neither a low nor a top. The 90s are close, not there.
            </p>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="font-mono text-xs tracking-wide text-accent uppercase">Top</p>
            <p className="mt-1 text-lg font-semibold">99th and above</p>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              That is the band where the cycle highs printed.
            </p>
          </div>
        </section>

        <section className="grid gap-3 md:grid-cols-2">
          <AssetCard
            snap={data.btc}
            selected={focus === "BTC"}
            onSelect={() => setFocus("BTC")}
          />
          <AssetCard
            snap={data.bch}
            selected={focus === "BCH"}
            onSelect={() => setFocus("BCH")}
          />
        </section>

        <P2vTiming
          asset={asset}
          halvings={
            focus === "BTC"
              ? [Date.UTC(2012, 10, 28), Date.UTC(2016, 6, 9), Date.UTC(2020, 4, 11), Date.UTC(2024, 3, 20), data.btcHalving.at]
              : []
          }
        />
        {focus === "BTC" ? (
        <PhaseChart
          name={asset.name}
          candles={data.btcPhase}
          halvings={[Date.UTC(2012, 10, 28), Date.UTC(2016, 6, 9), Date.UTC(2020, 4, 11), Date.UTC(2024, 3, 20), data.btcHalving.at]}
        />
        ) : null}
        <section className="rounded-xl border border-line bg-surface p-4">
          <h2 className="text-sm font-semibold tracking-wide text-muted uppercase">
            {focus === "BTC" ? "Where the top and bottom actually printed" : "The same test on Bitcoin Cash"}
          </h2>
          {focus === "BTC" ? (
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-fg">
              The top on this chart is the 99th and above. From 2016 on, Bitcoin's highs landed there: December 2017 at the 100th, November 2021 at the 99.0th, October 2025 at the 99.2nd. The lows landed at the other end: December 2018 at the 1st, November 2022 at the 0.2nd, December 5 at the 0th. A day count after the halving is a rough clock. The percentile is what marked the turn.
            </p>
          ) : (
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-fg">
              Bitcoin Cash uses the same idea without the all-time-high penalty, so a lower high can still be a top. December 2017 was the 99.2nd, May 2021 the 99.6th, and April 2024 the 99.9th. The lows were the 0th in December 2018 and the 1.6th in November 2022. The 2021 high was 398 days after the halving. The 2024 high was 2 days after. Both were the 99th. The day count moved. The percentile did not.
            </p>
          )}
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">
            {focus === "BTC"
              ? "Score = [m \u00d7 ln(price / long average) + ln(price / all-time high)] / volatility. Daily closes. Plan C\u2019s chart uses the hourly close. Not financial advice."
              : "Score = (ln price \u2212 730-day average of ln price) / 150-day volatility. The rank is against Bitcoin Cash\u2019s own history, so a lower high can still be a 99th-percentile stretch. Not financial advice."}
          </p>
        </section>

        <section id="method" className="rounded-xl border border-line bg-surface p-4">
          <h2 className="text-sm font-semibold tracking-wide text-muted uppercase">
            How the volatility ruler works
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-fg">
            Volatility here is the standard deviation of daily log returns, the textbook definition. Bitcoin weights it with a 2-year half-life. Every day still counts, and a day's weight halves every two years. The last 2 years are half the ruler, the last 4 years are three quarters, and the last 6 years are seven eighths. The most recent month is under 3 percent, so a wild week barely moves it.
          </p>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-fg">
            That weighting is on the Bitcoin chart. Weighting the whole history equally reads 88.5 percent a year. The last year was 49.1 percent. The 2-year half-life reads 55.8 percent. An equal-weight ruler is almost twice the last year, so today's moves would look ordinary. Older cycles are not deleted. In 2013 they were the recent data, so that era was judged by its own volatility.
          </p>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">
            The half-life is the ruler, not the whole score. On Bitcoin, a plain stretch divided by that ruler does not put 2021 or 2025 at the 99th. Equal-weight, 1-year, and 150-day windows miss those tops too. The bottoms still land near 0 on every ruler. The 99th tops need the full score: the stretch versus the long average, plus the distance from the all-time high, divided by this volatility. Bitcoin Cash keeps a 150-day window. The 2-year ruler pulled its April 2024 high down to the 97.9th. The shorter window is what prints 99.2, 99.6, and 99.9.
          </p>
        </section>

        <section id="tape" className="overflow-hidden rounded-xl border border-line bg-bg">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line px-4 py-4">
            <div>
              <h2 className="text-lg font-semibold">
                {asset.name} percentile
              </h2>
              <p className="font-mono text-xs text-muted">
                {parisDate(asset.asOf)} Paris \u00b7 {asset.samples.toLocaleString("en-US")} daily closes
              </p>
              <div className="mt-3 flex gap-2">
                {(
                  [
                    ["all", "Years"],
                    ["4y", "4 years"],
                    ["1y", "Months"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={span === id}
                    onClick={() => setSpan(id)}
                    className={`min-h-11 rounded-md px-3 text-sm ${
                      span === id ? "bg-accent font-semibold text-black" : "border border-line text-muted"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="text-right">
              <div className="font-mono text-2xl font-semibold">{asset.priceLabel}</div>
              <div className="inline-flex min-h-9 items-center rounded-md bg-accent px-3 font-mono text-sm font-semibold text-black">
                {asset.percentileLabel} percentile
              </div>
            </div>
          </div>
          <RainbowChart
            series={asset.series}
            windowStart={windowStart}
            windowEnd={windowEnd}
            halving={focusedHalving.at}
            halvingLabel={focus === "BTC" ? "BTC halving" : "BCH halving"}
            windowLabel={focus === "BTC" ? "Aug\u2013Sep 2029" : "500d after"}
            span={span}
            origin={asset.id === "BCH" ? asset.listedAt : undefined}
          />
          <p className="border-t border-line px-4 py-3 text-xs leading-relaxed text-muted">
            The red line at 99 is the top. Blue, near 0, is where the cycle lows printed. Under the 5th is the bottom band. Crossing 99 is not an order to sell that exact day.
            {asset.id === "BCH"
              ? ` BCH\u2019s first close is ${new Date(asset.listedAt).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}. The line starts ${new Date(asset.series[0]?.t ?? asset.listedAt).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}, once 120 days of its own volatility exist.`
              : " The marker sits on the line. The price is that day\u2019s close."}
          </p>
        </section>

        {focus === "BCH" ? <BchHalvingChart chart={data.bchChart} /> : null}
        {focus === "BTC" && data.mvrv ? <MvrvChart data={data.mvrv} /> : null}
        {focus === "BTC" ? (
          <CycleClockPanel
            clock={data.clock}
            btc={data.btc}
            btcHalving={data.btcHalving}
            bchHalving={data.bchHalving}
          />
        ) : null}

        <section className="grid gap-3 lg:grid-cols-5">
          <div className="rounded-xl border border-line bg-surface p-4 lg:col-span-3">
            <h2 className="text-sm font-semibold tracking-wide text-muted uppercase">
              This cycle, then the next
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-fg">
              {asset.id} is in <span className="font-semibold">{asset.stage.label}</span>.{" "}
              {asset.stage.note} The same bands apply on the way back up: accumulation,
              markup, then the top zone.
            </p>
            <ol className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
              {LADDER.map((label) => {
                const on = label === asset.stage.label;
                return (
                  <li
                    key={label}
                    className={`rounded-md border px-2 py-2 text-center text-xs leading-tight ${
                      on
                        ? "border-accent bg-accent text-black"
                        : "border-line text-muted"
                    }`}
                  >
                    {label}
                  </li>
                );
              })}
            </ol>
            <ul className="mt-5 flex flex-col gap-3 border-t border-line pt-4 text-sm">
              {focus === "BTC" ? (
                <Milestone
                  label="BTC model low"
                  detail="Dec 5, 2026 \u00b7 0th percentile"
                  state={Date.now() > Date.UTC(2026, 11, 6) ? "past" : "next"}
                />
              ) : null}
              <Milestone
                label={focus === "BTC" ? "BTC halving" : "BCH halving"}
                detail={`${utcStamp(focusedHalving.at)} \u00b7 ${focusedHalving.blocksLeft.toLocaleString("en-US")} blocks`}
                state={focusedHalving.at > Date.now() ? "next" : "past"}
              />
              {focus === "BTC" ? (
                <Milestone
                  label="Your BTC alert"
                  detail={
                    windowOpen
                      ? "Open now \u00b7 Aug 1\u2013Sep 30, 2029"
                      : `Aug 1\u2013Sep 30, 2029 \u00b7 ${daysToWindow} days`
                  }
                  state={windowOpen ? "hot" : "next"}
                />
              ) : (
                <Milestone
                  label="BCH sell window"
                  detail={`${utcStamp(focusedHalving.at + 500 * 86_400_000)} \u00b7 500 days after the halving`}
                  state="next"
                />
              )}
              {focus === "BTC" ? (
                <Milestone
                  label="Average top lag"
                  detail={`${utcStamp(data.avgLagTop)} \u00b7 ~535 days after the halving`}
                  state="next"
                />
              ) : null}
            </ul>
          </div>

          <div className="flex flex-col gap-3 lg:col-span-2">
            {focus === "BTC" ? (
            <div className="rounded-xl border border-line bg-surface p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold tracking-wide text-muted uppercase">
                    Aug\u2013Sep 2029 alert
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-fg">
                    {windowOpen
                      ? "The window is open. BTC is being scored against the top zone on every refresh."
                      : watch.armed
                        ? "Armed. The desk checks every refresh, and flags the day the window opens \u2014 louder if BTC is back above the 90th."
                        : "Muted. Turn it back on to keep the 2029 window on the log."}
                  </p>
                </div>
                {watch.armed ? (
                  <Bell className="shrink-0 text-accent" size={18} />
                ) : (
                  <BellOff className="shrink-0 text-muted" size={18} />
                )}
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setWatch((prev) => ({ ...prev, armed: !prev.armed }))}
                  className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-black"
                >
                  {watch.armed ? "Mute 2029 alert" : "Arm 2029 alert"}
                </button>
                <button
                  type="button"
                  onClick={() => void enableNotifications()}
                  className="inline-flex min-h-11 items-center rounded-lg border border-line px-4 text-sm"
                >
                  {watch.notify ? "Browser alerts on" : "Enable browser alerts"}
                </button>
              </div>
            </div>
            ) : null}
            <div className="rounded-xl border border-line bg-surface p-4">
              <h2 className="text-sm font-semibold tracking-wide text-muted uppercase">
                Stage log
              </h2>
              <ul className="mt-3 flex max-h-48 flex-col gap-2 overflow-auto">
                {watch.events.length === 0 ? (
                  <li className="text-sm text-muted">Waiting for the first reading.</li>
                ) : (
                  watch.events.map((event) => (
                    <li key={`${event.t}-${event.text}`} className="text-sm leading-snug">
                      <span className="font-mono text-xs text-muted">
                        {parisStamp(event.t)}
                      </span>{" "}
                      {event.text}
                    </li>
                  ))
                )}
              </ul>
            </div>
          </div>
        </section>

        <section id="record" className="rounded-xl border border-line p-4">
          <h2 className="text-sm font-semibold">Cycle prints on this score</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[32rem] text-left text-sm">
              <thead className="text-xs tracking-wide text-muted uppercase">
                <tr>
                  <th className="py-2 font-medium">Print</th>
                  <th className="py-2 font-medium">Date</th>
                  <th className="py-2 font-medium">Price</th>
                  <th className="py-2 font-medium">Percentile</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {asset.prints.map((row) => (
                  <tr key={row.label} className="border-t border-line">
                    <td className="py-2 font-sans">{row.label}</td>
                    <td className="py-2">{utcStamp(row.t)}</td>
                    <td className="py-2">
                      {row.price >= 1000
                        ? `$${Math.round(row.price).toLocaleString("en-US")}`
                        : `$${row.price.toFixed(2)}`}
                    </td>
                    <td className="py-2">{ordinal(row.pct)}</td>
                  </tr>
                ))}
                <tr className="border-t border-line">
                  <td className="py-2 font-sans">Latest</td>
                  <td className="py-2">{utcStamp(asset.asOf)}</td>
                  <td className="py-2">{asset.priceLabel}</td>
                  <td className="py-2">{asset.percentileLabel}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-4 max-w-3xl text-xs leading-relaxed text-muted">
            The percentile is the share of earlier days with a lower score. Days after the print are not in the rank.
            On both coins the top band used here is the 99th and above, and the bottom band is under the 5th.
            Bitcoin\u2019s score also includes distance from the all-time high. Bitcoin Cash does not, so a lower high can still be a top. Its December 2017, May 2021 and April 2024 highs all printed in the 99th. Not financial advice.
          </p>
        </section>
      </main>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-8 text-sm leading-relaxed text-muted md:px-8">
          <p>
            Prices from Yahoo Finance, Coin Metrics and CoinMarketCap. Chain tips from mempool.space and Blockchair. The page asks again every five minutes and keeps the last good tape in the database.
          </p>
          <p>Open source, MIT. A research record of past closes. Not a forecast and not a recommendation.</p>
        </div>
      </footer>
    </div>
  );
}

function stageForLabel(id: string): string {
  const found = LADDER.find((label) => label.toLowerCase().replace(/\s+/g, "-") === id);
  if (id === "cycle-low") return "Cycle low";
  if (id === "deep-value") return "Deep value";
  if (id === "mid-cycle") return "Mid cycle";
  if (id === "cycle-top") return "Cycle top";
  return found ?? id;
}

function AssetCard({
  snap,
  selected,
  onSelect,
}: {
  snap: AssetSnap;
  selected: boolean;
  onSelect: () => void;
}) {
  const change =
    snap.change24 == null
      ? "\u2014"
      : `${snap.change24 >= 0 ? "+" : ""}${snap.change24.toFixed(1)}% 24h`;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`rounded-xl border p-4 text-left ${
        selected ? "border-accent bg-surface" : "border-line bg-bg"
      }`}
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-muted">{snap.name}</span>
        <span className="font-mono text-xs text-muted">{snap.id}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="font-mono text-3xl font-semibold">{snap.priceLabel}</div>
          <div className="mt-1 font-mono text-xs text-muted">{change}</div>
        </div>
        <div className="text-right">
          <div className="rounded-md bg-accent px-3 py-1 font-mono text-sm font-semibold text-black">
            {snap.percentileLabel}
          </div>
          <div className="mt-2 text-sm">{snap.stage.label}</div>
        </div>
      </div>
    </button>
  );
}

function Milestone({
  label,
  detail,
  state,
}: {
  label: string;
  detail: string;
  state: "past" | "next" | "hot";
}) {
  return (
    <li className="flex items-baseline justify-between gap-4">
      <span className={state === "past" ? "text-muted" : "text-fg"}>
        <span
          className={`mr-2 inline-block size-2 rounded-full ${
            state === "hot" ? "bg-accent" : state === "next" ? "bg-fg" : "bg-line"
          }`}
        />
        {label}
      </span>
      <span className="text-right font-mono text-xs text-muted">{detail}</span>
    </li>
  );
}
