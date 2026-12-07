'use server'

// Visits (MASTER_PLAN.md step 3.1, migration 037). The database functions decide everything (who, when, limits);
// these actions validate, call them, and email the other person after the response.

import { z } from 'zod'
import { defineAction, type Db } from '@/lib/server/action'
import { emailMemberAfter } from '@/lib/server/notify'
import { visitUpdateEmail } from '@/lib/email'
import { Id } from '@/lib/validators/common'
import { visitTime, type MyVisit } from '@/lib/visits'

const HOUR = 3600

async function firstName(db: Db, userId: string) {
  const { data } = await db.from('profiles').select('full_name').eq('user_id', userId).maybeSingle()
  return (data?.full_name ?? 'A Relok member').split(' ')[0]
}

export const requestVisit = defineAction(
  {
    name: 'requestVisit',
    input: z.object({
      propertyId: Id,
      kind: z.enum(['in_person', 'video']),
      times: z.array(z.string().datetime({ offset: true })).min(1, 'Suggest at least one time').max(3, 'Up to three times'),
      note: z.string().trim().max(500).optional(),
    }),
    rateLimit: (_i, { user }) => [{ key: `visit:request:${user!.id}`, max: 10, windowSeconds: HOUR }],
  },
  async ({ propertyId, kind, times, note }, { db, user }) => {
    const { data, error } = await db.rpc('request_visit', { p_property: propertyId, p_kind: kind, p_times: times, p_note: note })
    if (error) throw error
    const res = data as unknown as { id: string; host_id: string; title: string }
    const name = await firstName(db, user.id)
    emailMemberAfter(res.host_id, (to) => visitUpdateEmail({ to, kind: 'requested', personName: name, listingTitle: res.title }))
    return { id: res.id }
  }
)

export const respondVisit = defineAction(
  {
    name: 'respondVisit',
    input: z.object({
      visitId: Id,
      confirm: z.boolean(),
      time: z.string().datetime({ offset: true }).optional(),
      note: z.string().trim().max(500).optional(),
      videoLink: z.string().trim().max(300).optional(),
    }),
    rateLimit: (_i, { user }) => [{ key: `visit:respond:${user!.id}`, max: 60, windowSeconds: HOUR }],
  },
  async ({ visitId, confirm, time, note, videoLink }, { db, user }) => {
    const { data, error } = await db.rpc('respond_visit', { p_visit: visitId, p_confirm: confirm, p_time: time, p_note: note, p_video_link: videoLink || undefined })
    if (error) throw error
    const res = data as unknown as { tenant_id: string; status: 'confirmed' | 'declined' }
    const [{ data: v }, name] = await Promise.all([
      db.from('visits').select('starts_at, properties(title)').eq('id', visitId).maybeSingle(),
      firstName(db, user.id),
    ])
    const title = (Array.isArray(v?.properties) ? v?.properties[0] : v?.properties)?.title ?? 'the place'
    emailMemberAfter(res.tenant_id, (to) =>
      visitUpdateEmail({ to, kind: res.status, personName: name, listingTitle: title, when: v?.starts_at ? visitTime(v.starts_at) : null })
    )
    return { status: res.status }
  }
)

export const cancelVisit = defineAction(
  {
    name: 'cancelVisit',
    input: z.object({ visitId: Id, note: z.string().trim().max(500).optional() }),
    rateLimit: (_i, { user }) => [{ key: `visit:cancel:${user!.id}`, max: 30, windowSeconds: HOUR }],
  },
  async ({ visitId, note }, { db, user }) => {
    const { data, error } = await db.rpc('cancel_visit', { p_visit: visitId, p_note: note })
    if (error) throw error
    const res = data as unknown as { other_id: string }
    const [{ data: v }, name] = await Promise.all([
      db.from('visits').select('properties(title)').eq('id', visitId).maybeSingle(),
      firstName(db, user.id),
    ])
    const title = (Array.isArray(v?.properties) ? v?.properties[0] : v?.properties)?.title ?? 'the place'
    emailMemberAfter(res.other_id, (to) => visitUpdateEmail({ to, kind: 'cancelled', personName: name, listingTitle: title }))
    return { cancelled: true }
  }
)

export const markVisit = defineAction(
  { name: 'markVisit', input: z.object({ visitId: Id, outcome: z.enum(['done', 'no_show']) }) },
  async ({ visitId, outcome }, { db }) => {
    const { error } = await db.rpc('mark_visit', { p_visit: visitId, p_outcome: outcome })
    if (error) throw error
    return { outcome }
  }
)

export const listMyVisits = defineAction(
  { name: 'listMyVisits', input: z.object({}).optional() },
  async (_i, { db }) => {
    const { data, error } = await db.rpc('my_visits')
    if (error) throw error
    return (data ?? []) as unknown as MyVisit[]
  }
)
