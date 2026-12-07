'use server'

// Relocation leads (MASTER_PLAN.md step 1.4, migration 031).
//   submitRelocationRequest   "Request a place" at /relocate, signed-in members
//   listRelocationRequests    staff: Admin → Leads
//   updateRelocationRequest   staff: status and note

import { after } from 'next/server'
import { z } from 'zod'
import { defineAction } from '@/lib/server/action'
import { createAdminClient } from '@/lib/supabase/admin'
import { key } from '@/lib/security/rate-limit'
import { featureOn } from '@/lib/features'
import { LEGAL } from '@/lib/legal'
import { newRelocationLeadEmail, sendEmail } from '@/lib/email'
import { NotFoundError, ValidationError } from '@/lib/errors'
import { toPage } from '@/lib/repositories/base'
import { Id, OptionalText } from '@/lib/validators/common'
import { LEAD_STATUSES, RELOCATION_SERVICE_KEYS, RELOCATION_SERVICES, type RelocationLead } from '@/lib/relocation'

const DAY = 24 * 3600
const CLOSED = 'Requests are not open yet. Please write to us from the Contact page.'

const optionalInt = (min: number, max: number, message: string) =>
  z.number({ message }).int(message).min(min, message).max(max, message).optional()

const RelocationRequestInput = z
  .object({
    requesterKind: z.enum(['employee', 'hr']),
    contactName: z.string().trim().min(2, 'Enter your name').max(100),
    email: z.string().trim().toLowerCase().email('Enter a valid email').max(254),
    phone: z
      .string()
      .transform((s) => s.replace(/[\s\-().]/g, ''))
      .pipe(z.string().regex(/^(\+?91)?[6-9]\d{9}$|^\+[1-9]\d{9,13}$/, 'Enter a valid mobile number')),
    company: OptionalText(120),
    workplace: z.string().trim().min(2, 'Tell us where you will work').max(80),
    arrivalDate: z.string().date('Pick a date').optional(),
    people: z.number().int().min(1).max(500).default(1),
    familySize: optionalInt(1, 15, 'Family size is 1 to 15'),
    budgetMonthly: optionalInt(1000, 1_000_000, 'Budget is ₹1,000 to ₹10,00,000 a month'),
    stayMonths: optionalInt(1, 36, 'Stay is 1 to 36 months'),
    services: z.array(z.enum(RELOCATION_SERVICE_KEYS)).max(RELOCATION_SERVICE_KEYS.length).default([]),
    notes: OptionalText(1500),
    source: OptionalText(60),
    consent: z.literal(true, { message: 'Please agree so we can contact you' }),
  })
  .refine((v) => v.requesterKind === 'employee' || !!v.company, { message: 'Enter the company name', path: ['company'] })

export const submitRelocationRequest = defineAction(
  {
    name: 'submitRelocationRequest',
    // Members only (verified mobile): signed-out visitors are sent to sign in first.
    input: RelocationRequestInput,
    rateLimit: ({ email }, { user }) => [
      { key: `relocate:user:${user!.id}`, max: 5, windowSeconds: DAY, message: 'You have sent a few requests today. Our team will call you soon.' },
      { key: key('relocate:email', email), max: 3, windowSeconds: DAY, message: 'We already have your request. Our team will call you soon.' },
    ],
  },
  async (input, { user }) => {
    if (!(await featureOn('relocate'))) throw new ValidationError(CLOSED)
    if (input.arrivalDate && input.arrivalDate < new Date(Date.now() - DAY * 1000).toISOString().slice(0, 10)) {
      throw new ValidationError('The arrival date is in the past')
    }

    const { error } = await createAdminClient().from('relocation_requests').insert({
      requester_kind: input.requesterKind,
      contact_name: input.contactName,
      email: input.email,
      phone: input.phone,
      company: input.company ?? null,
      workplace: input.workplace,
      arrival_date: input.arrivalDate ?? null,
      people: input.people,
      family_size: input.familySize ?? null,
      budget_monthly: input.budgetMonthly ?? null,
      stay_months: input.stayMonths ?? null,
      services: input.services,
      notes: input.notes ?? null,
      source: input.source ?? null,
      user_id: user.id,
    })
    if (error) throw error

    // After the response, so the visitor does not wait for the email provider.
    const to = process.env.RELOCATION_LEADS_EMAIL || LEGAL.supportEmail
    const labels = new Map<string, string>(RELOCATION_SERVICES.map((s) => [s.key, s.label]))
    after(() =>
      sendEmail(
        newRelocationLeadEmail({
          to,
          name: input.contactName,
          kind: input.requesterKind,
          company: input.company ?? null,
          workplace: input.workplace,
          people: input.people,
          arrival: input.arrivalDate ?? null,
          services: input.services.map((s) => labels.get(s) ?? s),
        })
      )
    )
    return { received: true }
  }
)

const LEAD_COLUMNS =
  'id, requester_kind, contact_name, email, phone, company, workplace, arrival_date, people, family_size, budget_monthly, stay_months, services, notes, source, status, staff_note, created_at, updated_at'

export const listRelocationRequests = defineAction(
  {
    name: 'listRelocationRequests',
    access: 'staff',
    input: z.object({
      status: z.enum([...LEAD_STATUSES, 'open', 'all']).default('open'),
      limit: z.number().int().min(1).max(50).default(30),
      offset: z.number().int().min(0).max(10_000).default(0),
    }),
  },
  async ({ status, limit, offset }, { db }) => {
    // The member's own session: Row Level Security lets staff (after two-step verification) read leads.
    let query = db
      .from('relocation_requests')
      .select(LEAD_COLUMNS)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit)
    if (status === 'open') query = query.in('status', ['new', 'contacted', 'quoted'])
    else if (status !== 'all') query = query.eq('status', status)
    const { data, error } = await query
    if (error) throw error
    return toPage((data ?? []) as RelocationLead[], limit)
  }
)

export const updateRelocationRequest = defineAction(
  {
    name: 'updateRelocationRequest',
    access: 'staff',
    input: z
      .object({ id: Id, status: z.enum(LEAD_STATUSES).optional(), staffNote: OptionalText(1500) })
      .refine((v) => v.status !== undefined || v.staffNote !== undefined, 'Nothing to change'),
  },
  async ({ id, status, staffNote }, { db }) => {
    const { data, error } = await db
      .from('relocation_requests')
      .update({ ...(status && { status }), ...(staffNote !== undefined && { staff_note: staffNote || null }) })
      .eq('id', id)
      .select('id, status')
      .maybeSingle()
    if (error) throw error
    if (!data) throw new NotFoundError('Lead not found.')
    return data
  }
)

