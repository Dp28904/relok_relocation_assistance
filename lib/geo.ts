// lib/geo.ts
// "Show my area first". Rooms and people are ranked by how close they are to the area the member
// chose: that area first, then the neighbourhoods around it (nearest first), then the rest of the city.
//
// There is no map service involved: each neighbourhood in lib/cities.ts has an approximate centre,
// and distance is the straight line between two centres. That is accurate enough to tell Bodakdev
// from Maninagar, and costs nothing to compute.

import { CITY_DATA, asCity, type CityName } from '@/lib/cities'

/** Neighbourhoods within this many km of the chosen area count as "nearby". */
export const NEAR_KM = 6

export type AreaTier = 'here' | 'near' | 'elsewhere'

export interface Point {
  lat: number
  lng: number
}

export function haversineKm(a: Point, b: Point): number {
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** The neighbourhoods Relok knows in a city, as typed in lib/cities.ts. */
const areasOf = (city: string) => Object.keys(CITY_DATA[asCity(city)].localities)

/** The area name exactly as listed in the city, or null if it is not one of them (any capitalisation). */
export function knownArea(city: string, area: string | null | undefined): string | null {
  if (!area) return null
  const wanted = norm(area)
  return areasOf(city).find((a) => norm(a) === wanted) ?? null
}

/**
 * Which known neighbourhood a piece of free text mentions, matching whole words only
 * ("Sector 21" is not "Sector 2"). When several match, the longest name wins.
 * Listings are free text ("Near Iscon, Satellite"), so this reads the words, not an exact value.
 */
export function areaMentioned(city: string, text: string | null | undefined): string | null {
  if (!text) return null
  const padded = ` ${norm(text)} `
  let best: string | null = null
  for (const name of areasOf(city)) {
    if (padded.includes(` ${norm(name)} `) && (!best || name.length > best.length)) best = name
  }
  return best
}

function centre(city: string, area: string): Point {
  return (CITY_DATA[asCity(city)].localities as Record<string, Point>)[area]
}

export interface Placed {
  tier: AreaTier
  /** Straight-line km from the chosen area's centre; Infinity when the place's area is unknown. */
  km: number
}

/** Where one place or person sits relative to the chosen area. */
export function placeRelativeTo(city: string, area: string, text: string | null | undefined): Placed {
  const where = areaMentioned(city, text)
  if (!where) return { tier: 'elsewhere', km: Infinity }
  if (where === area) return { tier: 'here', km: 0 }
  const km = haversineKm(centre(city, area), centre(city, where))
  return { tier: km <= NEAR_KM ? 'near' : 'elsewhere', km }
}

const TIER_ORDER: Record<AreaTier, number> = { here: 0, near: 1, elsewhere: 2 }

/**
 * Orders items: the chosen area first, then nearby areas nearest first, then everything else.
 * Inside a group, `within` decides (best match score for people); without it the incoming order
 * (newest first) is kept. With no area chosen the list is returned untouched.
 */
export function rankByArea<T>(
  items: T[],
  area: { city: string; name: string } | null,
  textOf: (item: T) => string | null | undefined,
  within?: (a: T, b: T) => number
): (T & { areaTier?: AreaTier; areaKm?: number })[] {
  if (!area) return items as (T & { areaTier?: AreaTier; areaKm?: number })[]
  const placed = items.map((item, index) => ({ item, index, ...placeRelativeTo(area.city, area.name, textOf(item)) }))
  placed.sort(
    (a, b) =>
      TIER_ORDER[a.tier] - TIER_ORDER[b.tier] ||
      (a.tier === 'near' ? a.km - b.km : 0) ||
      (within ? within(a.item, b.item) : 0) ||
      a.index - b.index
  )
  return placed.map((p) => ({ ...p.item, areaTier: p.tier, areaKm: Number.isFinite(p.km) ? Math.round(p.km * 10) / 10 : undefined }))
}

export type { CityName }
