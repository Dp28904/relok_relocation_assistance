// lib/commute.ts
// Workplaces people relocate for, and a rough travel time from a listing's AREA (never its exact address) to each.
// Pure data and maths, safe in client and server code. Used by Explore's "Near my workplace" filter and the cards.
//
// The estimate is straight-line distance × 1.35 (roads are not straight) at about 30 km/h in town, plus 5 minutes,
// rounded up to 5 minutes. It is labelled "about" everywhere: good for comparing areas, not for timing a commute.
import { CITY_DATA, type CityName } from './cities'
import { haversineKm } from './geo'

export interface Workplace {
  key: string
  name: string
  lat: number
  lng: number
}

export const WORKPLACES: Workplace[] = [
  { key: 'gift-city', name: 'GIFT City', lat: 23.162, lng: 72.687 },
  { key: 'infocity', name: 'Infocity', lat: 23.1933, lng: 72.6349 },
  { key: 'sachivalaya', name: 'Sachivalaya (Sector 10)', lat: 23.2156, lng: 72.655 },
  { key: 'pdeu', name: 'PDEU, Raysan', lat: 23.157, lng: 72.665 },
  { key: 'sg-highway', name: 'SG Highway, Ahmedabad', lat: 23.04, lng: 72.511 },
  { key: 'sanand', name: 'Sanand GIDC', lat: 22.99, lng: 72.39 },
  { key: 'dholera', name: 'Dholera SIR', lat: 22.25, lng: 72.19 },
]

export const workplaceByKey = (key: string | null | undefined) => WORKPLACES.find((w) => w.key === key) ?? null

/** The time limits offered in Explore. */
export const COMMUTE_LIMITS = [15, 20, 30, 45, 60] as const

export function estimateMinutes(km: number): number {
  const minutes = (km * 1.35) / 30 * 60 + 5
  return Math.max(5, Math.ceil(minutes / 5) * 5)
}

/** About how many minutes from the centre of an area to a workplace, or null if the area is unknown. */
export function minutesFromArea(city: string, area: string | null | undefined, workplace: Workplace): number | null {
  const info = CITY_DATA[city as CityName]
  const loc = area ? info?.localities[area as keyof typeof info.localities] as { lat: number; lng: number } | undefined : undefined
  if (!loc) return null
  return estimateMinutes(haversineKm(loc, workplace))
}

/** The city's areas within `maxMinutes` of a workplace, nearest first (for the database filter). */
export function areasWithin(city: string, workplace: Workplace, maxMinutes: number): { area: string; minutes: number }[] {
  const info = CITY_DATA[city as CityName]
  if (!info) return []
  return Object.entries(info.localities as Record<string, { lat: number; lng: number }>)
    .map(([area, p]) => ({ area, minutes: estimateMinutes(haversineKm(p, workplace)) }))
    .filter((a) => a.minutes <= maxMinutes)
    .sort((a, b) => a.minutes - b.minutes)
}
