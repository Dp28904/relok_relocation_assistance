// lib/types/rows.ts
// Shapes returned by the app's joined queries. supabase-js cannot infer these
// from select strings that are shared constants, so they are written out once
// here and used by the repositories, mappers and pages.
import type { Database } from '@/lib/types/database'
import type { ListingDetails } from '@/lib/listing-options'

type Tables = Database['public']['Tables']
type Property = Tables['properties']['Row']
type Profile = Tables['profiles']['Row']

/** PostgREST returns a to-one embed as an object, and some versions as a one-element array. */
export type Embedded<T> = T | T[] | null

export interface OwnerSummary {
  full_name: string | null
  avatar_url: string | null
  created_at: string | null
}

/** The stay terms a card shows (migration 036). */
export interface StayCardTerms {
  monthly_price: number
  min_months: number
  max_months: number | null
  housekeeping: string
  includes: string[]
  furnished_level: string
}

/** One listing as shown on a card (see CARD_SELECT). Only the cover photo is fetched. */
export type ListingCardRow = Pick<
  Property,
  | 'id' | 'owner_id' | 'title' | 'description' | 'monthly_rent' | 'property_type'
  | 'locality' | 'city' | 'created_at' | 'gender_preference'
> & {
  /** End of the featured period (migration 035), or null. */
  featured_until?: string | null
  /** Set when the listing is offered as a furnished monthly stay (migration 036). */
  stay_terms?: Embedded<StayCardTerms>
} & {
  details: ListingDetails | null
  status?: Property['status']
  /** Owner views only (findByOwner): where the listing is in its 30-day freshness cycle. */
  filled_at?: string | null
  auto_paused_at?: string | null
  last_confirmed_at?: string | null
  renew_reminded_at?: string | null
  needs_payment?: boolean
  property_images: { url: string; display_order: number }[] | null
  property_amenities: { amenities: Embedded<{ name: string }> }[] | null
  owner: Embedded<OwnerSummary>
}

/** One listing with everything for its own page (see DETAIL_SELECT). */
/** The exact location columns are private (migration 029), so they are never part of a listing row. */
export type ListingDetailRow = Omit<Property, 'details' | 'address' | 'latitude' | 'longitude'> & {
  details: ListingDetails | null
  property_images: { id: string; url: string; display_order: number; is_primary: boolean; category: string | null }[] | null
  property_amenities: { amenities: Embedded<{ name: string }> }[] | null
  owner: Embedded<OwnerSummary>
  /** Only the viewer's own save, if any: Row Level Security hides everyone else's. */
  favorites: { id: string }[] | null
  /** Set when the listing is offered as a furnished monthly stay (migration 036). */
  stay_terms?: Embedded<import('@/lib/stays').StayTerms>
}

export interface PreferenceSummary {
  budget_min: number | null
  budget_max: number | null
  food_preference: Database['public']['Enums']['food_preference'] | null
  smoking_preference: Database['public']['Enums']['smoking_preference'] | null
  cleanliness_level: number | null
  move_in_date?: string | null
  daily_routine?: string | null
  noise_tolerance?: number | null
  guest_policy?: string | null
  pets_allowed?: boolean | null
  workplace?: string | null
}

/** A person as shown on a roommate card or profile page (see ROOMMATE_SELECT). */
export type RoommateRow = Pick<
  Profile,
  'id' | 'user_id' | 'full_name' | 'bio' | 'avatar_url' | 'date_of_birth' | 'gender' | 'occupation' | 'city' | 'locality' | 'created_at'
> & {
  user_preferences: Embedded<PreferenceSummary>
}

/** The signed-in user's own profile with preferences and house rules (see OWN_PROFILE_COLUMNS). */
export type OwnProfileRow = Omit<Profile, 'phone'> & {
  user_preferences: Embedded<Tables['user_preferences']['Row']>
  house_rules: Embedded<Tables['house_rules']['Row']>
}
