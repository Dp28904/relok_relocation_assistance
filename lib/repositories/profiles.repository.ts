// lib/repositories/profiles.repository.ts
import type { Database } from '@/lib/types/database'
import type { OwnProfileRow, PreferenceSummary, RoommateRow } from '@/lib/types/rows'
import { BaseRepository, unwrap, unwrapOne } from './base'
import { searchTerm } from '@/lib/search'

type Tables = Database['public']['Tables']
type Gender = Database['public']['Enums']['gender_preference']

/** The signed-in user's own profile fields. */
const OWN_PROFILE_COLUMNS =
  'id, user_id, full_name, bio, avatar_url, date_of_birth, gender, occupation, city, locality, created_at, updated_at, onboarded_at'

/** Columns a roommate card needs. */
const ROOMMATE_SELECT = `
  id, user_id, full_name, bio, avatar_url, date_of_birth, gender, occupation, city, locality, created_at,
  user_preferences(budget_min, budget_max, food_preference, smoking_preference, cleanliness_level, move_in_date, daily_routine, noise_tolerance, guest_policy, pets_allowed, workplace)
`

export class ProfilesRepository extends BaseRepository {
  /** Profile + preferences + house rules in one query. */
  async findWithDetailsByUserId(userId: string) {
    return unwrapOne<OwnProfileRow>(
      await this.db
        .from('profiles')
        // Explicit columns: phone is not selectable through the API (migration 014).
        .select(`${OWN_PROFILE_COLUMNS}, user_preferences(*), house_rules(*)`)
        .eq('user_id', userId)
        .maybeSingle(),
      'Profile not found.'
    )
  }

  async getOnboardedAt(userId: string): Promise<string | null> {
    const row = unwrap(
      await this.db.from('profiles').select('onboarded_at').eq('user_id', userId).maybeSingle()
    ) as { onboarded_at: string | null } | null
    return row?.onboarded_at ?? null
  }

  /**
   * Updates the profile and returns its id in one query.
   * With an empty patch it only reads the id.
   */
  async updateByUserId(userId: string, patch: Tables['profiles']['Update']): Promise<{ id: string }> {
    const query =
      Object.keys(patch).length > 0
        ? this.db.from('profiles').update(patch).eq('user_id', userId).select('id').maybeSingle()
        : this.db.from('profiles').select('id').eq('user_id', userId).maybeSingle()
    return unwrapOne(await query, 'Profile not found.')
  }

  async upsertPreferences(profileId: string, data: Record<string, unknown>) {
    unwrap(
      await this.db
        .from('user_preferences')
        .upsert({ profile_id: profileId, ...data }, { onConflict: 'profile_id' })
    )
  }

  async upsertHouseRules(profileId: string, data: Record<string, unknown>) {
    unwrap(
      await this.db
        .from('house_rules')
        .upsert({ profile_id: profileId, ...data }, { onConflict: 'profile_id' })
    )
  }

  /** The viewer's own matching preferences (for compatibility scores). */
  async findMatchPrefs(userId: string): Promise<(PreferenceSummary & { city: string }) | null> {
    const row = unwrap<{ city: string; user_preferences: PreferenceSummary | PreferenceSummary[] | null } | null>(
      await this.db
        .from('profiles')
        .select('city, user_preferences(budget_min, budget_max, food_preference, smoking_preference, cleanliness_level, move_in_date, daily_routine, noise_tolerance, guest_policy, pets_allowed, workplace)')
        .eq('user_id', userId)
        .maybeSingle()
    )
    if (!row) return null
    const pref = Array.isArray(row.user_preferences) ? row.user_preferences[0] : row.user_preferences
    return pref ? { ...pref, city: row.city } : null
  }

  /** One roommate profile by profile id (RLS hides suspended users). */
  async findCardById(profileId: string) {
    return unwrapOne<RoommateRow>(
      await this.db.from('profiles').select(ROOMMATE_SELECT).eq('id', profileId).maybeSingle(),
      'Profile not found.'
    )
  }

  /** Roommate candidates, newest first. Returns limit + 1 rows for hasMore. */
  async searchRoommates(
    filters: { city?: string; locality?: string; gender?: string; excludeUserId?: string; search?: string },
    limit: number,
    offset = 0
  ): Promise<RoommateRow[]> {
    let query = this.db
      .from('profiles')
      .select(ROOMMATE_SELECT)
      .not('onboarded_at', 'is', null)
      .order('created_at', { ascending: false })
      .order('id') // tie-break, so equal timestamps never repeat or skip a person between pages
      .range(offset, offset + limit)

    if (filters.city) query = query.eq('city', filters.city)
    if (filters.locality) query = query.ilike('locality', `%${filters.locality.replace(/[\\%_]/g, '\\$&')}%`)
    if (filters.gender && filters.gender !== 'Any') query = query.eq('gender', filters.gender as Gender)
    if (filters.excludeUserId) query = query.neq('user_id', filters.excludeUserId)
    const words = searchTerm(filters.search)
    if (words) query = query.or(['full_name', 'occupation', 'locality', 'bio'].map((c) => `${c}.ilike.%${words}%`).join(','))

    return unwrap<RoommateRow[] | null>(await query) ?? []
  }
}
