'use server'

import { z } from 'zod'
import { razorpayConfigured } from '@/lib/payments/razorpay'
import { defineAction } from '@/lib/server/action'
import { unwrap } from '@/lib/repositories/base'
import { NotFoundError } from '@/lib/errors'
import { createAdminClient } from '@/lib/supabase/admin'
import { emailMemberAfter } from '@/lib/server/notify'
import { residencyConfirmedEmail, residencyRequestEmail } from '@/lib/email'
import { Id, NoInput } from '@/lib/validators/common'
import type { OwnerOverview } from '@/lib/types/owner'

/** An optional text field: empty or blank becomes null (nothing stored). NUL bytes are removed. */
const Text = (max: number) =>
  z
    .string()
    .transform((s) => s.replace(/\u0000/g, '').trim())
    .pipe(z.string().max(max))
    .transform((s) => (s === '' ? null : s))
    .nullish()

const Money = (max: number) => z.number().int().min(0).max(max).nullish()

/**
 * Everything on the owner's dashboard in ONE request: each place with its enquiries, saves and
 * residents (including private details), plus the totals (rent roll, leases ending, requests waiting).
 */
export const getMyPlaces = defineAction(
  {
    name: 'getMyPlaces',
    input: NoInput,
    rateLimit: (_i, { user }) => [{ key: `read:places:${user!.id}`, max: 60, windowSeconds: 60 }],
    rateLimitMode: 'alongside',
  },
  async (_input, { db, user }) => {
    // One round trip of latency: the dashboard, plus featured dates and whether boosting is on sale (migration 035).
    const [overview, featured, boost] = await Promise.all([
      db.rpc('owner_overview'),
      db.from('properties').select('id, featured_until').eq('owner_id', user.id).not('featured_until', 'is', null),
      db.rpc('feature_on', { p_name: 'billing_gateway' }),
    ])
    const data = unwrap(overview) as unknown as OwnerOverview
    const now = Date.now()
    return {
      ...data,
      /** Listing id → end of its featured period, for listings featured right now. */
      featuredUntil: Object.fromEntries(
        (featured.data ?? []).filter((r) => r.featured_until && new Date(r.featured_until).getTime() > now).map((r) => [r.id, r.featured_until as string])
      ),
      /** "Boost" can be bought online: the switch is on and the Razorpay keys are set. */
      canBoost: boost.data === true && razorpayConfigured(),
    }
  }
)

const ResidentInput = z
  .object({
    id: Id.optional(),
    propertyId: Id,
    name: z
      .string()
      .transform((s) => s.replace(/\u0000/g, '').trim())
      .pipe(z.string().min(1, 'Enter the name').max(100)),
    occupation: Text(100),
    phone: Text(20),
    moveIn: z.string().date().nullish(),
    leaseEnd: z.string().date().nullish(),
    rent: Money(10_000_000),
    depositPaid: Money(100_000_000),
    notes: Text(500),
  })
  .refine((r) => !r.moveIn || !r.leaseEnd || r.leaseEnd >= r.moveIn, {
    message: 'The agreement cannot end before the move-in date',
    path: ['leaseEnd'],
  })

/**
 * Add or edit a person living in one of the owner's places. Works for people who are not on Relok.
 * Row Level Security only lets the owner of the place do this.
 */
export const saveResident = defineAction(
  { name: 'saveResident', input: ResidentInput },
  async ({ id, propertyId, name, occupation, phone, moveIn, leaseEnd, rent, depositPaid, notes }, { db }) => {
    const row = {
      name,
      occupation: occupation ?? null,
      phone: phone ?? null,
      move_in: moveIn ?? null,
      lease_end: leaseEnd ?? null,
      monthly_rent: rent ?? null,
      deposit_paid: depositPaid ?? null,
      notes: notes ?? null,
    }
    if (id) {
      const { data, error } = await db.from('property_residents').update(row).eq('id', id).select('id').maybeSingle()
      if (error) throw error
      if (!data) throw new NotFoundError('That person is not in your list any more.')
      return { id }
    }
    const { data, error } = await db
      .from('property_residents')
      .insert({ ...row, property_id: propertyId, status: 'active' })
      .select('id')
      .single()
    if (error) throw error
    return { id: data.id }
  }
)

/** Confirm a request or reactivate (active), record a move-out (ended), or remove the record (delete). */
export const setResidentStatus = defineAction(
  { name: 'setResidentStatus', input: z.object({ id: Id, status: z.enum(['active', 'ended', 'delete']) }) },
  async ({ id, status }, { db }) => {
    if (status === 'delete') {
      const { data, error } = await db.from('property_residents').delete().eq('id', id).select('id').maybeSingle()
      if (error) throw error
      if (!data) throw new NotFoundError('That person is not in your list any more.')
      return null
    }
    // Read first so we know whether this confirms a waiting request (the owner's own RLS applies).
    const { data: before } = await db.from('property_residents').select('status, user_id, property_id').eq('id', id).maybeSingle()
    const { data, error } = await db
      .from('property_residents')
      .update({ status, ended_at: status === 'ended' ? new Date().toISOString() : null })
      .eq('id', id)
      .select('id')
      .maybeSingle()
    if (error) throw error
    if (!data) throw new NotFoundError('That person is not in your list any more.')

    if (status === 'active' && before?.status === 'pending' && before.user_id) {
      const { data: place } = await db.from('properties').select('title').eq('id', before.property_id).maybeSingle()
      emailMemberAfter(before.user_id, (to) => residencyConfirmedEmail({ to, listingTitle: place?.title ?? 'the place' }))
    }
    return null
  }
)

/** A tenant says "I live here". The owner has to confirm, and the tenant decides whether to be shown. */
export const requestResidency = defineAction(
  { name: 'requestResidency', input: z.object({ propertyId: Id }) },
  async ({ propertyId }, { db, user }) => {
    const id = unwrap(await db.rpc('request_residency', { p_property_id: propertyId })) as string

    // Tell the owner, so a request is not left waiting until they happen to open My places.
    const admin = createAdminClient()
    const [{ data: place }, { data: me }] = await Promise.all([
      admin.from('properties').select('title, owner_id').eq('id', propertyId).maybeSingle(),
      admin.from('profiles').select('full_name').eq('user_id', user.id).maybeSingle(),
    ])
    if (place) {
      emailMemberAfter(place.owner_id, (to) =>
        residencyRequestEmail({ to, personName: me?.full_name ?? 'A Relok member', listingTitle: place.title })
      )
    }
    return { id }
  }
)

/** Show or hide myself on a listing, or leave it (which also cancels a pending request). */
export const updateMyResidency = defineAction(
  { name: 'updateMyResidency', input: z.object({ id: Id, action: z.enum(['show', 'hide', 'leave']) }) },
  async ({ id, action }, { db }) => {
    unwrap(await db.rpc('update_my_residency', { p_id: id, p_action: action }))
    return null
  }
)
