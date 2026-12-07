'use server'

// Company accounts (MASTER_PLAN.md step 4.1, migration 040). The database decides who can see and do what.

import { z } from 'zod'
import { defineAction } from '@/lib/server/action'
import { orgInviteEmail, sendEmail, siteUrl } from '@/lib/email'
import { after } from 'next/server'
import { Id } from '@/lib/validators/common'

const HOUR = 3600
const Role = z.enum(['org_admin', 'hr', 'employee'])
const joinLink = (token: string) => `${siteUrl()}/business/join?token=${token}`

export interface OrgMember {
  id: string
  email: string
  name: string | null
  role: 'org_admin' | 'hr' | 'employee'
  status: 'invited' | 'active'
  budget_monthly: number | null
  arrival_date: string | null
  joined_at: string | null
  invite_expired: boolean
  progress: { visits: number; agreement: string | null; moved_in: boolean } | null
}
export interface OrgDashboard {
  org: { id: string; name: string; gstin: string | null; default_budget_monthly: number | null; default_stay_months: number | null; status: string }
  members: OrgMember[]
}

export const myOrganizations = defineAction(
  { name: 'myOrganizations', input: z.object({}).optional() },
  async (_i, { db }) => {
    const { data, error } = await db.rpc('my_organizations')
    if (error) throw error
    return (data ?? []) as unknown as { org_id: string; name: string; role: 'org_admin' | 'hr' | 'employee' }[]
  }
)

export const getOrgDashboard = defineAction(
  { name: 'getOrgDashboard', input: z.object({ orgId: Id }) },
  async ({ orgId }, { db }) => {
    const { data, error } = await db.rpc('org_dashboard', { p_org: orgId })
    if (error) throw error
    return data as unknown as OrgDashboard
  }
)

export const inviteOrgMember = defineAction(
  {
    name: 'inviteOrgMember',
    input: z.object({
      orgId: Id,
      email: z.string().trim().toLowerCase().email('Enter a valid email').max(254),
      role: Role,
      name: z.string().trim().max(100).optional(),
      budget: z.number().int().min(1000).max(1_000_000).optional(),
      arrival: z.string().date().optional(),
    }),
    rateLimit: (_i, { user }) => [{ key: `org:invite:${user!.id}`, max: 120, windowSeconds: HOUR }],
  },
  async ({ orgId, email, role, name, budget, arrival }, { db }) => {
    const { data: token, error } = await db.rpc('org_invite_member', { p_org: orgId, p_email: email, p_role: role, p_name: name ?? '', p_budget: (budget ?? null) as number, p_arrival: (arrival ?? null) as string })
    if (error) throw error
    const { data: org } = await db.from('organizations').select('name').eq('id', orgId).maybeSingle()
    after(() => sendEmail(orgInviteEmail({ to: email, orgName: org?.name ?? 'Your company', role, link: joinLink(token as unknown as string) })))
    return { invited: email }
  }
)

export const updateOrgMember = defineAction(
  { name: 'updateOrgMember', input: z.object({ memberId: Id, budget: z.number().int().min(1000).max(1_000_000).nullable(), arrival: z.string().date().nullable() }) },
  async ({ memberId, budget, arrival }, { db }) => {
    const { error } = await db.rpc('org_update_member', { p_member: memberId, p_budget: budget as number, p_arrival: arrival as string })
    if (error) throw error
    return { saved: true }
  }
)

export const removeOrgMember = defineAction(
  { name: 'removeOrgMember', input: z.object({ memberId: Id }) },
  async ({ memberId }, { db }) => {
    const { error } = await db.rpc('org_remove_member', { p_member: memberId })
    if (error) throw error
    return { removed: true }
  }
)

export const previewOrgInvite = defineAction(
  { name: 'previewOrgInvite', input: z.object({ token: z.string().regex(/^[0-9a-f]{64}$/) }) },
  async ({ token }, { db }) => {
    const { data, error } = await db.rpc('org_invite_preview', { p_token: token })
    if (error) throw error
    return (data ?? null) as unknown as { org: string; role: 'org_admin' | 'hr' | 'employee'; email: string } | null
  }
)

export const acceptOrgInvite = defineAction(
  {
    name: 'acceptOrgInvite',
    input: z.object({ token: z.string().regex(/^[0-9a-f]{64}$/) }),
    rateLimit: (_i, { user }) => [{ key: `org:accept:${user!.id}`, max: 20, windowSeconds: HOUR }],
  },
  async ({ token }, { db }) => {
    const { data, error } = await db.rpc('org_accept_invite', { p_token: token })
    if (error) throw error
    return { orgId: data as unknown as string }
  }
)

// ---------------------------------------------------------------------------
// Admin → Companies
// ---------------------------------------------------------------------------

export const createOrganization = defineAction(
  {
    name: 'createOrganization',
    access: 'admin',
    input: z.object({
      name: z.string().trim().min(2).max(120),
      gstin: z.string().trim().toUpperCase().regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'That is not a valid GSTIN').optional().or(z.literal('')),
      billingAddress: z.string().trim().max(400).optional(),
      budget: z.number().int().min(1000).max(1_000_000).optional(),
      stayMonths: z.number().int().min(1).max(36).optional(),
      hrEmail: z.string().trim().toLowerCase().email('Enter the HR contact email').max(254),
      hrName: z.string().trim().max(100).optional(),
    }),
  },
  async (o, { db }) => {
    const { data, error } = await db.rpc('admin_create_organization', {
      p_name: o.name, p_gstin: o.gstin || '', p_billing_address: o.billingAddress ?? '', // null, not undefined: an undefined argument is dropped and the database then cannot find the function.
      p_budget: (o.budget ?? null) as number,
      p_stay_months: (o.stayMonths ?? null) as number, p_hr_email: o.hrEmail, p_hr_name: o.hrName ?? '',
    })
    if (error) throw error
    const res = data as unknown as { id: string; token: string }
    after(() => sendEmail(orgInviteEmail({ to: o.hrEmail, orgName: o.name, role: 'org_admin', link: joinLink(res.token) })))
    return { id: res.id }
  }
)

export const listOrganizations = defineAction(
  { name: 'listOrganizations', access: 'admin', input: z.object({}).optional() },
  async (_i, { db }) => {
    const { data, error } = await db.rpc('admin_list_organizations')
    if (error) throw error
    return (data ?? []) as unknown as { id: string; name: string; gstin: string | null; status: string; members: number; employees: number; pending: number; created_at: string }[]
  }
)

// ---------------------------------------------------------------------------
// Company billing (migration 043)
// ---------------------------------------------------------------------------

export interface OrgInvoice { id: string; invoice_no: string; period_end: string; subtotal_paise: number; gst_paise: number; total_paise: number; status: 'issued' | 'paid' | 'void'; due_date: string; payment_ref: string | null; issued_at: string; paid_at: string | null }
export interface OrgCharge { id: string; description: string; amount_paise: number; gst_rate_bp: number; charge_date: string; invoice_id: string | null; case_id: string | null }

/** HR and staff: the company's invoices and charges (Row Level Security limits it to them). */
export const getOrgBilling = defineAction(
  { name: 'getOrgBilling', input: z.object({ orgId: Id }) },
  async ({ orgId }, { db }) => {
    const [{ data: invoices, error }, { data: charges }] = await Promise.all([
      db.from('org_invoices').select('id, invoice_no, period_end, subtotal_paise, gst_paise, total_paise, status, due_date, payment_ref, issued_at, paid_at').eq('org_id', orgId).order('issued_at', { ascending: false }),
      db.from('org_charges').select('id, description, amount_paise, gst_rate_bp, charge_date, invoice_id, case_id').eq('org_id', orgId).order('charge_date', { ascending: false }).limit(200),
    ])
    if (error) throw error
    return { invoices: (invoices ?? []) as OrgInvoice[], charges: (charges ?? []) as OrgCharge[] }
  }
)

export const addOrgCharge = defineAction(
  {
    name: 'addOrgCharge',
    access: 'staff',
    input: z.object({ orgId: Id, description: z.string().trim().min(3).max(200), amountRupees: z.number().min(1).max(10_000_000), gstRateBp: z.union([z.literal(0), z.literal(500), z.literal(1200), z.literal(1800)]), date: z.string().date().optional() }),
  },
  async ({ orgId, description, amountRupees, gstRateBp, date }, { db }) => {
    const { data, error } = await db.rpc('staff_add_org_charge', { p_org: orgId, p_description: description, p_amount_paise: Math.round(amountRupees * 100), p_gst_rate_bp: gstRateBp, p_date: (date ?? null) as string })
    if (error) throw error
    return { id: data as unknown as string }
  }
)

export const removeOrgCharge = defineAction(
  { name: 'removeOrgCharge', access: 'staff', input: z.object({ chargeId: Id }) },
  async ({ chargeId }, { db }) => {
    const { error } = await db.rpc('staff_remove_org_charge', { p_charge: chargeId })
    if (error) throw error
    return { removed: true }
  }
)

export const issueOrgInvoice = defineAction(
  { name: 'issueOrgInvoice', access: 'admin', input: z.object({ orgId: Id, periodEnd: z.string().date(), dueDays: z.number().int().min(0).max(90).default(15) }) },
  async ({ orgId, periodEnd, dueDays }, { db }) => {
    const { data, error } = await db.rpc('admin_issue_org_invoice', { p_org: orgId, p_period_end: periodEnd, p_due_days: dueDays })
    if (error) throw error
    return { id: data as unknown as string }
  }
)

export const setOrgInvoice = defineAction(
  { name: 'setOrgInvoice', access: 'admin', input: z.object({ invoiceId: Id, status: z.enum(['paid', 'void']), reference: z.string().trim().max(60).optional() }) },
  async ({ invoiceId, status, reference }, { db }) => {
    const { error } = await db.rpc('admin_set_org_invoice', { p_invoice: invoiceId, p_status: status, p_ref: reference ?? '' })
    if (error) throw error
    return { status }
  }
)
