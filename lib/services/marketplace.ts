// lib/services/marketplace.ts
// Reusable read paths shared by several actions (marketplace page, search,
// matches). Each function takes the request's db client from defineAction.

import type { Db } from '@/lib/server/action'
import { PropertiesRepository, type ListingFilters } from '@/lib/repositories/properties.repository'
import { ProfilesRepository } from '@/lib/repositories/profiles.repository'
import { FavoritesRepository } from '@/lib/repositories/favorites.repository'
import { toPage } from '@/lib/repositories/base'
import { toRoomListing, toRoommateCard } from '@/lib/mappers'
import { knownArea, rankByArea } from '@/lib/geo'
import { areasWithin, workplaceByKey } from '@/lib/commute'
import type { Page, RoomListing, RoommateCard } from '@/types'

/** How many recent city-wide rows are ranked when an area is chosen (the area's own rows are fetched separately). */
const CITY_POOL = 90
/** The pool grows with the page size, so "show more" still has ranked rows to show. */
const poolFor = (limit: number) => Math.max(CITY_POOL, limit * 3)

type Ranked = { areaTier?: 'here' | 'near' | 'elsewhere'; areaKm?: number }

/** Currently featured first, keeping the order otherwise (Array.prototype.sort is stable). */
const featuredFirst = <T extends { featured?: boolean }>(a: T, b: T) => Number(!!b.featured) - Number(!!a.featured)

/**
 * Listing cards with photos, amenities, owner and the viewer's saved state.
 *
 * With `area` (a neighbourhood of the city) the list is ordered that area first, then the
 * neighbourhoods around it nearest first, then the rest of the city. To make sure the chosen area's
 * own listings are never crowded out by newer ones elsewhere, they are fetched with their own query
 * next to the city-wide one; the queries run in parallel, so it is still one round trip of latency.
 */
export async function findListingCards(
  db: Db,
  viewerId: string,
  filters: ListingFilters & { area?: string | null; workplace?: string | null; within?: number | null },
  limit: number,
  offset = 0
): Promise<Page<RoomListing & Ranked>> {
  const { area: wanted, workplace: workplaceKey, within, ...listingFilters } = filters

  // "Near my workplace": only areas within the time limit (worked out from area centres, never addresses),
  // featured first, then nearest. Replaces the area ordering.
  const workplace = workplaceByKey(workplaceKey)
  if (workplace && listingFilters.city) {
    const near = areasWithin(listingFilters.city, workplace, within ?? 30)
    const minutes = new Map(near.map((a) => [a.area, a.minutes]))
    const repo = new PropertiesRepository(db)
    const [rows, savedIds] = await Promise.all([
      repo.findActive({ ...listingFilters, localities: near.map((a) => a.area) }, limit, offset),
      new FavoritesRepository(db).listPropertyIds(viewerId),
    ])
    const saved = new Set(savedIds)
    const { items, hasMore } = toPage(rows, limit)
    return {
      items: items
        .map((row) => ({
          ...toRoomListing(row),
          isSaved: saved.has(row.id),
          commute: row.locality && minutes.has(row.locality) ? { minutes: minutes.get(row.locality)!, to: workplace.name } : undefined,
        }))
        .sort((a, b) => featuredFirst(a, b) || (a.commute?.minutes ?? 999) - (b.commute?.minutes ?? 999)),
      hasMore,
    }
  }
  const area = listingFilters.city ? knownArea(listingFilters.city, wanted) : null
  const repo = new PropertiesRepository(db)

  if (!area || offset > 0) {
    const [rows, savedIds] = await Promise.all([repo.findActive(listingFilters, limit, offset), new FavoritesRepository(db).listPropertyIds(viewerId)])
    const saved = new Set(savedIds)
    const { items, hasMore } = toPage(rows, limit)
    return { items: items.map((row) => ({ ...toRoomListing(row), isSaved: saved.has(row.id) })).sort(featuredFirst), hasMore }
  }

  const [inArea, cityWide, savedIds] = await Promise.all([
    repo.findActive({ ...listingFilters, locality: area }, limit, 0),
    repo.findActive(listingFilters, poolFor(limit), 0),
    new FavoritesRepository(db).listPropertyIds(viewerId),
  ])
  const saved = new Set(savedIds)
  const seen = new Set<string>()
  const merged = [...inArea, ...cityWide].filter((row) => (seen.has(row.id) ? false : (seen.add(row.id), true)))

  const ranked = rankByArea(
    merged.map((row) => ({ row, card: { ...toRoomListing(row), isSaved: saved.has(row.id) } })),
    { city: listingFilters.city!, name: area },
    ({ row }) => row.locality ?? '',
    (a, b) => featuredFirst(a.card, b.card) // featured first inside each area group
  )
  return {
    items: ranked.slice(0, limit).map(({ card, areaTier, areaKm }) => ({ ...card, areaTier, areaKm })),
    hasMore: ranked.length > limit,
  }
}

/**
 * Roommate cards for onboarded users, excluding the viewer, scored against the viewer's preferences.
 * With `area`: that area's people first, then nearby areas, then the rest; best match first inside
 * each group. Without it, best match first across the whole city.
 */
export async function findRoommateCards(
  db: Db,
  viewerId: string,
  filters: { city?: string; gender?: string; area?: string | null; search?: string },
  limit: number,
  offset = 0
): Promise<Page<RoommateCard & Ranked>> {
  const repo = new ProfilesRepository(db)
  const { area: wanted, ...rest } = filters
  const area = rest.city ? knownArea(rest.city, wanted) : null
  const byScore = (a: RoommateCard, b: RoommateCard) => (b.match?.score ?? -1) - (a.match?.score ?? -1)

  if (!area || offset > 0) {
    const [rows, viewerPrefs] = await Promise.all([repo.searchRoommates({ ...rest, excludeUserId: viewerId }, limit, offset), repo.findMatchPrefs(viewerId)])
    const { items, hasMore } = toPage(rows, limit)
    const cards = items.map((row) => toRoommateCard(row, viewerPrefs))
    // Best matches first; profiles without a score keep their newest-first order.
    cards.sort(byScore)
    return { items: cards, hasMore }
  }

  const [inArea, cityWide, viewerPrefs] = await Promise.all([
    repo.searchRoommates({ ...rest, locality: area, excludeUserId: viewerId }, limit, 0),
    repo.searchRoommates({ ...rest, excludeUserId: viewerId }, poolFor(limit), 0),
    repo.findMatchPrefs(viewerId),
  ])
  const seen = new Set<string>()
  const merged = [...inArea, ...cityWide].filter((row) => (seen.has(row.id) ? false : (seen.add(row.id), true)))
  const ranked = rankByArea(
    merged.map((row) => ({ row, card: toRoommateCard(row, viewerPrefs) })),
    { city: rest.city!, name: area },
    ({ row }) => row.locality,
    (a, b) => byScore(a.card, b.card)
  )
  return {
    items: ranked.slice(0, limit).map(({ card, areaTier, areaKm }) => ({ ...card, areaTier, areaKm })),
    hasMore: ranked.length > limit,
  }
}
