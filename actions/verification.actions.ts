'use server'

// Verification (MASTER_PLAN.md step 5.1, migration 045).

import { z } from 'zod'
import { defineAction } from '@/lib/server/action'
import { createAdminClient } from '@/lib/supabase/admin'
import { kycStubAllowed } from '@/lib/kyc'
import { ForbiddenError, ValidationError } from '@/lib/errors'
import { Id } from '@/lib/validators/common'

export type VerificationKind = 'identity' | 'pan' | 'ownership' | 'broker'
export interface MyVerification { id: string; kind: VerificationKind; property_id: string | null; status: 'pending' | 'approved' | 'rejected' | 'expired'; doc_type: string | null; reason: string | null; masked_id_last4: string | null; created_at: string; documents: number }
export interface QueueItem { id: string; kind: VerificationKind; user_id: string; member_name: string | null; member_email: string; profile_name: string | null; verified_name: string | null; name_match: boolean | null; doc_type: string | null; property_id: string | null; property_title: string | null; documents: { id: string; name: string }[]; created_at: string }

export const getMyVerifications = defineAction(
  { name: 'getMyVerifications', input: z.object({}).optional() },
  async (_i, { db, user }) => {
    const [{ data, error }, { data: places }, { data: me }] = await Promise.all([
      db.from('verifications').select('id, kind, property_id, status, doc_type, reason, masked_id_last4, created_at, verification_documents(id)').eq('user_id', user.id).order('created_at', { ascending: false }),
      db.from('properties').select('id, title, locality').eq('owner_id', user.id).neq('status', 'deleted').eq('posted_kind', 'owner'),
      db.from('users').select('role').eq('id', user.id).maybeSingle(),
    ])
    if (error) throw error
    const checks: MyVerification[] = (data ?? []).map((v) => ({ ...v, kind: v.kind as VerificationKind, status: v.status as MyVerification['status'], documents: (v.verification_documents ?? []).length }))
    const role = String(me?.role ?? 'tenant')
    // PAN is asked of owners and brokers only (migration 049).
    return { checks, places: places ?? [], identityProvider: kycStubAllowed() ? 'stub' as const : null, panRequired: role === 'owner' || role === 'broker' }
  }
)

export const startDocumentCheck = defineAction(
  { name: 'startDocumentCheck', input: z.object({ kind: z.enum(['identity', 'pan', 'ownership', 'broker']), docType: z.enum(['property_tax', 'electricity_bill', 'index_copy', 'sale_deed', 'pan', 'gst', 'rera', 'aadhaar']), propertyId: Id.optional() }),
    rateLimit: (_i, { user }) => [{ key: `verify:start:${user!.id}`, max: 20, windowSeconds: 3600 }] },
  async ({ kind, docType, propertyId }, { db, user }) => {
    const { data, error } = await db.rpc('start_document_check', { p_kind: kind, p_doc_type: docType, p_property: propertyId })
    if (error) throw error
    return { id: data as unknown as string, userId: user.id }
  }
)

export const attachVerificationDocument = defineAction(
  { name: 'attachVerificationDocument', input: z.object({ verificationId: Id, path: z.string().max(200) }) },
  async ({ verificationId, path }, { db }) => {
    const { error } = await db.rpc('attach_verification_document', { p_verification: verificationId, p_path: path })
    if (error) throw error
    return { attached: true }
  }
)

/** The stand-in identity check (development and staging). The real one returns from DigiLocker through a webhook. */
export const stubIdentityCheck = defineAction(
  { name: 'stubIdentityCheck',
    input: z.object({ kind: z.enum(['identity', 'pan']).default('identity'), name: z.string().trim().min(2).max(120), last4: z.string().trim().toUpperCase() })
      .superRefine((v, ctx) => {
        const ok = v.kind === 'pan' ? /^[0-9]{3}[A-Z]$/.test(v.last4) : /^[0-9]{4}$/.test(v.last4)
        if (!ok) ctx.addIssue({ code: 'custom', path: ['last4'], message: v.kind === 'pan' ? 'Enter the last 4 characters of your PAN, like 234F' : 'Enter the last 4 digits' })
      }),
    rateLimit: (_i, { user }) => [{ key: `verify:id:${user!.id}`, max: 10, windowSeconds: 3600 }] },
  async ({ kind, name, last4 }, { db, user }) => {
    if (!kycStubAllowed()) throw new ForbiddenError('Not available.')
    if (kind === 'pan') {
      const { data: me } = await db.from('users').select('role').eq('id', user.id).maybeSingle()
      if (!['owner', 'broker'].includes(String(me?.role))) throw new ValidationError('PAN is checked for owners and brokers only.')
    }
    const { data, error } = await createAdminClient().rpc('record_identity_result', { p_user: user.id, p_provider: 'stub', p_ref: `stub:${Date.now()}`, p_name: name, p_last4: last4, p_kind: kind })
    if (error) throw error
    return data as unknown as { status: 'approved' | 'pending'; name_match: boolean }
  }
)

// ---------------------------------------------------------------------------
// Staff
// ---------------------------------------------------------------------------

export const staffVerificationQueue = defineAction(
  { name: 'staffVerificationQueue', access: 'staff', input: z.object({}).optional() },
  async (_i, { db }) => {
    const { data, error } = await db.rpc('staff_verification_queue')
    if (error) throw error
    return (data ?? []) as unknown as QueueItem[]
  }
)

/** Logs the opening, then returns a 60-second link. */
export const staffOpenDocument = defineAction(
  { name: 'staffOpenDocument', access: 'staff', input: z.object({ documentId: Id }), rateLimit: (_i, { user }) => [{ key: `verify:open:${user!.id}`, max: 120, windowSeconds: 3600 }] },
  async ({ documentId }, { db }) => {
    const { data: path, error } = await db.rpc('staff_open_verification_document', { p_document: documentId })
    if (error) throw error
    const { data, error: e2 } = await createAdminClient().storage.from('documents').createSignedUrl(path as unknown as string, 60)
    if (e2 || !data) throw new ValidationError('The file could not be opened.')
    return { url: data.signedUrl }
  }
)

export const staffDecideVerification = defineAction(
  { name: 'staffDecideVerification', access: 'staff', input: z.object({ id: Id, approve: z.boolean(), reason: z.string().trim().max(300).optional() }) },
  async ({ id, approve, reason }, { db }) => {
    const { error } = await db.rpc('staff_decide_verification', { p_verification: id, p_approve: approve, p_reason: reason ?? '' })
    if (error) throw error
    return { approved: approve }
  }
)
