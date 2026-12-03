// lib/repositories/favorites.repository.ts
import { BaseRepository, unwrap } from './base'
import { CARD_SELECT } from './properties.repository'
import type { ListingCardRow } from '@/lib/types/rows'

export class FavoritesRepository extends BaseRepository {
  /** Ids of every listing the user saved. */
  async listPropertyIds(userId: string): Promise<string[]> {
    const rows = unwrap(
      // Bounded: a user with thousands of saves still costs one small query.
      await this.db.from('favorites').select('property_id').eq('user_id', userId).limit(1000)
    ) as { property_id: string }[] | null
    return (rows ?? []).map((r) => r.property_id)
  }

  /**
   * Saved listings as card rows, newest save first. The inner join drops
   * listings the viewer can no longer see (deleted, paused, hidden by moderators).
   */
  async listSavedListings(userId: string, limit = 50): Promise<ListingCardRow[]> {
    const rows = unwrap<{ property: ListingCardRow | ListingCardRow[] | null }[] | null>(
      await this.db
        .from('favorites')
        .select(`created_at, property:properties!inner(${CARD_SELECT})`)
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(limit)
    )
    return (rows ?? [])
      .map((r) => (Array.isArray(r.property) ? r.property[0] : r.property))
      .filter((p): p is ListingCardRow => !!p)
  }

  /** Idempotent: saving twice (double click) is not an error. */
  async add(userId: string, propertyId: string) {
    unwrap(
      await this.db
        .from('favorites')
        .upsert(
          { user_id: userId, property_id: propertyId },
          { onConflict: 'user_id,property_id', ignoreDuplicates: true }
        )
    )
  }

  /** Idempotent: removing a listing that isn't saved is not an error. */
  async remove(userId: string, propertyId: string) {
    unwrap(
      await this.db.from('favorites').delete().eq('user_id', userId).eq('property_id', propertyId)
    )
  }
}
