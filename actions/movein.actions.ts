'use server'

// Move-in services (MASTER_PLAN.md step 4.3, migration 042).

import { z } from 'zod'
import { defineAction } from '@/lib/server/action'
import { createAdminClient } from '@/lib/supabase/admin'
import { Id } from '@/lib/validators/common'
import { SERVICE_KEYS, type BookingStatus } from '@/lib/movein'

export interface Vendor { id: string; name: string; category: string; cities: string[]; description: string | null; price_from: number | null; price_unit: string | null }
export interface StaffVendor extends Vendor { commission_pct: number; contact_phone: string | null; contact_email: string | null; active: boolean }
export interface StaffBooking {
  id: string; status: BookingStatus; category: string; vendor_name: string | null; member_name: string | null; member_email: string | null
  preferred_date: string | null; details: string | null; quoted_amount: number | null; final_amount: number | null; commission_paise: number | null; staff_note: string | null; created_at: string
}
export interface MyBooking {
  id: string; status: BookingStatus; category: string; vendor_name: string | null; preferred_date: string | null; details: string | null
  quoted_amount: number | null; final_amount: number | null; contact: { phone: string | null; email: string | null } | null; created_at: string
}

export const getMoveIn = defineAction(
  { name: 'getMoveIn', input: z.object({}).optional() },
  async (_i, { db, user }) => {
    const [{ data: vendors, error }, { data: bookings }] = await Promise.all([
      db.from('vendors').select('id, name, category, cities, description, price_from, price_unit').eq('active', true).order('name'),
      db.from('service_bookings').select('id, status, category, preferred_date, details, quoted_amount, final_amount, created_at, vendors(name)').eq('user_id', user.id).order('created_at', { ascending: false }).limit(50),
    ])
    if (error) throw error
    const mine: MyBooking[] = await Promise.all((bookings ?? []).map(async (b) => {
      const confirmed = b.status === 'confirmed' || b.status === 'completed'
      const contact = confirmed ? ((await db.rpc('booking_vendor_contact', { p_booking: b.id })).data as unknown as { phone: string | null; email: string | null }[] | null)?.[0] ?? null : null
      const v = (Array.isArray(b.vendors) ? b.vendors[0] : b.vendors) as { name: string } | null
      return { id: b.id, status: b.status as BookingStatus, category: b.category, vendor_name: v?.name ?? null, preferred_date: b.preferred_date, details: b.details,
               quoted_amount: b.quoted_amount, final_amount: b.final_amount, contact, created_at: b.created_at }
    }))
    return { vendors: (vendors ?? []) as Vendor[], bookings: mine }
  }
)

export const requestService = defineAction(
  {
    name: 'requestService',
    input: z.object({ vendorId: Id, date: z.string().date().optional(), details: z.string().trim().max(1000).optional(), caseId: Id.optional() }),
    rateLimit: (_i, { user }) => [{ key: `service:request:${user!.id}`, max: 20, windowSeconds: 3600 }],
  },
  async ({ vendorId, date, details, caseId }, { db }) => {
    const { data, error } = await db.rpc('request_service', { p_vendor: vendorId, p_date: (date ?? null) as string, p_details: details ?? '', p_case: caseId })
    if (error) throw error
    return { id: data as unknown as string }
  }
)

export const cancelService = defineAction(
  { name: 'cancelService', input: z.object({ bookingId: Id }) },
  async ({ bookingId }, { db }) => {
    const { error } = await db.rpc('cancel_service', { p_booking: bookingId })
    if (error) throw error
    return { cancelled: true }
  }
)

// ---------------------------------------------------------------------------
// Admin → Services (staff)
// ---------------------------------------------------------------------------

export const staffListVendors = defineAction(
  { name: 'staffListVendors', access: 'staff', input: z.object({}).optional() },
  async () => {
    // Contacts and commission are hidden from every signed-in session (column privileges); defineAction has already
    // checked this caller is staff (with two-step verification), so the server key reads them here.
    const { data, error } = await createAdminClient().from('vendors')
      .select('id, name, category, cities, description, price_from, price_unit, commission_pct, contact_phone, contact_email, active').order('category').order('name')
    if (error) throw error
    return (data ?? []) as StaffVendor[]
  }
)

export const staffSaveVendor = defineAction(
  {
    name: 'staffSaveVendor',
    access: 'staff',
    input: z.object({
      id: Id.optional(),
      name: z.string().trim().min(2).max(100),
      category: z.enum(SERVICE_KEYS),
      description: z.string().trim().max(600).optional(),
      priceFrom: z.number().int().min(0).max(10_000_000).optional(),
      priceUnit: z.string().trim().max(40).optional(),
      commissionPct: z.number().min(0).max(50),
      phone: z.string().trim().regex(/^[0-9+ ]{8,16}$/, 'Enter a phone number').optional().or(z.literal('')),
      email: z.string().trim().email().max(254).optional().or(z.literal('')),
      active: z.boolean().default(true),
    }),
  },
  async (v, { db }) => {
    const { data, error } = await db.rpc('staff_save_vendor', {
      p_id: (v.id ?? null) as string,
      // The database keeps the saved value of any key that is missing, so send only what the caller gave:
      // switching a vendor on or off must not blank its price, description and contacts.
      p_vendor: {
        name: v.name, category: v.category, commission_pct: v.commissionPct, active: v.active,
        ...(v.description !== undefined && { description: v.description }),
        ...(v.priceFrom !== undefined && { price_from: v.priceFrom }),
        ...(v.priceUnit !== undefined && { price_unit: v.priceUnit }),
        ...(v.phone !== undefined && { contact_phone: v.phone }),
        ...(v.email !== undefined && { contact_email: v.email }),
      },
    })
    if (error) throw error
    return { id: data as unknown as string }
  }
)

export const staffListBookings = defineAction(
  { name: 'staffListBookings', access: 'staff', input: z.object({ status: z.enum(['requested', 'confirmed', 'completed', 'cancelled']).optional() }) },
  async ({ status }, { db }) => {
    const { data, error } = await db.rpc('staff_list_bookings', { p_status: (status ?? null) as string })
    if (error) throw error
    return (data ?? []) as unknown as StaffBooking[]
  }
)

export const staffUpdateBooking = defineAction(
  {
    name: 'staffUpdateBooking',
    access: 'staff',
    input: z.object({ bookingId: Id, status: z.enum(['requested', 'confirmed', 'completed', 'cancelled']), quoted: z.number().int().min(0).max(10_000_000).optional(),
      final: z.number().int().min(0).max(10_000_000).optional(), note: z.string().trim().max(500).optional() }),
  },
  async ({ bookingId, status, quoted, final, note }, { db }) => {
    const { error } = await db.rpc('staff_update_booking', { p_booking: bookingId, p_status: status, p_quoted: (quoted ?? null) as number, p_final: (final ?? null) as number, p_note: note ?? '' })
    if (error) throw error
    return { status }
  }
)
