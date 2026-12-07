'use server'

import { z } from 'zod'
import { defineAction } from '@/lib/server/action'
import { invalidateViewer } from '@/lib/viewer'
import type { MyResidence } from '@/lib/types/owner'
import { ProfilesRepository } from '@/lib/repositories/profiles.repository'
import { PropertiesRepository } from '@/lib/repositories/properties.repository'
import { FavoritesRepository } from '@/lib/repositories/favorites.repository'
import { ModerationRepository } from '@/lib/repositories/moderation.repository'
import { findRoommateCards } from '@/lib/services/marketplace'
import { one, toRoomListing } from '@/lib/mappers'
import { City, NoInput, Paging, StorageUrl } from '@/lib/validators/common'
import {
  GenderPreferenceSchema,
  HouseRulesSchema,
  ProfileUpdateSchema,
  UserPreferencesSchema,
} from '@/lib/validators/schemas'

/**
 * Everything the Profile screen shows, in ONE request: profile, preferences, house rules,
 * the member's own listings, saved rooms, email setting and blocked people.
 * Replaces five endpoints. Next.js runs a browser's server-action calls one after another,
 * so five calls were five sequential round trips; the queries below run in parallel.
 */
export const getProfileOverview = defineAction(
  {
    name: 'getProfileOverview',
    input: NoInput,
    rateLimit: (_i, { user }) => [{ key: `read:profile:${user!.id}`, max: 60, windowSeconds: 60 }],
    rateLimitMode: 'alongside',
  },
  async (_input, { db, user }) => {
    const [details, listings, saved, notifications, blocked, residences, account] = await Promise.all([
      new ProfilesRepository(db).findWithDetailsByUserId(user.id),
      new PropertiesRepository(db).findByOwner(user.id, undefined, 50),
      new FavoritesRepository(db).listSavedListings(user.id),
      db.from('notification_settings').select('email_messages, email_updates').eq('user_id', user.id).maybeSingle(),
      new ModerationRepository(db).listBlocked(user.id),
      db.rpc('my_residences'),
      db.from('users').select('role, phone, phone_verified_at').eq('id', user.id).maybeSingle(),
    ])
    const { user_preferences, house_rules, ...profile } = details
    return {
      profile,
      preferences: one(user_preferences),
      houseRules: one(house_rules),
      listings: listings.map((row) => ({
        ...toRoomListing(row),
        status: row.status ?? 'active',
        filledAt: row.filled_at ?? null,
        autoPausedAt: row.auto_paused_at ?? null,
        lastConfirmedAt: row.last_confirmed_at ?? null,
        reminded: !!row.renew_reminded_at,
        needsPayment: !!row.needs_payment,
      })),
      saved: saved.map((row) => ({ ...toRoomListing(row), isSaved: true })),
      emailMessages: notifications.data?.email_messages ?? true,
      emailUpdates: notifications.data?.email_updates ?? true,
      blocked,
      // Brokers list places, so they count as owners for the profile checklist; they cannot switch type.
      accountType: (account.data?.role === 'owner' || account.data?.role === 'broker' ? 'owner' : 'tenant') as 'tenant' | 'owner',
      isBroker: account.data?.role === 'broker',
      phone: account.data?.phone ?? null,
      phoneVerified: !!account.data?.phone_verified_at,
      residences: (residences.data ?? []) as unknown as MyResidence[],
    }
  }
)

// Unanswered form fields arrive as '' or null; treat them as "not provided"
// so one blank field doesn't fail enum validation for the whole save.
const dropEmpty = (value: unknown) =>
  value && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).filter(([, v]) => v !== '' && v != null))
    : value

const ProfileBundleSchema = z.object({
  profile: z
    .preprocess(dropEmpty, ProfileUpdateSchema.extend({ avatar_url: StorageUrl('avatars').optional() }))
    .prefault({}),
  preferences: z.preprocess(dropEmpty, UserPreferencesSchema).optional(),
  houseRules: z.preprocess(dropEmpty, HouseRulesSchema).optional(),
  /** Set by the onboarding wizard's final step. */
  markOnboarded: z.boolean().optional(),
}).refine(
  (d) => !d.preferences?.budget_min || !d.preferences?.budget_max || d.preferences.budget_min <= d.preferences.budget_max,
  { message: 'Minimum budget must not exceed maximum budget', path: ['preferences', 'budget_min'] }
)

/**
 * Saves profile, preferences and house rules together (onboarding + profile edit).
 * 2 round trips: profile update (returns id), then both upserts in parallel.
 * Was 3 separate actions and ~8 sequential round trips.
 */
export const saveProfileBundle = defineAction(
  { name: 'saveProfileBundle', phone: 'optional', input: ProfileBundleSchema },
  async (data, { db, user }) => {
    const repo = new ProfilesRepository(db)
    const patch = data.markOnboarded
      ? { ...data.profile, onboarded_at: new Date().toISOString() }
      : data.profile

    const { id: profileId } = await repo.updateByUserId(user.id, patch)
    invalidateViewer(user.id) // name, photo and city appear in the app shell

    await Promise.all([
      data.preferences && Object.keys(data.preferences).length > 0
        ? repo.upsertPreferences(profileId, data.preferences)
        : null,
      data.houseRules && Object.keys(data.houseRules).length > 0
        ? repo.upsertHouseRules(profileId, data.houseRules)
        : null,
    ])

    return null
  }
)

/** Roommate cards in a city, excluding the viewer. 1 query; paged without COUNT. */
export const searchRoommates = defineAction(
  {
    name: 'searchRoommates',
    input: Paging.extend({
      city: City.optional(),
      /** A neighbourhood of the city: its people come first, then nearby areas, then the rest. */
      area: z.string().trim().max(60).optional(),
      gender: GenderPreferenceSchema.optional(),
    }),
    rateLimit: (_i, { user }) => [{ key: `read:people:${user!.id}`, max: 60, windowSeconds: 60 }],
    rateLimitMode: 'alongside',
  },
  async ({ city, area, gender, limit, offset }, { db, user }) =>
    findRoommateCards(db, user.id, { city, gender, area }, limit, offset)
)
