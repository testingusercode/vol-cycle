import { useId, useRef, useState, type PointerEvent } from "react";
import type { MvrvPoint, MvrvSnap } from "@/lib/cycle.functions";
import { formatPrice } from "@/lib/vol-model";

function money(n: number): string {
  if (n >= 1e12) return `$${(n / 1e12).toFixed(n >= 10e12 ? 0 : 1)}T`;
  if (n >= 1e9) return `$${(n / 1e9).toFixed(n >= 10e9 ? 0 : 1)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(0)}M`;
  return `$${(n / 1e3).toFixed(0)}k`;
}

function dayLabel(t: number): string {
  return new Date(t).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function MvrvChart({ data }: { data: MvrvSnap }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const clipId = useId().replace(/:/g, "");
  const points = data.points;
  if (points.length < 10) return null;

  const width = 960;
  const height = 460;
  const padL = 62;
  const padR = 36;
  const padT = 16;
  const padB = 36;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const x0 = points[0].t;
  const x1 = points[points.length - 1].t;
  const zMin = -1;
  const zMax = 10;
  const capMin = 1e5;
  const capMax = 2e12;
  const xOf = (t: number) => padL + ((t - x0) / (x1 - x0)) * innerW;
  const yZ = (z: number) => padT + innerH * (1 - (z - zMin) / (zMax - zMin));
  const yCap = (v: number) => {
    const n = Math.log(Math.min(capMax, Math.max(capMin, v)));
    return padT + innerH * (1 - (n - Math.log(capMin)) / (Math.log(capMax) - Math.log(capMin)));
  };
  const capTicks = [1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12];
  const zTicks = [0, 2, 4, 6, 8, 10];
  const years: number[] = [];
  for (let year = 2012; year <= 2026; year += 2) years.push(Date.UTC(year, 0, 1));

  const line = (pick: (point: MvrvPoint) => number) =>
    points
      .map((point, index) => `${index ? "L" : "M"}${xOf(point.t).toFixed(1)},${pick(point).toFixed(1)}`)
      .join("");

  function onMove(event: PointerEvent<SVGSVGElement>) {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * width;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < points.length; i++) {
      const dist = Math.abs(xOf(points[i].t) - px);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    setHover(best);
  }

  const hovered = hover == null ? null : points[hover];
  const band = (z0: number, z1: number) => {
    const y = yZ(Math.max(z0, z1));
    const h = Math.abs(yZ(z0) - yZ(z1));
    return { y, h };
  };
  const green = band(-0.8, 0.1);
  const red = band(7, 10);

  return (
    <section className="overflow-hidden rounded-xl border border-line bg-[#f6f7f8] text-[#1c1c1c]">
      <div className="flex flex-wrap items-end justify-between gap-3 px-4 pt-4">
        <div>
          <h2 className="text-lg font-semibold">Bitcoin: MVRV Z-Score</h2>
          <p className="mt-1 text-sm text-[#555]">
            How far market cap sits from realized cap, in standard deviations of market cap.
          </p>
        </div>
        <div className="text-right">
          <div className="font-mono text-2xl font-semibold text-[#e08900]">{data.z.toFixed(2)}</div>
          <div className="font-mono text-xs text-[#666]">{dayLabel(data.asOf)}</div>
        </div>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="mt-2 h-auto w-full touch-none"
        role="img"
        aria-label="Bitcoin market cap, realized cap, and MVRV z-score"
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <rect x={padL} y={padT} width={innerW} height={innerH} fill="#fff" />
        <rect x={padL} y={green.y} width={innerW} height={green.h} fill="#b7ebc6" opacity={0.55} />
        <rect x={padL} y={red.y} width={innerW} height={red.h} fill="#f6b6c2" opacity={0.45} />
        {capTicks.map((tick) => (
          <g key={tick}>
            <line x1={padL} x2={padL + innerW} y1={yCap(tick)} y2={yCap(tick)} stroke="#ececec" />
            <text x={padL - 8} y={yCap(tick) + 4} textAnchor="end" fill="#888" fontSize={11} fontFamily="IBM Plex Mono, ui-monospace, monospace">
              {money(tick)}
            </text>
          </g>
        ))}
        {zTicks.map((tick) => (
          <text key={tick} x={padL + innerW + 8} y={yZ(tick) + 4} fill="#c47a00" fontSize={11} fontFamily="IBM Plex Mono, ui-monospace, monospace">
            {tick}
          </text>
        ))}
        {years.map((year) => (
          <text key={year} x={xOf(year)} y={padT + innerH + 18} textAnchor="middle" fill="#888" fontSize={11} fontFamily="Outfit, sans-serif">
            {new Date(year).getUTCFullYear()}
          </text>
        ))}
        <clipPath id={clipId}>
          <rect x={padL} y={padT} width={innerW} height={innerH} />
        </clipPath>
        <g clipPath={`url(#${clipId})`}>
          <path d={line((point) => yCap(point.realized))} fill="none" stroke="#3aa0c8" strokeWidth={1.6} />
          <path d={line((point) => yCap(point.mcap))} fill="none" stroke="#111" strokeWidth={1.5} />
          <path d={line((point) => yZ(point.z))} fill="none" stroke="#f0a020" strokeWidth={1.5} />
        </g>
        {hovered ? (
          <g>
            <line x1={xOf(hovered.t)} x2={xOf(hovered.t)} y1={padT} y2={padT + innerH} stroke="#999" strokeDasharray="2 3" />
            <rect x={Math.min(xOf(hovered.t) + 8, width - 210)} y={padT + 8} width={190} height={62} rx={4} fill="#fff" stroke="#ddd" />
            <text x={Math.min(xOf(hovered.t) + 16, width - 202)} y={padT + 26} fill="#222" fontSize={12} fontFamily="Outfit, sans-serif">
              {dayLabel(hovered.t)}
            </text>
            <text x={Math.min(xOf(hovered.t) + 16, width - 202)} y={padT + 44} fill="#111" fontSize={12} fontFamily="IBM Plex Mono, ui-monospace, monospace">
              {money(hovered.mcap)} mcap
            </text>
            <text x={Math.min(xOf(hovered.t) + 16, width - 202)} y={padT + 60} fill="#e08900" fontSize={12} fontFamily="IBM Plex Mono, ui-monospace, monospace">
              z {hovered.z.toFixed(2)}
            </text>
          </g>
        ) : null}
      </svg>
      <div className="flex flex-wrap justify-center gap-4 px-4 pb-2 text-xs text-[#444]">
        <span><i className="mr-1 inline-block h-2 w-4 bg-[#3aa0c8]" /> Realized cap</span>
        <span><i className="mr-1 inline-block h-2 w-4 bg-[#111]" /> Market cap</span>
        <span><i className="mr-1 inline-block h-2 w-4 bg-[#f0a020]" /> Z-score</span>
      </div>
      <p className="px-4 pb-4 text-xs leading-relaxed text-[#555]">
        Cycle lows on this series:{" "}
        {data.lows
          .map((low) => `${low.year} ${low.z.toFixed(2)}`)
          .join(", ")}
        . Realized price is {formatPrice(data.realizedPrice)}. Matching the 2022 low of −0.36 would put Bitcoin near {formatPrice(data.priceAt036)} at today’s realized cap.
        Green is the bottom zone, below about 0.1. Red is the top zone, above 7. Coin Metrics market cap and MVRV. The z-score is market cap minus realized cap, divided by the running standard deviation of market cap.
      </p>
    </section>
  );
}
