'use server'

// Rent agreements (MASTER_PLAN.md step 3.2, migration 038). The database decides who may do what and when; these
// actions validate input, call it, talk to the e-sign provider and email the other side.

import { z } from 'zod'
import { defineAction, type Db } from '@/lib/server/action'
import { createAdminClient } from '@/lib/supabase/admin'
import { emailMemberAfter } from '@/lib/server/notify'
import { agreementUpdateEmail, siteUrl } from '@/lib/email'
import { esignProvider } from '@/lib/esign'
import { stubAllowed } from '@/lib/esign/stub'
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors'
import { Id } from '@/lib/validators/common'
import type { AgreementStatus, AgreementTerms } from '@/lib/agreements'

const HOUR = 3600

const Terms = z
  .object({
    rent: z.number().int().min(500).max(1_000_000),
    deposit: z.number().int().min(0).max(10_000_000),
    maintenance: z.number().int().min(0).max(100_000).optional(),
    start_date: z.string().date(),
    months: z.number().int().min(1).max(11, 'Online agreements are up to 11 months'),
    notice_days: z.number().int().min(0).max(90).optional(),
    lock_in_months: z.number().int().min(0).max(11).optional(),
    rent_due_day: z.number().int().min(1).max(28).optional(),
    escalation_pct: z.number().min(0).max(15).optional(),
    occupants: z.number().int().min(1).max(20).optional(),
    furnishing: z.string().trim().max(1000).optional(),
    extra_clauses: z.string().trim().max(2000).optional(),
    owner_address: z.string().trim().max(300).optional(),
    tenant_address: z.string().trim().max(300).optional(),
  })
  .strict()

export interface AgreementView {
  id: string
  status: AgreementStatus
  terms: AgreementTerms
  terms_hash: string
  property: { id: string | null; title: string; locality: string | null; city: string }
  owner: { id: string | null; name: string }
  tenant: { id: string | null; name: string }
  myRole: 'owner' | 'tenant' | 'admin'
  parties: { role: 'owner' | 'tenant'; accepted_hash: string | null; signed_at: string | null }[]
  myPaidShare: boolean
  feeWaived: boolean
  events: { event: string; created_at: string }[]
  created_at: string
  signed_at: string | null
}

async function names(db: Db, ids: (string | null)[]) {
  const { data } = await db.from('profiles').select('user_id, full_name').in('user_id', ids.filter(Boolean) as string[])
  return new Map((data ?? []).map((p) => [p.user_id, p.full_name ?? 'Relok member']))
}

async function loadAgreement(db: Db, id: string, userId: string, isAdmin: boolean): Promise<AgreementView> {
  const { data: a, error } = await db.from('agreements').select('*, properties(id, title, locality, city)').eq('id', id).maybeSingle()
  if (error) throw error
  if (!a) throw new NotFoundError('Agreement not found.')
  const [{ data: parties, error: partiesError }, { data: events, error: eventsError }, { data: myShare, error: shareError }, nm] = await Promise.all([
    db.from('agreement_parties').select('role, accepted_hash, signed_at').eq('agreement_id', id),
    db.from('agreement_events').select('event, created_at').eq('agreement_id', id).order('id', { ascending: true }),
    db.from('orders').select('id').eq('subject_id', id).eq('user_id', userId).eq('status', 'paid').limit(1),
    names(db, [a.owner_id, a.tenant_id]),
  ])
  // Never guess here: a failed read of the share would offer to pay the fee a second time.
  const failed = partiesError ?? eventsError ?? shareError
  if (failed) throw failed
  const prop = (Array.isArray(a.properties) ? a.properties[0] : a.properties) as { id: string; title: string; locality: string | null; city: string } | null
  return {
    id: a.id,
    status: a.status as AgreementStatus,
    terms: a.terms as unknown as AgreementTerms,
    terms_hash: a.terms_hash,
    property: prop ?? { id: null, title: 'Deleted listing', locality: null, city: '' },
    owner: { id: a.owner_id, name: nm.get(a.owner_id ?? '') ?? 'Owner' },
    tenant: { id: a.tenant_id, name: nm.get(a.tenant_id ?? '') ?? 'Tenant' },
    myRole: userId === a.owner_id ? 'owner' : userId === a.tenant_id ? 'tenant' : isAdmin ? 'admin' : 'tenant',
    parties: (parties ?? []) as AgreementView['parties'],
    myPaidShare: (myShare?.length ?? 0) > 0,
    feeWaived: !!a.fee_waived_by,
    events: (events ?? []) as AgreementView['events'],
    created_at: a.created_at,
    signed_at: a.signed_at,
  }
}

/** Email the other party (never the one acting). */
function notifyOther(view: AgreementView, actorId: string, kind: Parameters<typeof agreementUpdateEmail>[0]['kind']) {
  const other = actorId === view.owner.id ? view.tenant : view.owner
  const actor = actorId === view.owner.id ? view.owner : view.tenant
  if (!other.id) return
  emailMemberAfter(other.id, (to) =>
    agreementUpdateEmail({ to, kind, personName: actor.name.split(' ')[0], listingTitle: view.property.title, href: `${siteUrl()}/agreements/${view.id}` })
  )
}

export const startAgreement = defineAction(
  {
    name: 'startAgreement',
    input: z.object({ propertyId: Id, tenantId: Id.optional() }),
    rateLimit: (_i, { user }) => [{ key: `agreement:start:${user!.id}`, max: 10, windowSeconds: HOUR }],
  },
  async ({ propertyId, tenantId }, { db, user }) => {
    const { data, error } = await db.rpc('start_agreement', { p_property: propertyId, p_tenant: tenantId })
    if (error) throw error
    const id = data as unknown as string
    notifyOther(await loadAgreement(db, id, user.id, false), user.id, 'started')
    return { id }
  }
)

export const getAgreement = defineAction(
  { name: 'getAgreement', input: z.object({ id: Id }) },
  async ({ id }, { db, user }) => loadAgreement(db, id, user.id, user.role === 'admin')
)

export const listMyAgreements = defineAction(
  { name: 'listMyAgreements', input: z.object({}).optional() },
  async (_i, { db, user }) => {
    const { data, error } = await db
      .from('agreements')
      .select('id, status, created_at, signed_at, owner_id, tenant_id, terms, properties(title, locality, city)')
      .or(`owner_id.eq.${user.id},tenant_id.eq.${user.id}`)
      .order('created_at', { ascending: false })
      .limit(50)
    if (error) throw error
    const nm = await names(db, (data ?? []).flatMap((a) => [a.owner_id, a.tenant_id]))
    return (data ?? []).map((a) => {
      const prop = (Array.isArray(a.properties) ? a.properties[0] : a.properties) as { title: string; locality: string | null; city: string } | null
      const mine = a.owner_id === user.id ? 'owner' : 'tenant'
      return {
        id: a.id,
        status: a.status as AgreementStatus,
        title: prop?.title ?? 'Deleted listing',
        where: [prop?.locality, prop?.city].filter(Boolean).join(', '),
        role: mine as 'owner' | 'tenant',
        other: nm.get((mine === 'owner' ? a.tenant_id : a.owner_id) ?? '') ?? 'Member',
        rent: (a.terms as unknown as AgreementTerms).rent,
        created_at: a.created_at,
      }
    })
  }
)

export const updateAgreementTerms = defineAction(
  {
    name: 'updateAgreementTerms',
    input: z.object({ id: Id, terms: Terms }),
    rateLimit: (_i, { user }) => [{ key: `agreement:edit:${user!.id}`, max: 60, windowSeconds: HOUR }],
  },
  async ({ id, terms }, { db, user }) => {
    // Empty optional text fields are dropped so they never count as a change.
    const clean = Object.fromEntries(Object.entries(terms).filter(([, v]) => v !== undefined && v !== ''))
    const { data, error } = await db.rpc('update_agreement_terms', { p_agreement: id, p_terms: clean })
    if (error) throw error
    notifyOther(await loadAgreement(db, id, user.id, false), user.id, 'terms_changed')
    return { hash: data as unknown as string }
  }
)

export const acceptAgreementTerms = defineAction(
  { name: 'acceptAgreementTerms', input: z.object({ id: Id, hash: z.string().regex(/^[0-9a-f]{64}$/) }) },
  async ({ id, hash }, { db, user }) => {
    const { data, error } = await db.rpc('accept_agreement_terms', { p_agreement: id, p_hash: hash })
    if (error) throw error
    const status = data as unknown as string
    notifyOther(await loadAgreement(db, id, user.id, false), user.id, status === 'terms_locked' ? 'locked' : 'accepted')
    return { status }
  }
)

export const cancelAgreement = defineAction(
  { name: 'cancelAgreement', input: z.object({ id: Id, note: z.string().trim().max(300).optional() }) },
  async ({ id, note }, { db, user }) => {
    const { error } = await db.rpc('cancel_agreement', { p_agreement: id, p_note: note })
    if (error) throw error
    notifyOther(await loadAgreement(db, id, user.id, false), user.id, 'cancelled')
    return { cancelled: true }
  }
)

/** Either party, once the fee is settled: upload to the e-sign provider and invite both to sign. */
export const sendAgreementForSigning = defineAction(
  {
    name: 'sendAgreementForSigning',
    input: z.object({ id: Id }),
    rateLimit: (_i, { user }) => [{ key: `agreement:send:${user!.id}`, max: 10, windowSeconds: HOUR }],
  },
  async ({ id }, { db, user }) => {
    const view = await loadAgreement(db, id, user.id, false)
    if (view.myRole === 'admin') throw new ForbiddenError('Only the owner or the tenant can send it.')
    if (view.status !== 'ready') throw new ValidationError('It can be sent once the terms are agreed and the fee is paid.')
    const provider = esignProvider()
    if (!provider) throw new ValidationError('E-signing is being set up. We will let you know as soon as you can sign.')

    const admin = createAdminClient()
    const { data: emails } = await admin.from('users').select('id, email').in('id', [view.owner.id ?? '', view.tenant.id ?? ''])
    const emailOf = new Map((emails ?? []).map((u) => [u.id, u.email]))
    const sent = await provider.send({
      agreementId: id,
      title: `Leave and licence: ${view.property.title}`,
      documentUrl: `${siteUrl()}/agreement-document/${id}`,
      signers: [
        { role: 'owner', name: view.owner.name, email: emailOf.get(view.owner.id ?? '') ?? '' },
        { role: 'tenant', name: view.tenant.name, email: emailOf.get(view.tenant.id ?? '') ?? '' },
      ],
    })
    const { error } = await admin.rpc('esign_mark_sent', { p_agreement: id, p_provider: provider.name, p_document: sent.documentId })
    if (error) throw error
    notifyOther(view, user.id, 'sent')
    return { sent: true }
  }
)

/** The stand-in "sign" button (development and staging only). Real signatures arrive by the e-sign webhook. */
export const stubSignAgreement = defineAction(
  { name: 'stubSignAgreement', input: z.object({ id: Id }) },
  async ({ id }, { db, user }) => {
    if (!stubAllowed()) throw new ForbiddenError('Not available.')
    const view = await loadAgreement(db, id, user.id, false)
    if (view.myRole === 'admin' || view.status !== 'signing') throw new ValidationError('This agreement is not waiting for your signature.')
    const { data: a } = await db.from('agreements').select('esign_document_id').eq('id', id).maybeSingle()
    const { data, error } = await createAdminClient().rpc('esign_record_signature', {
      p_document: a?.esign_document_id ?? '', p_role: view.myRole, p_sign_ref: `stub:${user.id}`,
    })
    if (error) throw error
    const outcome = (data as { outcome: string }).outcome
    if (outcome === 'completed') notifyOther(view, user.id, 'signed')
    return { outcome }
  }
)

/** Admin: the fee was paid by UPI outside the gateway, or a launch offer. */
export const waiveAgreementFee = defineAction(
  { name: 'waiveAgreementFee', access: 'admin', input: z.object({ id: Id, note: z.string().trim().min(3).max(300) }) },
  async ({ id, note }, { db }) => {
    const { error } = await db.rpc('admin_waive_agreement_fee', { p_agreement: id, p_note: note })
    if (error) throw error
    return { waived: true }
  }
)

// ---------------------------------------------------------------------------
// After signing (migration 039): police registration, handover records, renewal.
// ---------------------------------------------------------------------------

export interface HandoverView {
  id: string
  kind: 'move_in' | 'move_out'
  readings: { electricity?: number; water?: number; gas?: number }
  notes: string | null
  photos: { path: string; url: string | null }[]
  writtenByMe: boolean
  confirmed: boolean
  confirmed_at: string | null
}

export const getAfterSigning = defineAction(
  { name: 'getAfterSigning', input: z.object({ id: Id }) },
  async ({ id }, { db, user }) => {
    const [{ data: police }, { data: reports }] = await Promise.all([
      db.from('police_registrations').select('status, reference, submitted_at, acknowledged_at').eq('agreement_id', id).maybeSingle(),
      db.from('handover_reports').select('id, kind, readings, notes, photos, created_by, confirmed_at').eq('agreement_id', id),
    ])
    const paths = (reports ?? []).flatMap((r) => r.photos)
    // Short-lived links, made with the member's own session: storage Row Level Security checks they are a party.
    const signed = paths.length ? (await db.storage.from('handover').createSignedUrls(paths, 600)).data ?? [] : []
    const urlOf = new Map(signed.map((s) => [s.path, s.signedUrl]))
    const handover: HandoverView[] = (reports ?? []).map((r) => ({
      id: r.id,
      kind: r.kind as HandoverView['kind'],
      readings: r.readings as HandoverView['readings'],
      notes: r.notes,
      photos: r.photos.map((p) => ({ path: p, url: urlOf.get(p) ?? null })),
      writtenByMe: r.created_by === user.id,
      confirmed: !!r.confirmed_at,
      confirmed_at: r.confirmed_at,
    }))
    return { police, handover }
  }
)

export const setPoliceStatus = defineAction(
  { name: 'setPoliceStatus', input: z.object({ id: Id, status: z.enum(['todo', 'submitted', 'acknowledged']), reference: z.string().trim().max(60).optional() }) },
  async ({ id, status, reference }, { db }) => {
    const { error } = await db.rpc('set_police_status', { p_agreement: id, p_status: status, p_reference: reference })
    if (error) throw error
    return { status }
  }
)

export const saveHandover = defineAction(
  {
    name: 'saveHandover',
    input: z.object({
      id: Id,
      kind: z.enum(['move_in', 'move_out']),
      readings: z.object({ electricity: z.number().min(0).max(1e9).optional(), water: z.number().min(0).max(1e9).optional(), gas: z.number().min(0).max(1e9).optional() }),
      notes: z.string().trim().max(3000).optional(),
      photos: z.array(z.string().max(120)).max(30),
    }),
    rateLimit: (_i, { user }) => [{ key: `handover:${user!.id}`, max: 60, windowSeconds: HOUR }],
  },
  async ({ id, kind, readings, notes, photos }, { db }) => {
    const clean = Object.fromEntries(Object.entries(readings).filter(([, v]) => typeof v === 'number'))
    const { data, error } = await db.rpc('save_handover_report', { p_agreement: id, p_kind: kind, p_readings: clean, p_notes: notes ?? '', p_photos: photos })
    if (error) throw error
    return { id: data as unknown as string }
  }
)

export const confirmHandover = defineAction(
  { name: 'confirmHandover', input: z.object({ reportId: Id }) },
  async ({ reportId }, { db }) => {
    const { error } = await db.rpc('confirm_handover_report', { p_report: reportId })
    if (error) throw error
    return { confirmed: true }
  }
)

export const renewAgreement = defineAction(
  { name: 'renewAgreement', input: z.object({ id: Id }), rateLimit: (_i, { user }) => [{ key: `agreement:renew:${user!.id}`, max: 10, windowSeconds: HOUR }] },
  async ({ id }, { db, user }) => {
    const { data, error } = await db.rpc('renew_agreement', { p_agreement: id })
    if (error) throw error
    const newId = data as unknown as string
    notifyOther(await loadAgreement(db, newId, user.id, false), user.id, 'started')
    return { id: newId }
  }
)
