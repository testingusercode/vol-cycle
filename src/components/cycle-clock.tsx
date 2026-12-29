import type { AssetSnap } from "@/lib/cycle.functions";
import {
  formatPrice,
  yearPhase,
  type ChainHalving,
  type CycleClock,
} from "@/lib/vol-model";

function signed(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "n/a";
  const rounded = n.toFixed(1);
  return `${n > 0 ? "+" : ""}${rounded}%`;
}

function dayLabel(t: number): string {
  return new Date(t).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function CycleClockPanel({
  clock,
  btc,
  btcHalving,
  bchHalving,
}: {
  clock: CycleClock;
  btc: AssetSnap;
  btcHalving: ChainHalving;
  bchHalving: ChainHalving;
}) {
  const years = [0, 1, 2, 3].map((step) => {
    const year = clock.year + step;
    return { year, ...yearPhase(year) };
  });
  const bchSell = bchHalving.at + 500 * 86_400_000;
  const ahead = btcHalving.blocksLeft - bchHalving.blocksLeft;
  const agree =
    clock.accumulateOpen && btc.percentile <= 15
      ? "The percentile is also in the bottom zone, so the calendar and the score agree."
      : clock.accumulateOpen
        ? "The calendar says accumulate. The percentile still decides the low. If the line is not blue, the low is not in."
        : "The percentile marks tops and bottoms. This clock only says which year to watch.";

  return (
    <section className="rounded-xl border border-line bg-surface p-4 md:p-5">
      <h2 className="text-sm font-semibold tracking-wide text-muted uppercase">
        Beside the chart
      </h2>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-fg">
        Nothing here is drawn on the percentile line. Daily, read the color. Weekly, read the
        200-week average. Monthly, read the 50-month average and the year. {agree}
      </p>

      <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        {years.map((row) => (
          <div
            key={row.year}
            className={`rounded-lg border px-3 py-3 ${
              row.year === clock.year ? "border-accent bg-bg" : "border-line"
            }`}
          >
            <div className="font-mono text-sm font-semibold">{row.year}</div>
            <div className="mt-1 text-sm">{row.band}</div>
            <div className="text-xs text-muted">{row.role}</div>
          </div>
        ))}
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <article className="rounded-lg border border-line bg-bg p-4">
          <h3 className="text-xs tracking-wide text-muted uppercase">500-day clock</h3>
          <p className="mt-2 text-sm leading-relaxed">
            {clock.accumulateOpen
              ? `Bitcoin's accumulate window is open. It started ${dayLabel(clock.buyOpens)}.`
              : `Bitcoin's accumulate window opens ${dayLabel(clock.buyOpens)}.}`}
          </p>
          <p className="mt-2 font-mono text-xs text-muted">
            BTC halving {dayLabel(btcHalving.at)} · {btcHalving.blocksLeft.toLocaleString("en-US")} blocks.
            Sell clock {dayLabel(clock.sellOpens)}. BCH halving {dayLabel(bchHalving.at)}. Its 500-day
            sell clock opens {dayLabel(bchSell)}.
          </p>
        </article>

        <article className="rounded-lg border border-line bg-bg p-4">
          <h3 className="text-xs tracking-wide text-muted uppercase">Block clock</h3>
          <p className="mt-2 text-sm leading-relaxed">
            BTC {btcHalving.blocksLeft.toLocaleString("en-US")} blocks, {dayLabel(btcHalving.at)}.
            BCH {bchHalving.blocksLeft.toLocaleString("en-US")} blocks, {dayLabel(bchHalving.at)}.
            {ahead > 0
              ? ` BCH is ${ahead.toLocaleString("en-US")} blocks ahead, so its halving comes first.`
              : " Both are counted to block 1,050,000."}
          </p>
          <p className="mt-2 text-sm leading-relaxed">
            {clock.blocksUntilBuy <= 0
              ? "Bitcoin's 74,000-block buy line is already behind us."
              : `Bitcoin's buy line is ${clock.blocksUntilBuy.toLocaleString("en-US")} blocks away.`}{" "}
            Its sell line is 134,000 blocks before the halving after that: the August–September 2029
            window. BCH does not use that date.
          </p>
        </article>

        <article className="rounded-lg border border-line bg-bg p-4">
          <h3 className="text-xs tracking-wide text-muted uppercase">Drawdown from the high</h3>
          <p className="mt-2 font-mono text-2xl font-semibold">{signed(clock.drawdown)}</p>
          <p className="text-xs text-muted">
            from {formatPrice(clock.ath)} on {dayLabel(clock.athT)}
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            {clock.bears.map((bear) => (
              <li key={bear.label} className="flex justify-between gap-3 font-mono text-xs">
                <span className="text-muted">{bear.label} ended</span>
                <span>
                  {signed(bear.drawdown)} · {formatPrice(clock.ath * (1 + bear.drawdown / 100))}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs leading-relaxed text-muted">
            The price on the right is this cycle’s high times that old decline. It is a comparison,
            not a target.
          </p>
        </article>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <article className="rounded-lg border border-line bg-bg p-4">
          <h3 className="text-xs tracking-wide text-muted uppercase">Weekly · 200-week average</h3>
          <p className="mt-2 text-sm">
            Average {clock.weekMa == null ? "n/a" : formatPrice(clock.weekMa)}. Price is{" "}
            <span className="font-mono">{signed(clock.weekGap)}</span> versus it. This week{" "}
            <span className="font-mono">{signed(clock.weekChange)}</span>.
          </p>
          <p className="mt-2 text-xs text-muted">Check once a week, on the weekly close.</p>
        </article>
        <article className="rounded-lg border border-line bg-bg p-4">
          <h3 className="text-xs tracking-wide text-muted uppercase">Monthly · 50-month average</h3>
          <p className="mt-2 text-sm">
            Average {clock.monthMa == null ? "n/a" : formatPrice(clock.monthMa)}. Price is{" "}
            <span className="font-mono">{signed(clock.monthGap)}</span> versus it. This month{" "}
            <span className="font-mono">{signed(clock.monthChange)}</span>.
          </p>
          <p className="mt-2 text-xs text-muted">
            Prior bottoms tested this average. Check it on the monthly close. It does not replace
            the blue zone.
          </p>
        </article>
      </div>
    </section>
  );
}
