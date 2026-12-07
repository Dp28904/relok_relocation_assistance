// lib/features.ts
// Feature switches (migration 028, MASTER_PLAN.md §2.3). Every new area ships switched off and is
// turned on later by an admin, without a deploy. A missing switch counts as off.
//
// The database is the source of truth: SQL functions call public.feature_on() themselves, so a page
// that forgets to check a switch still cannot use a switched-off feature. These helpers only decide
// what to show.
import 'server-only'
import { cache } from 'react'
import { unstable_cache } from 'next/cache'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import type { Database } from '@/lib/types/database'

export const FEATURES = [
  'brokers', 'relocate', 'billing_gateway', 'featured', 'stays', 'visits', 'agreements', 'business',
  'cases', 'movein', 'verification', 'subscriptions', 'foreign', 'managed', 'tokens',
] as const

export type Feature = (typeof FEATURES)[number]

/** Every switch that is on, read once per request. On any error everything counts as off. */
export const enabledFeatures = cache(async (): Promise<ReadonlySet<Feature>> => {
  const { data, error } = await (await createClient()).rpc('enabled_features')
  if (error || !data) return new Set()
  return new Set(data.filter((f): f is Feature => (FEATURES as readonly string[]).includes(f)))
})

export async function featureOn(name: Feature): Promise<boolean> {
  return (await enabledFeatures()).has(name)
}

/**
 * For public, pre-rendered pages (the landing page): reads the switches without the visitor's cookies,
 * cached for a minute, so the page stays static. A change shows within about a minute.
 */
export const publicFeatureOn = async (name: Feature): Promise<boolean> => (await publicFeatures()).includes(name)

const publicFeatures = unstable_cache(
  async (): Promise<Feature[]> => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    if (!url || !anon) return []
    try {
      const db = createSupabaseClient<Database>(url, anon, { auth: { persistSession: false, autoRefreshToken: false } })
      const { data, error } = await db.rpc('enabled_features')
      if (error || !data) return []
      return data.filter((f): f is Feature => (FEATURES as readonly string[]).includes(f))
    } catch {
      return []
    }
  },
  ['public-features'],
  { revalidate: 60, tags: ['features'] }
)
