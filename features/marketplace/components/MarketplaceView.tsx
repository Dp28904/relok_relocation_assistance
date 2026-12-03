"use client";

import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { BedDouble, Search, SearchX, Users } from 'lucide-react';
import { getMarketplaceData } from '@/actions/marketplace.actions';
import { useServerData } from '@/hooks/useServerData';
import { PageHeader } from '@/components/layout/PageContainer';
import { EmptyState, Skeleton } from '@/components/common/EmptyState';
import { Button, ButtonLink } from '@/components/ui/Button';
import { inputClasses, selectClasses } from '@/components/ui/Input';
import { CITIES } from '@/lib/format';
import { ListingCard } from './ListingCard';
import { RoommateCard } from './RoommateCard';
import { GettingStarted } from './GettingStarted';
import { asCity, exampleArea } from '@/lib/cities';
import { knownArea } from '@/lib/geo';
import { AreaPicker, AreaSections } from './AreaPicker';

type Tab = 'rooms' | 'people';
const ROOM_TYPES = ['Private Room', 'Shared Room', 'Entire Flat'] as const;
const RENT_CAPS = [10000, 15000, 20000, 30000];


/**
 * Explore. `home` is the member's own city and neighbourhood (from their profile): the page opens on
 * that area, listing its rooms and people first, then the areas around it, then the rest of the city.
 */
export function MarketplaceView({ home }: { home: { city: string; area: string | null } }) {
  const params = useSearchParams();
  const mode = params.get('mode');

  const [city, setCity] = useState<string>(asCity(params.get('city') ?? home.city));
  // From the link if it names an area of this city, otherwise their own area when browsing their own city.
  const [area, setArea] = useState<string>(
    knownArea(city, params.get('area')) ?? (city === home.city ? knownArea(city, home.area) ?? '' : '')
  );
  const [tab, setTab] = useState<Tab>(params.get('tab') === 'people' ? 'people' : 'rooms');
  const [query, setQuery] = useState('');
  const [roomType, setRoomType] = useState<string>(
    mode === 'private' ? 'Private Room' : mode === 'shared' ? 'Shared Room' : ''
  );
  const [maxRent, setMaxRent] = useState<number | null>(null);

  // One server action returns rooms and people for the city.
  const { data, error, isLoading, reload } = useServerData(() => getMarketplaceData({ city, area: area || undefined }), [city, area]);

  const changeCity = (next: string) => {
    setCity(next);
    setArea(next === home.city ? knownArea(next, home.area) ?? '' : '');
  };

  const q = query.trim().toLowerCase();
  const rooms = useMemo(
    () =>
      (data?.rooms ?? []).filter(
        (r) =>
          (!q || `${r.title} ${r.location} ${r.description}`.toLowerCase().includes(q)) &&
          (!roomType || r.sharingType === roomType) &&
          (maxRent == null || r.rent <= maxRent)
      ),
    [data, q, roomType, maxRent]
  );
  const people = useMemo(
    () =>
      (data?.roommates ?? []).filter(
        (p) => !q || `${p.name} ${p.occupation} ${p.bio} ${p.locality ?? ''}`.toLowerCase().includes(q)
      ),
    [data, q]
  );

  const filtersActive = !!(q || roomType || maxRent);
  const clearFilters = () => {
    setQuery('');
    setRoomType('');
    setMaxRent(null);
  };

  return (
    <>
      <PageHeader
        title={area ? `Explore ${area}, ${city}` : `Explore ${city}`}
        description="Rooms for rent and people looking for a roommate. Open any card to see full details, message, or save it."
        action={
          <ButtonLink href="/post" variant="secondary" size="md">
            Post a room
          </ButtonLink>
        }
      />

      <GettingStarted />

      {/* Search and filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-line bg-white p-3 lg:flex-row lg:items-center">
        <label className="relative flex-1">
          <span className="sr-only">Search</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tab === 'rooms' ? `Search by area or title, e.g. ${exampleArea(city)}` : 'Search by name, job or area'}
            className={`${inputClasses} pl-9`}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <select aria-label="City" value={city} onChange={(e) => changeCity(e.target.value)} className={selectClasses}>
            {CITIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <AreaPicker city={city} value={area} onChange={setArea} />
          {tab === 'rooms' && (
            <>
              <select aria-label="Room type" value={roomType} onChange={(e) => setRoomType(e.target.value)} className={selectClasses}>
                <option value="">Any room type</option>
                {ROOM_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <select
                aria-label="Maximum rent"
                value={maxRent ?? ''}
                onChange={(e) => setMaxRent(e.target.value ? Number(e.target.value) : null)}
                className={selectClasses}
              >
                <option value="">Any rent</option>
                {RENT_CAPS.map((r) => (
                  <option key={r} value={r}>
                    Up to ₹{r.toLocaleString('en-IN')}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
      </div>

      {/* Rooms / People switch */}
      <div id="results" className="flex items-center justify-between gap-3">
        <div role="tablist" aria-label="What to show" className="inline-flex rounded-lg border border-line bg-white p-1">
          {(
            [
              { id: 'rooms', label: 'Rooms', icon: BedDouble, count: rooms.length },
              { id: 'people', label: 'Roommates', icon: Users, count: people.length },
            ] as const
          ).map(({ id, label, icon: Icon, count }) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium cursor-pointer ${
                tab === id ? 'bg-ink text-white' : 'text-body hover:bg-canvas'
              }`}
            >
              <Icon className="size-4" aria-hidden />
              {label}
              {!isLoading && <span className={tab === id ? 'text-white/70' : 'text-faint'}>{count}</span>}
            </button>
          ))}
        </div>
        {filtersActive && (
          <Button variant="ghost" size="sm" fullWidth={false} onClick={clearFilters}>
            Clear filters
          </Button>
        )}
      </div>

      {error && !isLoading && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-warn-soft px-4 py-3 text-sm text-warn">
          {error}
          <Button variant="secondary" size="sm" fullWidth={false} onClick={reload}>
            Try again
          </Button>
        </div>
      )}

      {isLoading && !data ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-72" />
          ))}
        </div>
      ) : tab === 'rooms' ? (
        rooms.length > 0 ? (
          <AreaSections items={rooms} area={area} city={city} noun="rooms" render={(room) => <ListingCard key={room.id} room={room} />} />
        ) : (
          <EmptyState
            icon={filtersActive ? SearchX : BedDouble}
            title={filtersActive ? 'No rooms match these filters' : `No rooms listed in ${city} yet`}
            description={
              filtersActive
                ? 'Try a different area, room type or rent limit.'
                : 'Check another city, or be the first to list a room here.'
            }
            action={
              filtersActive ? (
                <Button variant="secondary" fullWidth={false} onClick={clearFilters}>
                  Clear filters
                </Button>
              ) : (
                <ButtonLink href="/post">Post a room</ButtonLink>
              )
            }
          />
        )
      ) : people.length > 0 ? (
        <AreaSections items={people} area={area} city={city} noun="people" render={(p) => <RoommateCard key={p.id} roommate={p} />} />
      ) : (
        <EmptyState
          icon={Users}
          title={q ? 'Nobody matches that search' : `No one is looking in ${city} yet`}
          description={q ? 'Try a different name, job or area.' : 'Check another city. New people join every day.'}
        />
      )}
    </>
  );
}
