import { useRef, useState, type PointerEvent } from "react";
import type { PhaseCandle } from "@/lib/cycle.functions";
import { formatPrice } from "@/lib/vol-model";

const DAY = 86_400_000;

function rsiColor(rsi: number): string {
  const stops: [number, [number, number, number]][] = [
    [0, [59, 130, 246]],
    [30, [34, 197, 210]],
    [48, [61, 220, 132]],
    [62, [210, 190, 50]],
    [78, [245, 158, 11]],
    [100, [255, 70, 70]],
  ];
  const x = Math.min(100, Math.max(0, rsi));
  let i = 1;
  while (i < stops.length && stops[i][0] < x) i++;
  const [a0, c0] = stops[i - 1];
  const [a1, c1] = stops[Math.min(i, stops.length - 1)];
  const u = (x - a0) / (a1 - a0 || 1);
  const rgb = c0.map((c, k) => Math.round(c + (c1[k] - c) * u));
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

function marks(halvings: number[]) {
  const out: { t: number; kind: "sell" | "buy" | "halving"; frac: string }[] = [];
  for (let i = 0; i < halvings.length - 1; i++) {
    const span = halvings[i + 1] - halvings[i];
    out.push({ t: halvings[i], kind: "halving", frac: "0" });
    out.push({ t: halvings[i] + 0.37 * span, kind: "sell", frac: "0.37" });
    out.push({ t: halvings[i] + 0.67 * span, kind: "buy", frac: "0.67" });
  }
  return out;
}

export function PhaseChart({
  name,
  candles,
  halvings,
}: {
  name: string;
  candles: PhaseCandle[];
  halvings: number[];
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  if (candles.length < 20) return null;
  const events = marks(halvings);
  const width = 960;
  const height = 460;
  const padL = 16;
  const padR = 72;
  const padT = 16;
  const padB = 36;
  const last = candles[candles.length - 1];
  const x1 = Math.max(last.t, Date.now()) + 70 * DAY;
  const x0 = candles[0].t;
  const visible = events.filter((mark) => mark.t >= x0 - 20 * DAY && mark.t <= x1);
  const lows = candles.map((c) => c.l).filter((n) => n > 0);
  const highs = candles.map((c) => c.h);
  const yMin = Math.min(...lows) * 0.7;
  const yMax = Math.max(...highs) * 1.35;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const xOf = (t: number) => padL + ((t - x0) / (x1 - x0)) * innerW;
  const yOf = (v: number) => {
    const n = Math.log(Math.min(yMax, Math.max(yMin, v)));
    return padT + innerH * (1 - (n - Math.log(yMin)) / (Math.log(yMax) - Math.log(yMin)));
  };
  const slot = Math.max(2, (innerW / candles.length) * 0.72);
  const span = halvings.length > 1 ? halvings[halvings.length - 1] - halvings[halvings.length - 2] : 1;
  const progress = (Date.now() - halvings[halvings.length - 2]) / span;
  const tone = progress >= 0.6 && progress < 0.8 ? "buy" : progress >= 0.3 && progress < 0.45 ? "sell" : "mid";

  function onMove(event: PointerEvent<SVGSVGElement>) {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * width;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < candles.length; i++) {
      const dist = Math.abs(xOf(candles[i].t) - px);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    setHover(best);
  }

  const hovered = hover == null ? null : candles[hover];
  const ticks = [100, 1000, 10000, 100000].filter((tick) => tick > yMin && tick < yMax);

  return (
    <section className="overflow-hidden rounded-xl border border-line bg-[#0c1220] text-[#d6d8de]">
      <div className="flex flex-wrap items-end justify-between gap-3 px-4 pt-4">
        <div>
          <h2 className="text-lg font-semibold text-white">{name} · halving progress</h2>
          <p className="mt-1 max-w-2xl text-sm text-[#9aa3b2]">
            Weekly candles, colored by the 14-week RSI. Sell at 37% of the way to the next halving. Buy at 67%. Yellow is the halving.
          </p>
        </div>
        <div className="text-right">
          <div className="font-mono text-xl font-semibold text-white">
            {(progress * 100).toFixed(0)}%
          </div>
          <div className={`font-mono text-xs ${tone === "buy" ? "text-[#5ee0a0]" : tone === "sell" ? "text-[#ff6b7a]" : "text-[#9aa3b2]"}`}>
            {tone === "buy" ? "Buy zone" : tone === "sell" ? "Sell zone" : "Between the marks"}
          </div>
        </div>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full touch-none"
        role="img"
        aria-label={`${name} weekly candles with halving progress marks`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={padL} x2={padL + innerW} y1={yOf(tick)} y2={yOf(tick)} stroke="#1c2740" />
            <text x={width - 8} y={yOf(tick) + 4} textAnchor="end" fill="#6d7688" fontSize={11} fontFamily="IBM Plex Mono, ui-monospace, monospace">
              {tick >= 1000 ? tick.toLocaleString("en-US") : tick}
            </text>
          </g>
        ))}
        {candles.map((candle) => {
          const x = xOf(candle.t);
          const color = rsiColor(candle.rsi);
          const yHigh = yOf(candle.h);
          const yLow = yOf(candle.l);
          const yOpen = yOf(candle.o);
          const yClose = yOf(candle.c);
          return (
            <g key={candle.t}>
              <line x1={x} x2={x} y1={yHigh} y2={yLow} stroke={color} strokeWidth={1} />
              <rect
                x={x - slot / 2}
                y={Math.min(yOpen, yClose)}
                width={slot}
                height={Math.max(1, Math.abs(yClose - yOpen))}
                fill={color}
              />
            </g>
          );
        })}
        {visible.map((mark) => {
          const x = xOf(mark.t);
          const color = mark.kind === "sell" ? "#ff5a6a" : mark.kind === "buy" ? "#5b8cff" : "#e6c84a";
          const prior = candles.reduce((best, candle) =>
            Math.abs(candle.t - mark.t) < Math.abs(best.t - mark.t) ? candle : best,
          );
          const labelY = mark.kind === "sell" ? padT + 28 : mark.kind === "buy" ? yOf(prior.c) - 18 : padT + 16;
          return (
            <g key={`${mark.kind}-${mark.t}`}>
              <line x1={x} x2={x} y1={padT} y2={padT + innerH} stroke={color} strokeWidth={1.2} />
              {mark.kind !== "halving" ? (
                <text x={x + 4} y={Math.max(padT + 14, labelY)} fill={color} fontSize={12} fontFamily="Outfit, sans-serif">
                  {mark.kind === "sell" ? "SELL" : "BUY"}
                </text>
              ) : null}
              <text x={x} y={height - 10} textAnchor="middle" fill="#8b93a3" fontSize={11} fontFamily="IBM Plex Mono, ui-monospace, monospace">
                {mark.frac}
              </text>
            </g>
          );
        })}
        <rect x={padL + innerW - 8} y={yOf(last.c) - 18} width={78} height={34} rx={3} fill={tone === "buy" ? "#14382a" : "#121a2e"} stroke={tone === "buy" ? "#3DDC84" : "#2a3548"} />
        <text x={padL + innerW + 30} y={yOf(last.c) - 4} textAnchor="middle" fill="#3DDC84" fontSize={12} fontFamily="IBM Plex Mono, ui-monospace, monospace">
          {formatPrice(last.c)}
        </text>
        <text x={padL + innerW + 30} y={yOf(last.c) + 10} textAnchor="middle" fill={tone === "buy" ? "#7dffa8" : "#9aa3b2"} fontSize={10} fontFamily="Outfit, sans-serif">
          {tone === "buy" ? "BUY" : tone === "sell" ? "SELL" : ""}
        </text>
        {hovered ? (
          <g>
            <rect x={Math.min(xOf(hovered.t) + 8, width - 210)} y={padT + 8} width={150} height={36} rx={4} fill="#121a2e" stroke="#2a3548" />
            <text x={Math.min(xOf(hovered.t) + 16, width - 202)} y={padT + 22} fill="#fff" fontSize={11} fontFamily="Outfit, sans-serif">
              {new Date(hovered.t).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}
            </text>
            <text x={Math.min(xOf(hovered.t) + 16, width - 202)} y={padT + 36} fill="#3DDC84" fontSize={11} fontFamily="IBM Plex Mono, ui-monospace, monospace">
              {formatPrice(hovered.c)} · RSI {Math.round(hovered.rsi)}
            </text>
          </g>
        ) : null}
      </svg>
    </section>
  );
}
