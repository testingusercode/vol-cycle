import { memo, useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { percentileColor, type Bar } from "@/lib/vol-model";

type Span = "all" | "4y" | "1y";

type Props = {
  series: Bar[];
  windowStart: number;
  windowEnd: number;
  halving: number;
  span: Span;
  /** First traded day. The score line starts later, after the volatility window. */
  origin?: number;
  halvingLabel?: string;
  windowLabel?: string;
};

const LEVELS = [0, 25, 50, 75, 100];

function fmtMonth(t: number): string {
  return new Date(t).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

const YEAR_MS = 365.25 * 86_400_000;

function axisTicks(x0: number, x1: number, narrow: boolean): { t: number; label: string }[] {
  const days = (x1 - x0) / 86_400_000;
  const ticks: { t: number; label: string }[] = [];
  const start = new Date(x0);
  if (days > 2200) {
    for (let y = start.getUTCFullYear(); y <= new Date(x1).getUTCFullYear(); y += 2) {
      const t = Date.UTC(y, 0, 1);
      if (t > x0 + 20 * 86_400_000 && t < x1) ticks.push({ t, label: String(y) });
    }
    return ticks;
  }
  const step = days > 800 ? 6 : narrow ? 2 : 1;
  let y = start.getUTCFullYear();
  let m = start.getUTCMonth();
  const end = x1;
  for (let guard = 0; guard < 40; guard++) {
    const t = Date.UTC(y, m, 1);
    if (t > end) break;
    if (t > x0 + 12 * 86_400_000) {
      const month = new Date(t).toLocaleString("en-US", { month: "short", timeZone: "UTC" });
      const yearBit = String(y).slice(2);
      ticks.push({
        t,
        label: m === 0 || ticks.length === 0 ? `${month} ${yearBit}` : month,
      });
    }
    m += step;
    while (m > 11) {
      m -= 12;
      y += 1;
    }
  }
  return ticks;
}

function exactPrice(n: number): string {
  if (n >= 1000) {
    return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (n >= 1) return `$${n.toFixed(2)}`;
  return `$${n.toFixed(4)}`;
}

const Segments = memo(function Segments({
  plotted,
  x0,
  spanMs,
  padL,
  innerW,
  padT,
  innerH,
  clipId,
  strokeWidth,
}: {
  plotted: Bar[];
  x0: number;
  spanMs: number;
  padL: number;
  innerW: number;
  padT: number;
  innerH: number;
  clipId: string;
  strokeWidth: number;
}) {
  const xOf = (t: number) => padL + ((t - x0) / spanMs) * innerW;
  const yOf = (pct: number) => padT + ((100 - pct) / 100) * innerH;
  return (
    <g clipPath={`url(#${clipId})`}>
      {plotted.map((bar, i) => {
        if (i === 0) return null;
        const prev = plotted[i - 1];
        return (
          <line
            key={bar.t}
            x1={xOf(prev.t)}
            y1={yOf(prev.pct)}
            x2={xOf(bar.t)}
            y2={yOf(bar.pct)}
            stroke={percentileColor(bar.pct)}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
        );
      })}
    </g>
  );
});

export function RainbowChart({
  series,
  windowStart,
  windowEnd,
  halving,
  span,
  origin,
  halvingLabel = "Halving",
  windowLabel = "Aug\u2013Sep 2029",
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [hover, setHover] = useState<number | null>(null);
  const clipId = useId().replace(/:/g, "");

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const apply = () => setWidth(Math.max(320, el.clientWidth));
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const height = width < 640 ? 300 : 420;
  const padL = 12;
  const padR = width < 640 ? 36 : 44;
  const padT = 16;
  const padB = 36;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const last = series[series.length - 1];
  const firstT = series[0]?.t ?? windowStart;
  const lastT = last?.t ?? windowEnd;
  let x0 = firstT;
  let x1 = windowEnd;
  if (span === "4y") {
    x0 = Math.max(firstT, lastT - 4 * YEAR_MS);
    x1 = lastT;
  } else if (span === "1y") {
    x0 = Math.max(firstT, lastT - YEAR_MS);
    x1 = lastT;
  } else if (origin != null && origin < firstT) {
    x0 = origin;
  }
  const view = series.filter((bar) => bar.t >= x0 - 3 * 86_400_000 && bar.t <= x1 + 86_400_000);
  const plotted = view.length > 1 ? view : series;
  const spanMs = Math.max(1, x1 - x0);

  const xOf = (t: number) => padL + ((t - x0) / spanMs) * innerW;
  const yOf = (pct: number) => padT + ((100 - pct) / 100) * innerH;
  const ticks = axisTicks(x0, x1, width < 640).filter((tick) => {
    if (!(origin != null && origin < firstT - 20 * 86_400_000 && span === "all")) return true;
    return xOf(tick.t) > padL + 78;
  });
  const showFuture = span === "all";
  const showOrigin = span === "all" && origin != null && origin < firstT - 20 * 86_400_000;
  const active = hover != null ? plotted[hover] ?? plotted[plotted.length - 1] : last;

  function onMove(event: PointerEvent<SVGSVGElement>) {
    if (!plotted.length) return;
    const svg = event.currentTarget;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const loc = point.matrixTransform(matrix.inverse());
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < plotted.length; i++) {
      const dx = xOf(plotted[i].t) - loc.x;
      const dy = yOf(plotted[i].pct) - loc.y;
      const dist = dx * dx + dy * dy;
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    setHover(best);
  }

  return (
    <div ref={wrapRef} className="relative w-full">
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Price-to-volatility percentile"
        className="block touch-none"
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <rect width={width} height={height} fill="#000" />
        {LEVELS.map((level) => (
          <g key={level}>
            <line
              x1={padL}
              x2={width - padR}
              y1={yOf(level)}
              y2={yOf(level)}
              stroke="#2e2e2e"
              strokeWidth={1}
            />
            <text
              x={width - padR + 8}
              y={yOf(level) + 4}
              fill="#d4d4d8"
              fontSize={12}
              fontFamily="IBM Plex Mono, ui-monospace, monospace"
            >
              {level}
            </text>
          </g>
        ))}
        <line
          x1={padL}
          x2={width - padR}
          y1={yOf(99)}
          y2={yOf(99)}
          stroke="#ef3228"
          strokeWidth={1.5}
        />
        <text
          x={padL + 8}
          y={yOf(99) - 6}
          fill="#ff4d3a"
          fontSize={12}
          fontFamily="IBM Plex Mono, ui-monospace, monospace"
        >
          99 top
        </text>
        {showFuture ? (
          <>
            <rect
              x={xOf(windowStart)}
              y={padT}
              width={Math.max(0, xOf(windowEnd) - xOf(windowStart))}
              height={innerH}
              fill="#38bdf8"
              opacity={0.13}
            />
            <line
              x1={xOf(halving)}
              x2={xOf(halving)}
              y1={padT}
              y2={padT + innerH}
              stroke="#71717a"
              strokeDasharray="3 4"
            />
            <text
              x={Math.max(padL + 4, xOf(windowStart) - 8)}
              y={padT + 16}
              fill="#7dd3fc"
              fontSize={11}
              fontFamily="Outfit, sans-serif"
              textAnchor="end"
            >
              {windowLabel}
            </text>
            <text
              x={xOf(halving) + 6}
              y={padT + innerH - 8}
              fill="#a1a1aa"
              fontSize={11}
              fontFamily="Outfit, sans-serif"
            >
              {halvingLabel}
            </text>
          </>
        ) : null}
        <clipPath id={clipId}>
          <rect x={padL} y={padT} width={innerW} height={innerH} />
        </clipPath>
        <Segments
          plotted={plotted}
          x0={x0}
          spanMs={spanMs}
          padL={padL}
          innerW={innerW}
          padT={padT}
          innerH={innerH}
          clipId={clipId}
          strokeWidth={width < 640 ? 1.4 : 1.7}
        />
        {ticks.map((tick) => (
          <text
            key={tick.t}
            x={xOf(tick.t)}
            y={height - 12}
            fill="#f4f4f5"
            fontSize={span === "all" ? 13 : 11}
            fontFamily="Outfit, sans-serif"
            fontWeight={600}
            textAnchor="middle"
          >
            {tick.label}
          </text>
        ))}
        {showOrigin ? (
          <text
            x={padL + 2}
            y={height - 12}
            fill="#f4f4f5"
            fontSize={12}
            fontFamily="Outfit, sans-serif"
            fontWeight={600}
            textAnchor="start"
          >
            Aug 2017
          </text>
        ) : null}
        {last ? (
          <>
            <circle cx={xOf(last.t)} cy={yOf(last.pct)} r={5.5} fill="#fff" />
            <circle
              cx={xOf(last.t)}
              cy={yOf(last.pct)}
              r={2.4}
              fill={percentileColor(last.pct)}
            />
          </>
        ) : null}
        {active && hover != null ? (
          <>
            <line
              x1={xOf(active.t)}
              x2={xOf(active.t)}
              y1={padT}
              y2={padT + innerH}
              stroke="#a1a1aa"
              strokeDasharray="2 3"
            />
            <line
              x1={padL}
              x2={width - padR}
              y1={yOf(active.pct)}
              y2={yOf(active.pct)}
              stroke="#a1a1aa"
              strokeDasharray="2 3"
            />
            <circle cx={xOf(active.t)} cy={yOf(active.pct)} r={6} fill="#fff" />
            <circle
              cx={xOf(active.t)}
              cy={yOf(active.pct)}
              r={3}
              fill={percentileColor(active.pct)}
            />
          </>
        ) : null}
      </svg>
      {active && hover != null ? (
        <div
          className="pointer-events-none absolute z-10 rounded-md bg-surface/95 px-3 py-2 font-mono text-xs text-fg"
          style={{
            left: xOf(active.t),
            top: Math.min(height - 78, Math.max(8, yOf(active.pct) - 18)),
            transform:
              xOf(active.t) > width * 0.62
                ? "translateX(calc(-100% - 14px))"
                : "translateX(14px)",
          }}
        >
          <div className="text-muted">{fmtMonth(active.t)}</div>
          <div className="mt-1 text-sm text-fg">{exactPrice(active.price)}</div>
          <div className="text-muted">{active.pct.toFixed(1)} percentile</div>
        </div>
      ) : active ? (
        <div className="pointer-events-none absolute top-3 left-3 rounded-md bg-surface/95 px-3 py-2 font-mono text-xs text-fg">
          <div className="text-muted">{fmtMonth(active.t)} \u00b7 latest</div>
          <div className="mt-1 text-sm text-fg">{exactPrice(active.price)}</div>
          <div className="text-muted">{active.pct.toFixed(1)} percentile</div>
        </div>
      ) : null}
    </div>
  );
}
