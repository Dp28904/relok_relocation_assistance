// lib/repositories/properties.repository.ts
import type { Database, Json } from '@/lib/types/database'
import type { ListingCardRow, ListingDetailRow } from '@/lib/types/rows'
import { BaseRepository, unwrap, unwrapOne } from './base'
import { searchTerm } from '@/lib/search'

type Tables = Database['public']['Tables']

/** Columns a listing card needs, with photos, amenities and owner in the same query. */
export const CARD_SELECT = `
  id, owner_id, title, description, monthly_rent, property_type, locality, city, created_at,
  gender_preference, details, featured_until,
  stay_terms(monthly_price, min_months, max_months, housekeeping, includes, furnished_level),
  property_images(url, display_order),
  property_amenities(amenities(name)),
  owner:profiles!properties_owner_profile_fkey(full_name, avatar_url, created_at)
`

/**
 * Every column a member may read (migration 029). The exact address, latitude and longitude are not
 * readable through the API: they come from listing_location(), which only answers the owner and staff.
 */
export const PROPERTY_COLUMNS = `
  id, owner_id, title, description, monthly_rent, security_deposit, maintenance_fee, property_type,
  locality, city, approx_lat, approx_lng, bedrooms, bathrooms, balcony, parking, furnished, size_sqft,
  available_from, gender_preference, smoking_allowed, pets_allowed, food_preference, status,
  created_at, updated_at, deleted_at, details, moderation_hidden, moderation_note,
  last_confirmed_at, renew_reminded_at, auto_paused_at, filled_at, posted_kind, needs_payment, featured_until`

/** Everything for a listing detail page, in one query. */
const DETAIL_SELECT = `
  ${PROPERTY_COLUMNS},
  stay_terms(furnished_level, monthly_price, includes, wifi_mbps, power_backup, housekeeping, kitchen, min_months, max_months, gst_invoice, foreign_guests_ok),
  property_images(id, url, display_order, is_primary, category),
  property_amenities(amenities(name)),
  owner:profiles!properties_owner_profile_fkey(full_name, avatar_url, created_at),
  favorites(id)
`

export interface ListingFilters {
  city?: string
  /** Part of the listing's area text, e.g. "Satellite" (wildcards in the value are taken literally). */
  locality?: string
  minRent?: number
  maxRent?: number
  propertyType?: Database['public']['Enums']['property_type']
  /** Any of these kinds (a "shared room" is PG, Hostel or Co-Living). */
  propertyTypes?: Database['public']['Enums']['property_type'][]
  /** Any of these areas (exact names), e.g. the areas within 20 minutes of a workplace. */
  localities?: string[]
  /** Only listings offered as a furnished monthly stay (migration 036). */
  stays?: boolean
  /** Words in the title, area or description (the exact address is private, so it is not searched). */
  search?: string
}

export type ListingStatus = 'active' | 'paused' | 'deleted'

export class PropertiesRepository extends BaseRepository {
  /** Active listings, newest first. Returns limit + 1 rows so callers can tell if there is a next page. */
  async findActive(filters: ListingFilters, limit: number, offset = 0): Promise<ListingCardRow[]> {
    let query = this.db
      .from('properties')
      // Furnished stays only: the stay terms become an inner join, so listings without them drop out in the database.
      .select(filters.stays ? CARD_SELECT.replace('stay_terms(', 'stay_terms!inner(') : CARD_SELECT)
      .eq('status', 'active')
      // Featured listings first (migration 035), then newest. A date that has just passed sorts high until
      // the daily job clears it; the app re-sorts on "currently featured", so it never shows a badge.
      .order('featured_until', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .order('id') // tie-break, so equal timestamps never repeat or skip a listing between pages
      .range(offset, offset + limit) // inclusive end → limit + 1 rows
      // Listings can have dozens of photos; a card only needs the cover.
      .order('display_order', { referencedTable: 'property_images', ascending: true })
      .limit(1, { referencedTable: 'property_images' })

    if (filters.city) query = query.eq('city', filters.city)
    if (filters.localities) query = query.in('locality', filters.localities.length ? filters.localities : ['-'])
    if (filters.locality) query = query.ilike('locality', `%${filters.locality.replace(/[\\%_]/g, '\\$&')}%`)
    if (filters.minRent != null) query = query.gte('monthly_rent', filters.minRent)
    if (filters.maxRent != null) query = query.lte('monthly_rent', filters.maxRent)
    if (filters.propertyType) query = query.eq('property_type', filters.propertyType)
    if (filters.propertyTypes?.length) query = query.in('property_type', filters.propertyTypes)
    const words = searchTerm(filters.search)
    if (words) query = query.or(['title', 'locality', 'description'].map((c) => `${c}.ilike.%${words}%`).join(','))

    return unwrap<ListingCardRow[] | null>(await query) ?? []
  }

  /** RLS returns active listings to everyone and paused/deleted ones only to the owner. */
  async findById(id: string) {
    return unwrapOne<ListingDetailRow>(
      await this.db.from('properties').select(DETAIL_SELECT).eq('id', id).maybeSingle(),
      'Listing not found.'
    )
  }

  async findByOwner(ownerId: string, status: ListingStatus | undefined, limit: number): Promise<ListingCardRow[]> {
    let query = this.db
      .from('properties')
      .select(`${CARD_SELECT}, status, filled_at, auto_paused_at, last_confirmed_at, renew_reminded_at, needs_payment`)
      .eq('owner_id', ownerId)
      .order('created_at', { ascending: false })
      .limit(limit)
      .order('display_order', { referencedTable: 'property_images', ascending: true })
      .limit(1, { referencedTable: 'property_images' })
    query = status ? query.eq('status', status) : query.neq('status', 'deleted')
    return unwrap<ListingCardRow[] | null>(await query) ?? []
  }

  /**
   * The exact address and position, or null when the viewer may not see them (migration 029:
   * the owner and staff only for now; a confirmed visit opens it in Phase 3).
   */
  async location(id: string): Promise<{ address: string; latitude: number | null; longitude: number | null } | null> {
    const { data, error } = await this.db.rpc('listing_location', { p_property_id: id })
    if (error) throw error
    return data?.[0] ?? null
  }

  /** Listing + amenities in one transaction (SQL function create_property). */
  async create(listing: Json, amenities: string[]): Promise<string> {
    return unwrap(
      await this.db.rpc('create_property', { listing, amenity_names: amenities })
    ) as string
  }

  /** Single UPDATE scoped to the owner; deleted listings can't be edited. */
  async update(id: string, ownerId: string, patch: Tables['properties']['Update']) {
    return unwrapOne(
      await this.db
        .from('properties')
        .update(patch)
        .eq('id', id)
        .eq('owner_id', ownerId)
        .neq('status', 'deleted')
        .select('id, status')
        .maybeSingle(),
      'Listing not found.'
    )
  }

  async softDelete(id: string, ownerId: string) {
    return this.update(id, ownerId, { status: 'deleted', deleted_at: new Date().toISOString() })
  }

  async addImages(propertyId: string, photos: { url: string; category?: string }[]) {
    unwrap(await this.db.rpc('add_property_images', { prop_id: propertyId, items: photos }))
  }

  async reorderImages(propertyId: string, imageIds: string[]) {
    unwrap(await this.db.rpc('reorder_property_images', { prop_id: propertyId, image_ids: imageIds }))
  }

  /** RLS only lets the listing owner delete; returns the deleted row's url. */
  async deleteImage(imageId: string): Promise<{ url: string; property_id: string }> {
    return unwrapOne(
      await this.db
        .from('property_images')
        .delete()
        .eq('id', imageId)
        .select('url, property_id')
        .maybeSingle(),
      'Photo not found.'
    )
  }
}
