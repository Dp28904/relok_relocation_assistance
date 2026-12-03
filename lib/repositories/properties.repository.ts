// lib/repositories/properties.repository.ts
import type { Database, Json } from '@/lib/types/database'
import type { ListingCardRow, ListingDetailRow } from '@/lib/types/rows'
import { BaseRepository, unwrap, unwrapOne } from './base'
import { searchTerm } from '@/lib/search'

type Tables = Database['public']['Tables']

/** Columns a listing card needs, with photos, amenities and owner in the same query. */
export const CARD_SELECT = `
  id, owner_id, title, description, monthly_rent, property_type, address, locality, city, created_at,
  gender_preference, details,
  property_images(url, display_order),
  property_amenities(amenities(name)),
  owner:profiles!properties_owner_profile_fkey(full_name, avatar_url, created_at)
`

/** Everything for a listing detail page, in one query. */
const DETAIL_SELECT = `
  *,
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
  /** Words in the title, area, address or description. */
  search?: string
}

export type ListingStatus = 'active' | 'paused' | 'deleted'

export class PropertiesRepository extends BaseRepository {
  /** Active listings, newest first. Returns limit + 1 rows so callers can tell if there is a next page. */
  async findActive(filters: ListingFilters, limit: number, offset = 0): Promise<ListingCardRow[]> {
    let query = this.db
      .from('properties')
      .select(CARD_SELECT)
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .range(offset, offset + limit) // inclusive end → limit + 1 rows
      // Listings can have dozens of photos; a card only needs the cover.
      .order('display_order', { referencedTable: 'property_images', ascending: true })
      .limit(1, { referencedTable: 'property_images' })

    if (filters.city) query = query.eq('city', filters.city)
    if (filters.locality) query = query.ilike('locality', `%${filters.locality.replace(/[\\%_]/g, '\\$&')}%`)
    if (filters.minRent != null) query = query.gte('monthly_rent', filters.minRent)
    if (filters.maxRent != null) query = query.lte('monthly_rent', filters.maxRent)
    if (filters.propertyType) query = query.eq('property_type', filters.propertyType)
    if (filters.propertyTypes?.length) query = query.in('property_type', filters.propertyTypes)
    const words = searchTerm(filters.search)
    if (words) query = query.or(['title', 'locality', 'address', 'description'].map((c) => `${c}.ilike.%${words}%`).join(','))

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
