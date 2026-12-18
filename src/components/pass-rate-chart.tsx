export interface ChartPoint {
  id: number;
  value: number;
  label: string;
}

interface Props {
  points: ChartPoint[];
  selectedId: number;
  compareId: number;
  baseline: number | null;
}

const W = 820;
const H = 260;
const PAD = { l: 48, r: 24, t: 24, b: 40 };
const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Server-rendered SVG line chart. No client JavaScript needed. */
export function PassRateChart({ points, selectedId, compareId, baseline }: Props) {
  const n = points.length;
  const innerW = W - PAD.l - PAD.r;
  const innerH = H - PAD.t - PAD.b;
  const x = (i: number) => (n === 1 ? PAD.l + innerW / 2 : PAD.l + (i * innerW) / (n - 1));
  const y = (v: number) => PAD.t + (1 - v) * innerH;

  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const area = `${line} L${x(n - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z`;
  const grid = [0, 0.25, 0.5, 0.75, 1];

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Pass rate by run">
      <defs>
        <linearGradient id="area-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="var(--improve)" stopOpacity="0.22" />
          <stop offset="100%" stopColor="var(--improve)" stopOpacity="0" />
        </linearGradient>
      </defs>

      {grid.map((g) => (
        <g key={g}>
          <line x1={PAD.l} x2={W - PAD.r} y1={y(g)} y2={y(g)} className="grid-line" />
          <text x={PAD.l - 10} y={y(g) + 4} className="axis" textAnchor="end">
            {pct(g)}
          </text>
        </g>
      ))}

      {baseline !== null && (
        <g>
          <line x1={PAD.l} x2={W - PAD.r} y1={y(baseline)} y2={y(baseline)} className="baseline-line" />
          <text x={W - PAD.r} y={y(baseline) - 8} className="axis" textAnchor="end">
            baseline {pct(baseline)}
          </text>
        </g>
      )}

      <path d={area} fill="url(#area-fill)" />
      <path d={line} className="series" />

      {points.map((p, i) => {
        const isSelected = p.id === selectedId;
        const isCompare = p.id === compareId;
        return (
          <g key={p.id}>
            <title>{`#${p.id} · ${p.label} · ${pct(p.value)}`}</title>
            <circle
              cx={x(i)}
              cy={y(p.value)}
              r={isSelected ? 6 : isCompare ? 5 : 3.5}
              className={isSelected ? "dot dot-selected" : isCompare ? "dot dot-compare" : "dot"}
            />
            <text x={x(i)} y={H - 14} className="axis" textAnchor="middle">
              #{p.id}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
