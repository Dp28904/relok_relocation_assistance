// lib/services/marketplace.ts
// Reusable read paths shared by several actions (marketplace page, search,
// matches). Each function takes the request's db client from defineAction.

import type { Db } from '@/lib/server/action'
import { PropertiesRepository, type ListingFilters } from '@/lib/repositories/properties.repository'
import { ProfilesRepository } from '@/lib/repositories/profiles.repository'
import { FavoritesRepository } from '@/lib/repositories/favorites.repository'
import { toPage } from '@/lib/repositories/base'
import { toRoomListing, toRoommateCard } from '@/lib/mappers'
import type { Page, RoomListing, RoommateCard } from '@/types'

/**
 * Listing cards with photos, amenities, owner and the viewer's saved state.
 * Two queries run in parallel: one round trip of latency.
 */
export async function findListingCards(
  db: Db,
  viewerId: string,
  filters: ListingFilters,
  limit: number,
  offset = 0
): Promise<Page<RoomListing>> {
  const [rows, savedIds] = await Promise.all([
    new PropertiesRepository(db).findActive(filters, limit, offset),
    new FavoritesRepository(db).listPropertyIds(viewerId),
  ])
  const saved = new Set(savedIds)
  const { items, hasMore } = toPage(rows, limit)
  return {
    items: items.map((row) => ({ ...toRoomListing(row), isSaved: saved.has(row.id) })),
    hasMore,
  }
}

/** Roommate cards for onboarded users, excluding the viewer, scored against the viewer's preferences. 2 parallel queries. */
export async function findRoommateCards(
  db: Db,
  viewerId: string,
  filters: { city?: string; gender?: string },
  limit: number,
  offset = 0
): Promise<Page<RoommateCard>> {
  const repo = new ProfilesRepository(db)
  const [rows, viewerPrefs] = await Promise.all([
    repo.searchRoommates({ ...filters, excludeUserId: viewerId }, limit, offset),
    repo.findMatchPrefs(viewerId),
  ])
  const { items, hasMore } = toPage(rows, limit)
  const cards = items.map((row) => toRoommateCard(row, viewerPrefs))
  // Best matches first; profiles without a score keep their newest-first order.
  cards.sort((a, b) => (b.match?.score ?? -1) - (a.match?.score ?? -1))
  return { items: cards, hasMore }
}
