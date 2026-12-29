import { useId, useRef, useState, type PointerEvent } from "react";
import type { BchHalvingChart, BchWeek, BchZone } from "@/lib/cycle.functions";
import { formatPrice } from "@/lib/vol-model";

const DAY = 86_400_000;

function priceTick(n: number): string {
  if (n >= 1000) return `$${n / 1000}k`;
  return `$${n}`;
}

function stamp(t: number): string {
  return new Date(t).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function shortWhen(t: number): string {
  return new Date(t).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });
}

export function BchHalvingChart({ chart }: { chart: BchHalvingChart }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const clipId = useId().replace(/:/g, "");
  const weeks = chart.weeks;
  if (weeks.length < 10) return null;

  const width = 960;
  const height = 460;
  const padL = 16;
  const padR = 58;
  const padT = 14;
  const padB = 42;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const x0 = weeks[0].t;
  const x1 = Math.max(weeks[weeks.length - 1].t, ...chart.halvings) + 50 * DAY;
  const yMin = 40;
  const yMax = 8000;
  const xOf = (t: number) => padL + ((t - x0) / (x1 - x0)) * innerW;
  const yOf = (v: number) => {
    const n = Math.log(Math.max(v, yMin));
    const a = Math.log(yMin);
    const b = Math.log(yMax);
    return padT + innerH * (1 - (n - a) / (b - a));
  };
  const ticks = [50, 100, 200, 500, 1000, 2000, 5000];
  const years: number[] = [];
  for (let year = 2018; year <= 2029; year++) years.push(Date.UTC(year, 0, 1));
  const slot = ((7 * DAY) / (x1 - x0)) * innerW;
  const candleW = Math.max(1.4, slot * 0.62);
  const last = weeks[weeks.length - 1];
  const hovered = hover == null ? null : weeks[hover];

  function onMove(event: PointerEvent<SVGSVGElement>) {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * width;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < weeks.length; i++) {
      const dist = Math.abs(xOf(weeks[i].t) - px);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    setHover(bestDist < 14 ? best : null);
  }

  return (
    <section className="overflow-hidden rounded-xl border border-line bg-black">
      <div className="px-4 pt-4">
        <h2 className="text-lg font-semibold tracking-wide">Bitcoin Cash halving cycle</h2>
        <p className="mt-1 text-sm text-fg">Buy under the 5th percentile. Sell at the 99th and above.</p>
        <p className="font-mono text-xs text-muted">Price, weekly candles, log scale. Zones follow the price-to-volatility score.</p>
      </div>
      <div ref={wrapRef} className="px-2 pt-3">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full touch-none"
          role="img"
          aria-label="Bitcoin Cash price with price-to-volatility buy and sell zones"
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
        >
          <rect x={padL} y={padT} width={innerW} height={innerH} fill="#000" stroke="#3DDC84" />
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={padL}
                x2={padL + innerW}
                y1={yOf(tick)}
                y2={yOf(tick)}
                stroke="#163324"
              />
              <text
                x={padL + innerW + 6}
                y={yOf(tick) + 4}
                fill="#3DDC84"
                fontSize={11}
                fontFamily="IBM Plex Mono, ui-monospace, monospace"
              >
                {priceTick(tick)}
              </text>
            </g>
          ))}
          {years.map((year) => (
            <g key={year}>
              <line
                x1={xOf(year)}
                x2={xOf(year)}
                y1={padT}
                y2={padT + innerH}
                stroke="#163324"
              />
              <text
                x={xOf(year)}
                y={padT + innerH + 16}
                fill="#8d8d8d"
                fontSize={11}
                textAnchor="middle"
                fontFamily="Outfit, sans-serif"
              >
                {new Date(year).getUTCFullYear()}
              </text>
            </g>
          ))}
          <clipPath id={clipId}>
            <rect x={padL} y={padT} width={innerW} height={innerH} />
          </clipPath>
          <g clipPath={`url(#${clipId})`}>
            {chart.halvings.map((halving) => (
              <g key={halving}>
                <line x1={xOf(halving)} x2={xOf(halving)} y1={padT} y2={padT + innerH} stroke="#8d8d8d" strokeDasharray="3 4" />
                <text x={xOf(halving) + 4} y={padT + innerH - 8} fill="#d4d4d8" fontSize={10} fontFamily="Outfit, sans-serif">
                  Halving {shortWhen(halving)}
                </text>
              </g>
            ))}
            {chart.zones.map((zone) => {
              const color = zone.kind === "buy" ? "#3DDC84" : "#ff5a6a";
              const xStart = xOf(zone.start);
              const xEnd = Math.max(xOf(zone.end + 6 * DAY), xStart + 4);
              return (
                <rect
                  key={`${zone.kind}-${zone.start}`}
                  x={xStart}
                  y={padT}
                  width={Math.max(4, xEnd - xStart)}
                  height={innerH}
                  fill={color}
                  opacity={0.14}
                />
              );
            })}
            {weeks.map((week, index) => (
              <Candle key={week.t} week={week} x={xOf(week.t)} width={candleW} yOf={yOf} hot={index === hover} />
            ))}
            {chart.zones.map((zone) => (
              <ZoneMark key={`${zone.kind}-${zone.at}`} zone={zone} xOf={xOf} yOf={yOf} weeks={weeks} top={padT} bottom={padT + innerH} />
            ))}
          </g>
          <rect
            x={padL + innerW - 78}
            y={yOf(last.c) - 10}
            width={74}
            height={18}
            fill="#3DDC84"
          />
          <text
            x={padL + innerW - 41}
            y={yOf(last.c) + 3}
            textAnchor="middle"
            fill="#04140c"
            fontSize={11}
            fontFamily="IBM Plex Mono, ui-monospace, monospace"
          >
            {formatPrice(last.c)}
          </text>
          {hovered ? (
            <g>
              <line
                x1={xOf(hovered.t)}
                x2={xOf(hovered.t)}
                y1={padT}
                y2={padT + innerH}
                stroke="#d4d4d8"
                strokeDasharray="2 3"
              />
              <rect x={Math.min(xOf(hovered.t) + 8, width - 168)} y={padT + 8} width={150} height={48} rx={4} fill="#121212" stroke="#2a2a2a" />
              <text x={Math.min(xOf(hovered.t) + 16, width - 160)} y={padT + 26} fill="#f4f4f5" fontSize={12} fontFamily="Outfit, sans-serif">
                {stamp(hovered.t)}
              </text>
              <text x={Math.min(xOf(hovered.t) + 16, width - 160)} y={padT + 44} fill="#3DDC84" fontSize={12} fontFamily="IBM Plex Mono, ui-monospace, monospace">
                {formatPrice(hovered.c)}
              </text>
            </g>
          ) : null}
        </svg>
      </div>
      <div className="grid gap-2 px-4 pb-4 sm:grid-cols-2 lg:grid-cols-4">
        {chart.zones.map((zone) => (
          <article key={`${zone.kind}-${zone.at}`} className="rounded-lg border border-line bg-surface p-3">
            <h3 className={`font-mono text-xs uppercase ${zone.kind === "buy" ? "text-accent" : "text-fg"}`}>
              {zone.kind === "buy" ? "Buy zone" : "Sell zone"} · {zone.pct.toFixed(1)}th
            </h3>
            <p className="mt-2 text-sm">
              {stamp(zone.start)}
              {zone.end !== zone.start ? ` – ${stamp(zone.end)}` : ""}
            </p>
            <p className="text-sm">
              {zone.kind === "buy" ? "Low" : "High"} {stamp(zone.at)} · {formatPrice(zone.price)}
            </p>
            <p className="mt-1 font-mono text-sm text-muted">{zone.days} daily closes</p>
          </article>
        ))}
      </div>
      <p className="border-t border-line px-4 py-3 text-xs leading-relaxed text-muted">
        Green is a buy zone: the percentile was at or under the 5th. Red is a sell zone: it was at the 99th or above.
        The circle marks the lowest price in a buy zone and the highest price in a sell zone. The halving lines are only the calendar.
        The halving does not set the percentile. Both cycle lows were 480 to 512 days before a halving, and about 28 percent of the days in that window were under the 5th, against a 5 percent base rate. No buy-zone day has fallen within 30 days of a halving. The sells do not share a spot: May 2021 was 398 days after, April 2024 was the halving week itself at the 99.8th, and December 2024 was 248 days after. The 2020 halving day was only the 42nd.
        Not financial advice.
      </p>
    </section>
  );
}

function Candle({
  week,
  x,
  width,
  yOf,
  hot,
}: {
  week: BchWeek;
  x: number;
  width: number;
  yOf: (v: number) => number;
  hot: boolean;
}) {
  const up = week.c >= week.o;
  const color = up ? "#3DDC84" : "#ff4d4d";
  const yHigh = yOf(week.h);
  const yLow = yOf(week.l);
  const yOpen = yOf(week.o);
  const yClose = yOf(week.c);
  const top = Math.min(yOpen, yClose);
  const body = Math.max(1, Math.abs(yClose - yOpen));
  return (
    <g>
      <line x1={x} x2={x} y1={yHigh} y2={yLow} stroke={color} strokeWidth={hot ? 1.6 : 1} />
      <rect x={x - width / 2} y={top} width={width} height={body} fill={color} />
    </g>
  );
}

function ZoneMark({
  zone,
  xOf,
  yOf,
  weeks,
  top,
  bottom,
}: {
  zone: BchZone;
  xOf: (t: number) => number;
  yOf: (v: number) => number;
  weeks: BchWeek[];
  top: number;
  bottom: number;
}) {
  const week = weeks.reduce((best, row) => (Math.abs(row.t - zone.at) < Math.abs(best.t - zone.at) ? row : best));
  const y = zone.kind === "buy" ? yOf(week.l) : yOf(week.h);
  const color = zone.kind === "buy" ? "#3DDC84" : "#ff5a6a";
  const above = zone.kind === "sell" ? y > top + 36 : y > bottom - 48;
  return (
    <g>
      <circle cx={xOf(week.t)} cy={y} r={14} fill="none" stroke={color} strokeWidth={1.6} />
      <text
        x={xOf(week.t)}
        y={above ? y - 18 : y + 24}
        textAnchor="middle"
        fill={color}
        fontSize={11}
        fontFamily="Outfit, sans-serif"
      >
        {zone.kind === "buy" ? "BUY" : "SELL"} {zone.pct >= 10 ? zone.pct.toFixed(0) : zone.pct.toFixed(1)}
      </text>
    </g>
  );
}
