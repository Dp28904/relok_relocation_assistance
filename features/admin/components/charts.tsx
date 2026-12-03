import React from 'react';

/**
 * Plain SVG bar chart. Hover (or focus) a bar to read its day and value. No chart library:
 * 30 numbers do not justify shipping one to the browser.
 */
export function TrendBars({
  data,
  label,
  color = 'var(--color-brand)',
}: {
  data: { label: string; value: number }[];
  label: string;
  color?: string;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((n, d) => n + d.value, 0);
  const w = 100 / Math.max(1, data.length);

  return (
    <figure>
      <figcaption className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-ink">{label}</span>
        <span className="text-sm tabular-nums text-muted">{total.toLocaleString('en-IN')} in total</span>
      </figcaption>
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="mt-2 h-24 w-full" role="img" aria-label={`${label}, ${total} in total`}>
        <line x1="0" y1="39.5" x2="100" y2="39.5" stroke="var(--color-line)" strokeWidth="0.4" vectorEffect="non-scaling-stroke" />
        {data.map((d, i) => {
          const h = d.value === 0 ? 0.6 : Math.max(1.2, (d.value / max) * 36);
          return (
            <rect
              key={d.label}
              x={i * w + w * 0.15}
              y={39.5 - h}
              width={w * 0.7}
              height={h}
              rx="0.6"
              fill={d.value === 0 ? 'var(--color-line)' : color}
              opacity={d.value === 0 ? 1 : 0.9}
            >
              <title>{`${d.label}: ${d.value}`}</title>
            </rect>
          );
        })}
      </svg>
      <div className="mt-1 flex justify-between text-[11px] text-faint">
        <span>{data[0]?.label}</span>
        <span>{data[data.length - 1]?.label}</span>
      </div>
    </figure>
  );
}

/** Horizontal bars with the number at the end. Widths are relative to the largest row (or `max`). */
export function HBars({
  rows,
  max,
  empty = 'Nothing yet.',
  color = 'bg-brand',
}: {
  rows: { label: string; value: number; hint?: string }[];
  max?: number;
  empty?: string;
  color?: string;
}) {
  if (rows.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  const top = max ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate text-ink">{r.label}</span>
            <span className="shrink-0 tabular-nums text-body">
              {r.value.toLocaleString('en-IN')}
              {r.hint && <span className="ml-1.5 text-xs text-faint">{r.hint}</span>}
            </span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-canvas">
            <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(2, (r.value / top) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
