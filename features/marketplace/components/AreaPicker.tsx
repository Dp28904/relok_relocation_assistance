"use client";

import React from 'react';
import { MapPin } from 'lucide-react';
import { selectClasses } from '@/components/ui/Input';
import { localitiesOf } from '@/lib/cities';
import { NEAR_KM, type AreaTier } from '@/lib/geo';

/** "My area" dropdown. Empty means the whole city, in the usual order. */
export function AreaPicker({ city, value, onChange }: { city: string; value: string; onChange: (area: string) => void }) {
  return (
    <label className="relative inline-flex items-center">
      <span className="sr-only">Area</span>
      <MapPin className="pointer-events-none absolute left-2.5 size-4 text-faint" aria-hidden />
      <select aria-label="Area" value={value} onChange={(e) => onChange(e.target.value)} className={`${selectClasses} pl-8`}>
        <option value="">All of {city}</option>
        {localitiesOf(city).map((a) => (
          <option key={a} value={a}>
            {a}
          </option>
        ))}
      </select>
    </label>
  );
}

const SECTION: Record<AreaTier, (area: string, city: string) => { title: string; hint?: string }> = {
  here: (area) => ({ title: `In ${area}` }),
  near: (area) => ({ title: `Near ${area}`, hint: `Within about ${NEAR_KM} km, closest first` }),
  elsewhere: (_area, city) => ({ title: `Elsewhere in ${city}` }),
};

/**
 * Lists items in sections: the chosen area first, then nearby, then the rest of the city. Without an
 * area it is one plain grid. `items` must already be ordered (the server does that).
 */
export function AreaSections<T extends { areaTier?: AreaTier }>({
  items,
  area,
  city,
  noun,
  render,
}: {
  items: T[];
  area: string;
  city: string;
  /** "rooms" or "people", for the note shown when the chosen area has none. */
  noun: string;
  render: (item: T) => React.ReactNode;
}) {
  const grid = 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3';
  if (!area) return <div className={grid}>{items.map(render)}</div>;

  const tiers: AreaTier[] = ['here', 'near', 'elsewhere'];
  const groups = tiers.map((t) => ({ tier: t, rows: items.filter((i) => (i.areaTier ?? 'elsewhere') === t) })).filter((g) => g.rows.length > 0);
  const hasHere = groups.some((g) => g.tier === 'here');

  return (
    <div className="space-y-8">
      {!hasHere && (
        <p role="status" className="rounded-lg border border-line bg-white px-4 py-3 text-sm text-body">
          No {noun} in {area} yet. Showing the closest areas first.
        </p>
      )}
      {groups.map((g) => {
        const { title, hint } = SECTION[g.tier](area, city);
        return (
          <section key={g.tier} aria-label={title} className="space-y-3">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h2 className="text-base font-semibold text-ink">{title}</h2>
              <span className="text-sm text-muted">{g.rows.length}</span>
              {hint && <span className="text-xs text-faint">{hint}</span>}
            </div>
            <div className={grid}>{g.rows.map(render)}</div>
          </section>
        );
      })}
    </div>
  );
}
