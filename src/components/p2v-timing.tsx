import { useRef, useState, type PointerEvent } from "react";
import type { AssetSnap } from "@/lib/cycle.functions";
import { formatPrice, ordinal } from "@/lib/vol-model";
import { TOP_MARK } from "@/lib/p2v";

const TOP = "#d3122a";
const BOT = "#0b8f4d";
const MID = "#1b3a4b";

function money(n: number): string {
  if (n >= 1000) return `$${Math.round(n).toLocaleString("en-US")}`;
  return formatPrice(n);
}

function dayLabel(t: number): string {
  return new Date(t).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function zoneOf(pct: number): "top" | "bot" | "mid" {
  if (pct >= 99) return "top";
  if (pct <= 5) return "bot";
  return "mid";
}

export function P2vTiming({ asset, halvings }: { asset: AssetSnap; halvings: number[] }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const series = asset.series;
  if (series.length < 20) return null;

  const width = 960;
  const height = 560;
  const padL = 52;
  const padR = 18;
  const padT = 16;
  const priceH = 280;
  const gap = 36;
  const pctH = 160;
  const pctTop = padT + priceH + gap;
  const innerW = width - padL - padR;
  const x0 = series[0].t;
  const x1 = series[series.length - 1].t;
  const pMin = Math.min(...series.map((bar) => bar.price)) * 0.75;
  const pMax = Math.max(...series.map((bar) => bar.price)) * 1.2;
  const xOf = (t: number) => padL + ((t - x0) / (x1 - x0)) * innerW;
  const yPrice = (v: number) => {
    const n = Math.log(Math.min(pMax, Math.max(pMin, v)));
    return padT + priceH * (1 - (n - Math.log(pMin)) / (Math.log(pMax) - Math.log(pMin)));
  };
  const yPct = (pct: number) => pctTop + pctH * (1 - Math.min(100, Math.max(0, pct)) / 100);

  const runs: { zone: "top" | "bot" | "mid"; pts: typeof series }[] = [];
  for (const bar of series) {
    const zone = zoneOf(bar.pct);
    const prev = runs[runs.length - 1];
    if (!prev || prev.zone !== zone) runs.push({ zone, pts: [bar] });
    else prev.pts.push(bar);
  }
  for (let i = 1; i < runs.length; i++) runs[i].pts.unshift(runs[i - 1].pts[runs[i - 1].pts.length - 1]);
  const line = (pts: typeof series, y: (bar: (typeof series)[number]) => number) =>
    pts.map((bar, i) => `${i ? "L" : "M"}${xOf(bar.t).toFixed(1)},${y(bar).toFixed(1)}`).join("");
  const stroke = { top: TOP, bot: BOT, mid: MID };

  let shadeFrom = series[series.length - 1].t;
  for (let i = series.length - 1; i >= 0; i--) {
    if (series[i].pct >= 99) {
      shadeFrom = series[i].t;
      break;
    }
  }
  const years: number[] = [];
  for (let year = new Date(x0).getUTCFullYear() + 1; year <= new Date(x1).getUTCFullYear(); year += 2) {
    years.push(Date.UTC(year, 0, 1));
  }
  const ticks = [10, 100, 1000, 10000, 100000].filter((tick) => tick > pMin && tick < pMax);
  const marks = halvings.slice(0, -1).flatMap((start, i) => {
    const span = halvings[i + 1] - start;
    return [
      { t: start + 0.37 * span, kind: "sell" as const },
      { t: start + 0.67 * span, kind: "buy" as const },
    ];
  }).filter((mark) => mark.t >= x0 && mark.t <= x1);

  function onMove(event: PointerEvent<SVGSVGElement>) {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * width;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < series.length; i++) {
      const dist = Math.abs(xOf(series[i].t) - px);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    setHover(best);
  }

  const hovered = hover == null ? null : series[hover];
  const last = series[series.length - 1];
  const lastZone = zoneOf(last.pct);

  return (
    <section className="overflow-hidden rounded-xl border border-line bg-white text-[#172033]">
      <div className="flex flex-wrap items-end justify-between gap-3 px-4 pt-4">
        <div>
          <h2 className="text-xl font-semibold">{asset.name} cycle timing</h2>
          <p className="mt-1 max-w-2xl text-sm text-[#5c6778]">
            Green is the bottom, at or below the 5th. Red is the top, at or above the 99th.
          </p>
        </div>
        <div className={`rounded-md px-3 py-2 text-right font-mono ${lastZone === "bot" ? "bg-[#d8f5e4] text-[#0b8f4d]" : lastZone === "top" ? "bg-[#ffe1e4] text-[#d3122a]" : "bg-[#eef2f6] text-[#1b3a4b]"}`}>
          <div className="text-lg font-semibold">{money(last.price)}</div>
          <div className="text-xs">{last.pct >= TOP_MARK ? "Top zone" : last.pct <= 1 ? "Bottom zone" : ordinal(last.pct)}</div>
        </div>
      </div>
      {asset.live ? (
        <p className="px-4 pt-2 font-mono text-[11px] leading-relaxed text-[#5c6778]">
          Today’s close in the formula: V = [ {asset.live.maturity.toFixed(2)} × ln({money(asset.live.price)} / {money(asset.live.average)}) + ln({money(asset.live.price)} / {money(asset.live.ath)}) ] / {asset.live.sigma.toFixed(4)} = {asset.live.score.toFixed(1)} → {ordinal(asset.live.pct)}. Refreshes with each new daily close.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-4 px-4 pt-3 text-xs text-[#5c6778]">
        <span className="inline-flex items-center gap-2"><i className="inline-block h-0.5 w-4 bg-[#1b3a4b]" /> Price</span>
        <span className="inline-flex items-center gap-2"><i className="inline-block h-2.5 w-2.5 rounded-sm bg-[#0b8f4d]" /> Bottom, 5th and below</span>
        <span className="inline-flex items-center gap-2"><i className="inline-block h-2.5 w-2.5 rounded-sm bg-[#d3122a]" /> Top, 99th and above</span>
        <span className="inline-flex items-center gap-2"><i className="inline-block h-2.5 w-4 bg-[#e7edf5]" /> After the last top</span>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full touch-none"
        role="img"
        aria-label={`${asset.name} price colored by the price-to-volatility zone`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <rect x={xOf(shadeFrom)} y={padT} width={Math.max(0, padL + innerW - xOf(shadeFrom))} height={priceH} fill="#e7edf5" />
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={padL} x2={padL + innerW} y1={yPrice(tick)} y2={yPrice(tick)} stroke="#eef1f4" />
            <text x={padL - 6} y={yPrice(tick) + 3} textAnchor="end" fill="#8b93a0" fontSize={10} fontFamily="IBM Plex Mono, ui-monospace, monospace">
              {tick >= 1000 ? `$${tick / 1000}k` : `$${tick}`}
            </text>
          </g>
        ))}
        {runs.map((run, index) => (
          <path key={index} d={line(run.pts, (bar) => yPrice(bar.price))} fill="none" stroke={stroke[run.zone]} strokeWidth={run.zone === "mid" ? 1.4 : 2.2} />
        ))}
        {asset.anchors.map((mark) => {
          const hot = mark.kind === "top" && mark.pct >= 99;
          const cold = mark.kind === "bottom" && mark.pct <= 5;
          return (
            <g key={mark.label}>
              <circle cx={xOf(mark.t)} cy={yPrice(mark.price)} r={3.4} fill={mark.kind === "top" ? TOP : BOT} />
              <text
                x={xOf(mark.t)}
                y={mark.kind === "top" ? yPrice(mark.price) - 8 : yPrice(mark.price) + 14}
                textAnchor="middle"
                fill={mark.kind === "top" ? TOP : BOT}
                fontSize={10}
                fontFamily="Outfit, sans-serif"
              >
                {hot || cold ? `${mark.label.split(" ").slice(0, 2).join(" ")} ${mark.pct >= 10 ? Math.round(mark.pct) : mark.pct.toFixed(1)}` : ""}
              </text>
            </g>
          );
        })}
        <text x={padL} y={pctTop - 10} fill="#5c6778" fontSize={12} fontFamily="Outfit, sans-serif">
          Percentile
        </text>
        <rect x={padL} y={yPct(100)} width={innerW} height={Math.max(1, yPct(99) - yPct(100))} fill="#ff8fa3" />
        <rect x={padL} y={yPct(5)} width={innerW} height={yPct(0) - yPct(5)} fill="#b6ebc8" />
        <line x1={padL} x2={padL + innerW} y1={yPct(99)} y2={yPct(99)} stroke={TOP} strokeWidth={1.4} />
        <line x1={padL} x2={padL + innerW} y1={yPct(5)} y2={yPct(5)} stroke={BOT} strokeDasharray="4 3" />
        <line x1={padL} x2={padL + innerW} y1={yPct(1)} y2={yPct(1)} stroke={BOT} strokeWidth={1.2} />
        <text x={padL + innerW - 4} y={yPct(5) - 4} textAnchor="end" fill={BOT} fontSize={10} fontFamily="IBM Plex Mono, ui-monospace, monospace">5</text>
        <text x={padL + innerW - 4} y={yPct(99) - 3} textAnchor="end" fill={TOP} fontSize={10} fontFamily="IBM Plex Mono, ui-monospace, monospace">99 top</text>
        {marks.map((mark) => (
          <line
            key={`${mark.kind}-${mark.t}`}
            x1={xOf(mark.t)}
            x2={xOf(mark.t)}
            y1={pctTop}
            y2={pctTop + pctH}
            stroke={mark.kind === "sell" ? TOP : BOT}
            strokeOpacity={0.35}
            strokeDasharray="2 3"
          />
        ))}
        <path d={line(series, (bar) => yPct(bar.pct))} fill="none" stroke={MID} strokeWidth={1.3} />
        {asset.signals.map((mark) => (
          <g key={`${mark.kind}-${mark.t}`}>
            <circle cx={xOf(mark.t)} cy={yPrice(mark.price)} r={mark.kind === "top" ? 5 : 4.5} fill={mark.kind === "top" ? TOP : BOT} stroke="#fff" strokeWidth={1} />
            <circle cx={xOf(mark.t)} cy={yPct(mark.pct)} r={4} fill={mark.kind === "top" ? TOP : BOT} stroke="#fff" strokeWidth={1} />
          </g>
        ))}
        {years.map((year) => (
          <text key={year} x={xOf(year)} y={pctTop + pctH + 16} textAnchor="middle" fill="#5c6778" fontSize={11} fontFamily="Outfit, sans-serif">
            {new Date(year).getUTCFullYear()}
          </text>
        ))}
        {hovered ? (
          <g>
            <line x1={xOf(hovered.t)} x2={xOf(hovered.t)} y1={padT} y2={pctTop + pctH} stroke="#b7c0cc" strokeDasharray="2 3" />
            <rect x={Math.min(xOf(hovered.t) + 8, width - 168)} y={padT + 8} width={150} height={36} rx={4} fill="#fff" stroke="#e4e8ee" />
            <text x={Math.min(xOf(hovered.t) + 16, width - 160)} y={padT + 22} fill="#172033" fontSize={11} fontFamily="Outfit, sans-serif">
              {dayLabel(hovered.t)}
            </text>
            <text x={Math.min(xOf(hovered.t) + 16, width - 160)} y={padT + 36} fill={stroke[zoneOf(hovered.pct)]} fontSize={11} fontFamily="IBM Plex Mono, ui-monospace, monospace">
              {money(hovered.price)} · {ordinal(hovered.pct)}
            </text>
          </g>
        ) : null}
      </svg>
      <div className="grid gap-2 px-4 pb-4 sm:grid-cols-2">
        {asset.signals.filter((mark) => mark.kind === "top").slice(-6).map((mark) => (
          <SignalRow key={`${mark.kind}-${mark.t}`} mark={mark} halvings={halvings} />
        ))}
        {asset.signals.filter((mark) => mark.kind === "bottom").slice(-4).map((mark) => (
          <SignalRow key={`${mark.kind}-${mark.t}`} mark={mark} halvings={halvings} />
        ))}
        {asset.signals.every((mark) => mark.kind !== "top") ? (
          <p className="text-xs text-[#5c6778]">No automatic top. This coin has not reached the 99 band.</p>
        ) : null}
      </div>
    </section>
  );
}

function SignalRow({
  mark,
  halvings,
}: {
  mark: AssetSnap["signals"][number];
  halvings: number[];
}) {
  const progress = progressAt(halvings, mark.t);
  return (
    <p className="font-mono text-xs text-[#3c4a5a]">
      <span className={mark.kind === "top" ? "text-[#d3122a]" : "text-[#0b8f4d]"}>
        {mark.kind === "top" ? "Top" : "Bottom"}
      </span>{" "}
      {dayLabel(mark.t)} · {money(mark.price)} · {mark.pct.toFixed(1)}
      {progress == null ? "" : ` · ${Math.round(progress * 100)}% of the halving cycle`}
      {mark.after90 == null ? "" : ` · ${mark.after90 >= 0 ? "+" : ""}${mark.after90.toFixed(0)}% after 90 days`}
    </p>
  );
}

function progressAt(halvings: number[], t: number): number | null {
  for (let i = 0; i < halvings.length - 1; i++) {
    if (t >= halvings[i] && t <= halvings[i + 1]) return (t - halvings[i]) / (halvings[i + 1] - halvings[i]);
  }
  return null;
}
