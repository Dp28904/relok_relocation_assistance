"use client";

import React, { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowRight, BedDouble, Briefcase, MapPinPlus, Search, SearchX, Sofa, Users } from 'lucide-react';
import Link from 'next/link';
import { getMarketplaceData } from '@/actions/marketplace.actions';
import { useServerData } from '@/hooks/useServerData';
import { PageHeader } from '@/components/layout/PageContainer';
import { EmptyState, Skeleton } from '@/components/common/EmptyState';
import { Button, ButtonLink } from '@/components/ui/Button';
import { inputClasses, selectClasses } from '@/components/ui/Input';
import { CitySelect } from '@/components/common/CitySelect';
import { ListingCard } from './ListingCard';
import { RoommateCard } from './RoommateCard';
import { GettingStarted } from './GettingStarted';
import { exampleArea } from '@/lib/cities';
import { COMMUTE_LIMITS, WORKPLACES, workplaceByKey } from '@/lib/commute';
import { knownArea } from '@/lib/geo';
import { exploreStart } from '../lib/query';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { EXPLORE_MAX, EXPLORE_PAGE } from '@/lib/explore';
import { AreaPicker, AreaSections } from './AreaPicker';

type Tab = 'rooms' | 'people';
const ROOM_TYPES = ['Private Room', 'Shared Room', 'Entire Flat'] as const;
const RENT_CAPS = [10000, 15000, 20000, 30000];


/**
 * Explore. `home` is the member's own city and neighbourhood (from their profile): the page opens on
 * that area, listing its rooms and people first, then the areas around it, then the rest of the city.
 */
export function MarketplaceView({
  home,
  initial,
  requestOpen = false,
}: {
  home: { city: string; area: string | null };
  /** "Request a place" is on (the 'relocate' switch): offer it next to the results. */
  requestOpen?: boolean;
  /** The first results, fetched by the page on the server for this city and area. */
  initial?: { city: string; area: string; roomType: string; result: Awaited<ReturnType<typeof getMarketplaceData>> };
}) {
  const params = useSearchParams();

  const start = exploreStart((k) => params.get(k), home);
  const [city, setCity] = useState<string>(start.city);
  const [area, setArea] = useState<string>(start.area);
  const [tab, setTab] = useState<Tab>(params.get('tab') === 'people' ? 'people' : 'rooms');
  const [query, setQuery] = useState('');
  const [roomType, setRoomType] = useState<string>(start.roomType);
  const [maxRent, setMaxRent] = useState<number | null>(null);
  /** Furnished monthly stays only (migration 036), and "near my workplace" (lib/commute.ts). */
  const [stays, setStays] = useState<boolean>(start.stays);
  const [workplace, setWorkplace] = useState<string>(start.workplace);
  const [within, setWithin] = useState<number>(start.within);
  /** How many rows to ask for: one page to begin with, "Show more" adds a page. */
  const [limit, setLimit] = useState<number>(EXPLORE_PAGE);

  // Search words, room type and rent limit are applied by the database, so they cover the whole city and not
  // only the first page. The search box waits for a pause in typing before it asks.
  const q = useDebouncedValue(query.trim(), 300);
  const wanted = { city, area: area || undefined, q: q || undefined, roomType: (roomType || undefined) as 'Private Room' | 'Shared Room' | 'Entire Flat' | undefined, maxRent: maxRent ?? undefined, stays: stays || undefined, workplace: workplace || undefined, within: workplace ? within : undefined, limit };

  // One server action returns rooms and people for the city. The page already fetched the first page on the
  // server (for the city, area and room type in the link), so opening Explore costs no second request.
  const seed =
    initial && !q && !maxRent && !stays && !workplace && limit === EXPLORE_PAGE && initial.city === start.city && initial.area === start.area && initial.roomType === start.roomType
      ? initial.result
      : null;
  const { data, error, isLoading, reload } = useServerData(() => getMarketplaceData(wanted), [city, area, q, roomType, maxRent, stays, workplace, within, limit], seed);

  // Any change of what is asked for starts again from the first page.
  const fresh = (change: () => void) => {
    setLimit(EXPLORE_PAGE);
    change();
  };
  const changeCity = (next: string) =>
    fresh(() => {
      setCity(next);
      setArea(next === home.city ? knownArea(next, home.area) ?? '' : '');
    });

  const rooms = data?.rooms ?? [];
  const people = data?.roommates ?? [];

  const filtersActive = !!(query.trim() || roomType || maxRent || stays || workplace);
  const clearFilters = () =>
    fresh(() => {
      setQuery('');
      setRoomType('');
      setMaxRent(null);
      setStays(false);
      setWorkplace('');
    });
  const more = tab === 'rooms' ? data?.hasMoreRooms : data?.hasMorePeople;
  // "Request a place", carrying what they were looking for so the form starts filled in.
  const requestHref = (src: string) => {
    const p = new URLSearchParams({ src, city });
    if (area) p.set('area', area);
    if (roomType) p.set('type', roomType);
    if (maxRent) p.set('budget', String(maxRent));
    return `/relocate?${p}`;
  };
  const where = workplace ? `near ${workplaceByKey(workplace)?.name ?? 'your workplace'}` : area || city;

  // Counts say "30+" while there is more to show.
  const countLabel = (n: number, hasMore?: boolean) => (hasMore ? `${n}+` : `${n}`);

  return (
    <>
      <PageHeader
        title={workplace ? `Near ${workplaceByKey(workplace)?.name ?? 'your workplace'}` : area ? `Explore ${area}, ${city}` : `Explore ${city}`}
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
            onChange={(e) => fresh(() => setQuery(e.target.value))}
            placeholder={tab === 'rooms' ? `Search by area or title, e.g. ${exampleArea(city)}` : 'Search by name, job or area'}
            className={`${inputClasses} pl-9`}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <CitySelect aria-label="City" value={city} onChange={changeCity} className={selectClasses} />
          <AreaPicker city={city} value={area} onChange={(a) => fresh(() => { setArea(a); if (a) setWorkplace(''); })} />
          {tab === 'rooms' && (
            <>
              <select aria-label="Room type" value={roomType} onChange={(e) => fresh(() => setRoomType(e.target.value))} className={selectClasses}>
                <option value="">Any room type</option>
                {ROOM_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <select
                aria-label="Maximum rent"
                value={maxRent ?? ''}
                onChange={(e) => fresh(() => setMaxRent(e.target.value ? Number(e.target.value) : null))}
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

      {/* Moving for work: furnished monthly stays and "near my workplace" (rooms only) */}
      {tab === 'rooms' && (
        <div className="-mt-1 flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={stays}
            onClick={() => fresh(() => setStays((v) => !v))}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors cursor-pointer ${stays ? 'border-brand bg-brand-soft text-ink' : 'border-line bg-white text-body hover:bg-canvas'}`}
          >
            <Sofa className="size-4" aria-hidden /> Furnished monthly stays
          </button>
          <label className="inline-flex items-center gap-1.5 text-sm text-body">
            <Briefcase className="size-4 text-muted" aria-hidden />
            <span className="sr-only">Near my workplace</span>
            <select aria-label="Near my workplace" value={workplace} onChange={(e) => fresh(() => { setWorkplace(e.target.value); if (e.target.value) setArea(''); })} className={selectClasses}>
              <option value="">Near my workplace…</option>
              {WORKPLACES.map((w) => <option key={w.key} value={w.key}>{w.name}</option>)}
            </select>
          </label>
          {workplace && (
            <select aria-label="Travel time" value={within} onChange={(e) => fresh(() => setWithin(Number(e.target.value)))} className={selectClasses}>
              {COMMUTE_LIMITS.map((m) => <option key={m} value={m}>within about {m} min</option>)}
            </select>
          )}
        </div>
      )}

      {requestOpen && tab === 'rooms' && (
        <Link
          href={requestHref('explore-banner')}
          className="group flex items-center gap-3 rounded-xl border border-brand/20 bg-brand-soft px-4 py-3 text-sm transition-colors hover:border-brand/40"
        >
          <MapPinPlus className="size-5 shrink-0 text-brand" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-ink">Can&apos;t find the right place {workplace ? where : `in ${where}`}?</span>
            <span className="block text-muted">Tell us the area, budget and dates. Our team finds it for you, including places not listed yet.</span>
          </span>
          <span className="hidden shrink-0 items-center gap-1 font-medium text-brand sm:inline-flex">
            Request a place <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </span>
        </Link>
      )}

      {/* Rooms / People switch */}
      <div id="results" className="flex items-center justify-between gap-3">
        <div role="tablist" aria-label="What to show" className="inline-flex rounded-lg border border-line bg-white p-1">
          {(
            [
              { id: 'rooms', label: 'Rooms', icon: BedDouble, count: countLabel(rooms.length, data?.hasMoreRooms) },
              { id: 'people', label: 'Roommates', icon: Users, count: countLabel(people.length, data?.hasMorePeople) },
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
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-72" />
          ))}
        </div>
      ) : tab === 'rooms' ? (
        rooms.length > 0 ? (
          <AreaSections items={rooms} area={workplace ? '' : area} city={city} noun="rooms" render={(room) => <ListingCard key={room.id} room={room} />} />
        ) : (
          <EmptyState
            icon={filtersActive ? SearchX : BedDouble}
            title={filtersActive ? 'No rooms match these filters' : `No rooms listed in ${city} yet`}
            description={
              requestOpen
                ? `Tell us what you need ${workplace ? where : `in ${where}`} and our team will find it for you.`
                : filtersActive
                  ? 'Try a different area, room type or rent limit.'
                  : 'Check another city, or be the first to list a room here.'
            }
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {requestOpen && <ButtonLink href={requestHref('explore-empty')} fullWidth={false}>Request a place {workplace ? where : `in ${where}`}</ButtonLink>}
                {filtersActive ? (
                  <Button variant="secondary" fullWidth={false} onClick={clearFilters}>
                    Clear filters
                  </Button>
                ) : (
                  <ButtonLink href="/post" variant={requestOpen ? 'secondary' : 'primary'} fullWidth={false}>Post a room</ButtonLink>
                )}
              </div>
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

      {more && limit < EXPLORE_MAX && (
        <div className="flex justify-center pt-2">
          <Button variant="secondary" fullWidth={false} isLoading={isLoading} onClick={() => setLimit((n) => Math.min(EXPLORE_MAX, n + EXPLORE_PAGE))}>
            Show more {tab === 'rooms' ? 'rooms' : 'people'}
          </Button>
        </div>
      )}
      {more && limit >= EXPLORE_MAX && (
        <p role="status" className="pt-2 text-center text-sm text-muted">
          Showing the first {limit}. Narrow it down with a search, an area or a rent limit to see the rest.
        </p>
      )}
    </>
  );
}
