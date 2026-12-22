// lib/mappers/index.ts
// Converts database rows into the UI shapes in types/index.ts.
// These run on the server inside actions, so the browser receives only the
// fields it renders instead of full rows.

import type { RoommateCard, RoomListing } from '@/types'
import type { ListingCardRow, ListingDetailRow, PreferenceSummary, RoommateRow } from '@/lib/types/rows'
import { computeMatch, type MatchPrefs } from '@/lib/matching/score'
import { cardTags, kindName } from '@/lib/listing-options'

const DEFAULT_ROOM_IMAGE =
  'https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?auto=format&fit=crop&q=80&w=600&h=400'

/**
 * PostgREST returns a one-to-one embed (e.g. profiles → user_preferences, whose
 * profile_id is UNIQUE) as an object, and a one-to-many embed as an array.
 * This accepts either.
 */
export function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

function ageFrom(dateOfBirth?: string | null): number {
  if (!dateOfBirth) return 0
  const dob = new Date(dateOfBirth)
  const now = new Date()
  let age = now.getFullYear() - dob.getFullYear()
  const hadBirthday =
    now.getMonth() > dob.getMonth() ||
    (now.getMonth() === dob.getMonth() && now.getDate() >= dob.getDate())
  if (!hadBirthday) age -= 1
  return age
}

function monthYear(iso?: string | null): string {
  return iso
    ? new Date(iso).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
    : 'Recently'
}

const NO_PREFERENCES: PreferenceSummary = {
  budget_min: null,
  budget_max: null,
  food_preference: null,
  smoking_preference: null,
  cleanliness_level: null,
}

export function toRoommateCard(profile: RoommateRow, viewer?: MatchPrefs | null): RoommateCard {
  const pref = one(profile.user_preferences) ?? NO_PREFERENCES
  const match = computeMatch(viewer, { ...pref, city: profile.city })

  return {
    id: profile.id,
    userId: profile.user_id,
    name: profile.full_name,
    age: ageFrom(profile.date_of_birth),
    gender: profile.gender === 'Male' || profile.gender === 'Female' ? profile.gender : 'Other',
    occupation: profile.occupation || '', // unknown stays empty: never an invented job
    bio: profile.bio || '',
    match: { score: match.score, reasons: match.reasons },
    budgetMin: pref.budget_min ?? null,
    budgetMax: pref.budget_max ?? null,
    locality: profile.locality ?? null,
    photoUrl: profile.avatar_url || '', // empty → initials, never a stock photo of a stranger
    city: profile.city,
    budget:
      pref.budget_min != null && pref.budget_max != null
        ? `₹${Number(pref.budget_min).toLocaleString('en-IN')}–₹${Number(pref.budget_max).toLocaleString('en-IN')}`
        : 'Not shared',
    // Only what the person actually answered; null means "not shared" and is never shown as a habit.
    food: pref.food_preference ?? null,
    smoking: pref.smoking_preference ?? null,
    tidiness: pref.cleanliness_level ?? null,
    routine: pref.daily_routine ?? null,
    workplace: pref.workplace ?? null,
    moveIn: pref.move_in_date ?? null,
    memberSince: monthYear(profile.created_at),
  }
}

type Lister = { full_name?: string | null; avatar_url?: string | null; created_at?: string | null }

/** `property.owner` is the embedded owner profile (see properties.repository.ts). */
export function toRoomListing(
  property: ListingCardRow | ListingDetailRow,
  lister: Lister | null = one(property.owner)
): RoomListing {
  const images = [...(property.property_images ?? [])]
    .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0))
    .map((img) => img.url)

  return {
    id: property.id,
    title: property.title,
    rent: property.monthly_rent,
    location: property.locality || property.city,
    featured: !!property.featured_until && new Date(property.featured_until).getTime() > Date.now(),
    stay: (() => {
      const t = 'stay_terms' in property ? one((property as ListingCardRow).stay_terms) : null
      return t ? { monthlyPrice: t.monthly_price, minMonths: t.min_months, maxMonths: t.max_months, housekeeping: t.housekeeping, includes: t.includes } : undefined
    })(),
    city: property.city,
    sharingType:
      property.property_type === 'PG' || property.property_type === 'Hostel' || property.property_type === 'Co-Living'
        ? 'Shared Room'
        : property.property_type === 'Apartment'
          ? 'Entire Flat'
          : 'Private Room',
    images: images.length > 0 ? images : [DEFAULT_ROOM_IMAGE],
    amenities: (property.property_amenities ?? [])
      .map((pa) => one(pa.amenities)?.name)
      .filter((n): n is string => !!n),
    postedBy: {
      name: lister?.full_name || 'Lister',
      photoUrl: lister?.avatar_url || '',
    },
    description: property.description,
    kindName: kindName(property.details, property.gender_preference) || undefined,
    tags: cardTags(property.details),
    createdAt: property.created_at
      ? new Date(property.created_at).toLocaleDateString('en-IN', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          timeZone: 'Asia/Kolkata',
        })
      : 'Recently',
    memberSince: monthYear(lister?.created_at),
  }
}
