'use server'

import { z } from 'zod'
import { defineAction, type Db } from '@/lib/server/action'
import { createAdminClient } from '@/lib/supabase/admin'
import { ForbiddenError } from '@/lib/errors'
import { NoInput } from '@/lib/validators/common'
import { invalidateViewer } from '@/lib/viewer'
import { fetchAll } from '@/lib/utils/fetch-all'

const HOUR = 60 * 60

/**
 * Everything we hold about the signed-in person, as one JSON document
 * (the right of access and portability under the DPDP Act).
 * 4 rounds of queries in parallel; messages are capped at the latest 5,000.
 */
export const exportMyData = defineAction(
  {
    name: 'exportMyData',
    phone: 'optional',
    input: NoInput,
    rateLimit: (_i, { user }) => [{ key: `export:${user!.id}`, max: 5, windowSeconds: HOUR }],
  },
  async (_input, { db, user }) => {
    const admin = createAdminClient() // own phone number is hidden from the API, but it is the user's own data

    const [account, profile, listings, favorites, blocks, reports, settings, feedback, participations] = await Promise.all([
      db.from('users').select('email, role, created_at').eq('id', user.id).maybeSingle(),
      admin.from('profiles').select('*, user_preferences(*), house_rules(*)').eq('user_id', user.id).maybeSingle(),
      // admin client: the exact address is hidden from the API (migration 029), but it is the owner's own data
      admin.from('properties').select('*, property_images(url, category, display_order), property_amenities(amenities(name))').eq('owner_id', user.id),
      db.from('favorites').select('property_id, created_at').eq('user_id', user.id),
      db.from('blocks').select('blocked_id, created_at').eq('blocker_id', user.id),
      db.from('reports').select('target_type, target_id, reason, description, status, created_at').eq('reporter_id', user.id),
      db.from('notification_settings').select('email_messages, email_updates').eq('user_id', user.id).maybeSingle(),
      admin.from('feedback').select('category, message, page, created_at').eq('user_id', user.id), // staff-only table, but it is the member's own words
      db.from('conversation_participants').select('conversation_id').eq('user_id', user.id),
    ])

    const conversationIds = (participations.data ?? []).map((p) => p.conversation_id)
    const messages = conversationIds.length
      ? await fetchAll(5000, (from, to) =>
          db
            .from('messages')
            .select('conversation_id, sender_id, content, created_at')
            .in('conversation_id', conversationIds)
            .order('created_at', { ascending: false })
            .order('id')
            .range(from, to)
        )
      : []

    return {
      exportedAt: new Date().toISOString(),
      note: 'Your personal data held by Relok. Messages include both sides of your conversations.',
      account: account.data,
      profile: profile.data,
      notificationSettings: settings.data,
      listings: listings.data ?? [],
      savedListings: favorites.data ?? [],
      blockedMembers: blocks.data ?? [],
      reportsYouFiled: reports.data ?? [],
      feedbackYouSent: feedback.data ?? [],
      messages,
    }
  }
)

/** Removes every file in a storage folder and its subfolders, in pages. Best effort. */
async function removeFolder(admin: ReturnType<typeof createAdminClient>, bucket: string, folder: string) {
  for (let guard = 0; guard < 20; guard++) {
    const { data, error: listError } = await admin.storage.from(bucket).list(folder, { limit: 1000 })
    if (listError) console.warn(`[account] storage listing failed for ${bucket}/${folder}:`, listError.message)
    if (!data || data.length === 0) return
    // Storage lists a subfolder as an entry without an id; remove() only deletes files.
    const files = data.filter((f) => f.id)
    for (const sub of data.filter((f) => !f.id)) await removeFolder(admin, bucket, `${folder}/${sub.name}`)
    if (files.length > 0) {
      const { error } = await admin.storage.from(bucket).remove(files.map((f) => `${folder}/${f.name}`))
      if (error) {
        console.warn(`[account] storage cleanup failed for ${bucket}/${folder}:`, error.message)
        return
      }
    }
    if (data.length < 1000) return
  }
}

/**
 * Permanently deletes the account (the right to erasure).
 * Removes the sign-in, profile, preferences, listings, photos, favourites,
 * messages and reports, by deleting the auth user (every table cascades from
 * it) after clearing stored files. Admins can't delete themselves here, so the
 * last admin can't lock the team out.
 */
export const deleteMyAccount = defineAction(
  {
    name: 'deleteMyAccount',
    phone: 'optional',
    input: z.object({ confirm: z.literal('DELETE', { message: 'Type DELETE to confirm' }) }),
    rateLimit: (_i, { user }) => [{ key: `delete-account:${user!.id}`, max: 3, windowSeconds: HOUR }],
  },
  async (_input, { db, user }) => {
    if (user.role === 'admin') throw new ForbiddenError('Admin accounts cannot be deleted here. Ask another admin.')

    const admin = createAdminClient()

    // Feedback is kept after an account goes (the user link is just cleared), so remove what they wrote too.
    await admin.from('feedback').delete().eq('user_id', user.id)

    const { data: owned } = await admin.from('properties').select('id').eq('owner_id', user.id)
    await Promise.all([
      removeFolder(admin, 'avatars', user.id),
      // ID and ownership papers, {user}/{verification}/{file}. Their database rows cascade with the account, so the
      // daily purge would never find these files again.
      removeFolder(admin, 'documents', user.id),
      ...(owned ?? []).map((p) => removeFolder(admin, 'property-images', p.id)),
    ])

    const { error } = await admin.auth.admin.deleteUser(user.id)
    if (error) throw error

    await (db as Db).auth.signOut({ scope: 'local' })
    return null
  }
)

export const setNotificationSettings = defineAction(
  {
    name: 'setNotificationSettings',
    phone: 'optional',
    input: z
      .object({ emailMessages: z.boolean().optional(), emailUpdates: z.boolean().optional() })
      .refine((v) => v.emailMessages !== undefined || v.emailUpdates !== undefined, 'Nothing to change'),
  },
  async ({ emailMessages, emailUpdates }, { db, user }) => {
    const { error } = await db.from('notification_settings').upsert(
      {
        user_id: user.id,
        ...(emailMessages !== undefined && { email_messages: emailMessages }),
        ...(emailUpdates !== undefined && { email_updates: emailUpdates }),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    )
    if (error) throw error
    return { emailMessages, emailUpdates }
  }
)

/**
 * Tenant or owner. Chosen at sign-up and changeable any time in Profile.
 * (users.role cannot be edited directly; this function is the one safe way to switch.)
 */
export const setAccountType = defineAction(
  { name: 'setAccountType', phone: 'optional', input: z.object({ type: z.enum(['tenant', 'owner']) }) },
  async ({ type }, { db, user }) => {
    const { error } = await db.rpc('set_account_type', { p_type: type })
    if (error) throw error
    invalidateViewer(user.id) // the menu changes with the account type
    return { type }
  }
)

/**
 * Turns this account into a broker account. One way only: a broker cannot switch back
 * (MASTER_PLAN.md step 1.1). The database refuses while the 'brokers' switch is off.
 */
export const becomeBroker = defineAction(
  {
    name: 'becomeBroker',
    input: NoInput,
    rateLimit: (_i, { user }) => [{ key: `become-broker:${user!.id}`, max: 5, windowSeconds: HOUR }],
  },
  async (_input, { db, user }) => {
    const { error } = await db.rpc('become_broker')
    if (error) throw error
    invalidateViewer(user.id)
    return { role: 'broker' as const }
  }
)
