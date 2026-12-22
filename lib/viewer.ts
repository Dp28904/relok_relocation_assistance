// lib/viewer.ts
// The signed-in person, loaded once per request on the server for the app
// shell (name, avatar, role). Admin navigation is only rendered when
// isAdmin is true; admin pages and actions also check again on the server.
import 'server-only'
import { cache } from 'react'
import { unstable_cache, updateTag } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { asCity } from '@/lib/cities';

export interface Viewer {
  id: string
  email: string
  name: string
  avatarUrl: string | null
  city: string
  /** The neighbourhood on their profile, or null. Explore and Matches start with this area first. */
  locality: string | null
  role: 'tenant' | 'owner' | 'broker' | 'admin'
  isAdmin: boolean
  /** Admin or moderator: may open the admin area (after two-step verification where required). */
  isStaff: boolean
  isModerator: boolean
  isActive: boolean
  /** True once the member verified a mobile number (it is in their session token). The app opens only then. */
  phoneVerified: boolean
}

const viewerTag = (id: string) => `viewer:${id}`

/** Call after changing a member's name, photo, role or suspension, so the shell shows it at once. Server Actions only. */
export const invalidateViewer = (id: string) => updateTag(viewerTag(id))

const VIEWER_SELECT = 'email, role, is_active, is_moderator, profiles(full_name, avatar_url, city, locality)'

/**
 * The row behind the app shell (name, photo, role, suspension). Every page load runs the
 * shell, and so does every link the browser prefetches, so this was one database call each time.
 * Now it is cached per member for 60 seconds and cleared the moment their data changes.
 *
 * The cache key is the id from a verified token, and the lookup uses the server-only
 * service key because a cache cannot read the request's cookies. Without that key (local dev)
 * it queries directly.
 */
async function loadViewerRow(id: string) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const { data } = await (await createClient()).from('users').select(VIEWER_SELECT).eq('id', id).maybeSingle()
    return data
  }
  try {
    return await unstable_cache(
      async () => {
        const { data, error } = await createAdminClient().from('users').select(VIEWER_SELECT).eq('id', id).maybeSingle()
        if (error) throw error // a thrown result is not cached; returning null would show a blank tenant for a minute
        return data
      },
      ['viewer', id],
      { tags: [viewerTag(id)], revalidate: 60 }
    )()
  } catch (error) {
    console.error('[viewer] could not load the member:', error instanceof Error ? error.message : (error as { message?: string })?.message)
    return null
  }
}

/** The signed-in member's id straight from the verified token: no database call. */
export const getViewerId = cache(async (): Promise<string | null> => {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  return data?.claims?.sub ?? null
})

export const getViewer = cache(async (): Promise<Viewer | null> => {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const claims = claimsData?.claims
  if (!claims?.sub) return null

  const data = await loadViewerRow(claims.sub)

  const profile = Array.isArray(data?.profiles) ? data.profiles[0] : data?.profiles
  const role = (data?.role ?? 'tenant') as Viewer['role']

  return {
    id: claims.sub,
    email: data?.email ?? (claims.email as string) ?? '',
    name: profile?.full_name ?? 'You',
    avatarUrl: profile?.avatar_url ?? null,
    city: asCity(profile?.city),
    locality: profile?.locality ?? null,
    role,
    isAdmin: role === 'admin',
    isStaff: role === 'admin' || data?.is_moderator === true,
    isModerator: data?.is_moderator === true,
    isActive: data?.is_active !== false,
    phoneVerified: typeof claims.phone === 'string' && claims.phone.length > 0,
  }
})
