'use server'

import { defineAction } from '@/lib/server/action'
import { findListingCards, findRoommateCards } from '@/lib/services/marketplace'
import { z } from 'zod'
import { City } from '@/lib/validators/common'

/**
 * Everything the marketplace page needs, in one server action.
 * 3 queries in parallel (listings with photos/amenities/owner embedded,
 * saved ids, roommates): one round trip of database latency.
 *
 * History: this was 22 HTTP requests for 20 listings (two search actions plus
 * one "is saved?" per card), then 2 sequential DB rounds (listers looked up
 * after listings); the owner is now embedded through the
 * properties_owner_profile_fkey foreign key (migration 013).
 */
export const getMarketplaceData = defineAction(
  {
    name: 'getMarketplaceData',
    input: z.object({ city: City, area: z.string().trim().max(60).optional() }),
    // Scraping guard that adds no latency: counted in parallel with the queries.
    rateLimit: (_i, { user }) => [{ key: `read:explore:${user!.id}`, max: 60, windowSeconds: 60 }],
    rateLimitMode: 'alongside',
  },
  async ({ city, area }, { db, user }) => {
    // With an area chosen: that area first, then nearby areas, then the rest of the city (lib/geo.ts).
    const [rooms, roommates] = await Promise.all([
      findListingCards(db, user.id, { city, area }, 30),
      findRoommateCards(db, user.id, { city, area }, 30),
    ])
    return { rooms: rooms.items, roommates: roommates.items, hasMoreRooms: rooms.hasMore }
  }
)
