'use server'

import { defineAction } from '@/lib/server/action'
import { findListingCards, findRoommateCards } from '@/lib/services/marketplace'
import { z } from 'zod'
import { City } from '@/lib/validators/common'
import type { Database } from '@/lib/types/database'
import { EXPLORE_MAX, EXPLORE_PAGE } from '@/lib/explore'

type PropertyType = Database['public']['Enums']['property_type']

/** The three kinds people choose between, and the listing kinds each one covers. */
const ROOM_KINDS: Record<'Private Room' | 'Shared Room' | 'Entire Flat', PropertyType[]> = {
  'Private Room': ['Independent Room'],
  'Shared Room': ['PG', 'Hostel', 'Co-Living'],
  'Entire Flat': ['Apartment'],
}

/**
 * Everything the marketplace page needs, in one server action.
 * 3 queries in parallel (listings with photos/amenities/owner embedded,
 * saved ids, roommates): one round trip of database latency.
 *
 * Search words, room type and rent limit are applied in the database, so they cover every listing in the
 * city and not only the ones already on screen; `hasMore*` tells the page when "Show more" has something to add.
 *
 * History: this was 22 HTTP requests for 20 listings (two search actions plus
 * one "is saved?" per card), then 2 sequential DB rounds (listers looked up
 * after listings); the owner is now embedded through the
 * properties_owner_profile_fkey foreign key (migration 013).
 */
export const getMarketplaceData = defineAction(
  {
    name: 'getMarketplaceData',
    input: z.object({
      city: City,
      area: z.string().trim().max(60).optional(),
      q: z.string().trim().max(60).optional(),
      roomType: z.enum(['Private Room', 'Shared Room', 'Entire Flat']).optional(),
      maxRent: z.number().int().min(1).max(10_000_000).optional(),
      /** Only furnished monthly stays (migration 036). */
      stays: z.boolean().optional(),
      /** "Near my workplace": a key from lib/commute.ts and a time limit in minutes. */
      workplace: z.string().max(30).optional(),
      within: z.number().int().min(5).max(120).optional(),
      limit: z.number().int().min(EXPLORE_PAGE).max(EXPLORE_MAX).default(EXPLORE_PAGE),
    }),
    // Scraping guard that adds no latency: counted in parallel with the queries.
    rateLimit: (_i, { user }) => [{ key: `read:explore:${user!.id}`, max: 60, windowSeconds: 60 }],
    rateLimitMode: 'alongside',
  },
  async ({ city, area, q, roomType, maxRent, stays, workplace, within, limit }, { db, user }) => {
    // With an area chosen: that area first, then nearby areas, then the rest of the city (lib/geo.ts).
    const [rooms, roommates] = await Promise.all([
      findListingCards(
        db,
        user.id,
        { city, area, search: q, maxRent, stays, workplace, within, propertyTypes: roomType ? ROOM_KINDS[roomType] : undefined },
        limit
      ),
      findRoommateCards(db, user.id, { city, area, search: q }, limit),
    ])
    return { rooms: rooms.items, roommates: roommates.items, hasMoreRooms: rooms.hasMore, hasMorePeople: roommates.hasMore }
  }
)
