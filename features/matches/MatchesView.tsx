"use client";

import React, { useMemo, useState } from 'react';
import { Info, Users } from 'lucide-react';
import { searchRoommates } from '@/actions/profile.actions';
import { useServerData } from '@/hooks/useServerData';
import { PageHeader } from '@/components/layout/PageContainer';
import { EmptyState, Skeleton } from '@/components/common/EmptyState';
import { ButtonLink } from '@/components/ui/Button';
import { SearchInput } from '@/components/ui/SearchInput';
import { selectClasses } from '@/components/ui/Input';
import { CitySelect } from '@/components/common/CitySelect';
import { RoommateCard } from '@/features/marketplace/components/RoommateCard';
import { asCity } from '@/lib/cities';
import { knownArea } from '@/lib/geo';
import { AreaPicker, AreaSections } from '@/features/marketplace/components/AreaPicker';


/**
 * People looking for a roommate, with the reasons for each score. Opens on the member's own area:
 * its people first, then nearby areas, then the rest of the city; best fit first inside each group.
 */
export function MatchesView({
  home,
  initial,
}: {
  home: { city: string; area: string | null };
  /** The first results, fetched by the page on the server for the member's own city and area. */
  initial?: { city: string; area: string; result: Awaited<ReturnType<typeof searchRoommates>> };
}) {
  const [city, setCity] = useState<string>(asCity(home.city));
  const [area, setArea] = useState<string>(knownArea(home.city, home.area) ?? '');
  const changeCity = (next: string) => {
    setCity(next);
    setArea(next === home.city ? knownArea(next, home.area) ?? '' : '');
  };
  const [minScore, setMinScore] = useState(0);
  const [query, setQuery] = useState('');

  const seed = initial && initial.city === asCity(home.city) && initial.area === (knownArea(home.city, home.area) ?? '') ? initial.result : null;
  const { data, isLoading, error } = useServerData(() => searchRoommates({ city, area: area || undefined, limit: 50 }), [city, area], seed);
  const people = data?.items ?? [];
  const scored = people.some((p) => p.match?.score != null);

  const q = query.trim().toLowerCase();
  const visible = useMemo(
    () =>
      people.filter(
        (p) =>
          (!minScore || (p.match?.score ?? 0) >= minScore) &&
          (!q || `${p.name} ${p.occupation} ${p.locality ?? ''}`.toLowerCase().includes(q))
      ),
    [people, minScore, q]
  );

  return (
    <>
      <PageHeader
        title="Matches"
        description="People looking for a roommate, ranked by how well your budget, food, smoking and tidiness preferences fit theirs."
      />

      {!isLoading && people.length > 0 && !scored && (
        <div className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex gap-2 text-sm text-body">
            <Info className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
            Add your preferences to see a match score for each person, and why.
          </p>
          <ButtonLink href="/profile" variant="secondary" size="sm">
            Add preferences
          </ButtonLink>
        </div>
      )}

      <div className="flex flex-col gap-3 rounded-xl border border-line bg-white p-3 sm:flex-row">
        <SearchInput value={query} onChange={setQuery} placeholder="Search by name, job or area" className="flex-1" />
        <div className="flex gap-2">
          <CitySelect aria-label="City" value={city} onChange={changeCity} className={selectClasses} />
          <AreaPicker city={city} value={area} onChange={setArea} />
          <select
            aria-label="Minimum match"
            value={minScore}
            onChange={(e) => setMinScore(Number(e.target.value))}
            className={selectClasses}
            disabled={!scored}
          >
            <option value={0}>Any match</option>
            <option value={50}>50% or more</option>
            <option value={70}>70% or more</option>
            <option value={85}>85% or more</option>
          </select>
        </div>
      </div>

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}

      {isLoading && !data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-48" />
          ))}
        </div>
      ) : visible.length > 0 ? (
        <AreaSections items={visible} area={area} city={city} noun="people" render={(p) => <RoommateCard key={p.id} roommate={p} />} />
      ) : (
        <EmptyState
          icon={Users}
          title={people.length ? 'No one matches these filters' : `No one is looking in ${city} yet`}
          description={people.length ? 'Lower the minimum match or clear the search.' : 'Try another city. New people join every day.'}
        />
      )}
    </>
  );
}
