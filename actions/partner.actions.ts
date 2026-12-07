'use server'

// Brokers (MASTER_PLAN.md step 5.2, migration 046).

import { z } from 'zod'
import { defineAction } from '@/lib/server/action'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendOwnerConsent, smsReady } from '@/lib/notify/sms'
import { siteUrl } from '@/lib/email'
import { key } from '@/lib/security/rate-limit'
import { ValidationError } from '@/lib/errors'
import { Id } from '@/lib/validators/common'

const Token = z.string().regex(/^[0-9a-f]{64}$/)

export interface PartnerListing {
  id: string; title: string; locality: string | null; city: string; status: string; monthly_rent: number
  consent: { owner_name: string; brokerage_months: number; status: string; confirmed_at: string | null; otp_sent_count: number } | null
}

export const getPartnerHome = defineAction(
  { name: 'getPartnerHome', input: z.object({}).optional() },
  async (_i, { db, user }) => {
    const [{ data: listings }, { data: reps }, { data: verified }] = await Promise.all([
      db.from('properties').select('id, title, locality, city, status, monthly_rent').eq('owner_id', user.id).neq('status', 'deleted').order('created_at', { ascending: false }),
      db.from('listing_representations').select('property_id, owner_name, brokerage_months, status, confirmed_at, otp_sent_count').eq('broker_id', user.id),
      db.rpc('is_verified', { p_user: user.id, p_kind: 'broker' }),
    ])
    const repOf = new Map((reps ?? []).map((r) => [r.property_id, r]))
    return {
      verified: verified === true,
      smsReady: smsReady(),
      listings: (listings ?? []).map((l) => ({ ...l, consent: repOf.get(l.id) ?? null })) as PartnerListing[],
    }
  }
)

export const requestOwnerConsent = defineAction(
  {
    name: 'requestOwnerConsent',
    input: z.object({ propertyId: Id, ownerName: z.string().trim().min(2).max(100), ownerPhone: z.string().trim().min(10).max(16), brokerageMonths: z.number().min(0).max(2) }),
    rateLimit: (_i, { user }) => [{ key: `consent:request:${user!.id}`, max: 20, windowSeconds: 3600 }],
  },
  async ({ propertyId, ownerName, ownerPhone, brokerageMonths }, { db, user }) => {
    if (!smsReady()) throw new ValidationError('Text messages to owners are being set up. Please try again later.')
    const { data, error } = await db.rpc('request_owner_consent', { p_property: propertyId, p_owner_name: ownerName, p_owner_phone: ownerPhone, p_brokerage_months: brokerageMonths })
    if (error) throw error
    const r = data as unknown as { token: string; code: string; phone: string }
    const { data: me } = await db.from('profiles').select('full_name').eq('user_id', user.id).maybeSingle()
    // The link and code go to the OWNER's phone only; the broker never receives them.
    await sendOwnerConsent({ phone: r.phone, ownerName, broker: me?.full_name ?? 'A broker', link: `${siteUrl()}/consent/${r.token}`, code: r.code })
    return { sent: true }
  }
)

// ---------------------------------------------------------------------------
// The owner's consent page: public (no account), rate limited per network and per link.
// ---------------------------------------------------------------------------

export interface ConsentPreview { status: 'pending' | 'confirmed' | 'declined' | 'revoked'; owner_name: string; brokerage_months: number; broker: string; broker_verified: boolean; title: string; locality: string | null; city: string; rent: number; phone_hint: string }

export const previewConsent = defineAction(
  { name: 'previewConsent', access: 'public', input: z.object({ token: Token }),
    rateLimit: (_i, { ip }) => [{ key: `consent:view:${ip}`, max: 60, windowSeconds: 3600 }] },
  async ({ token }) => {
    const { data, error } = await createAdminClient().rpc('consent_preview', { p_token: token })
    if (error) throw error
    return (data ?? null) as unknown as ConsentPreview | null
  }
)

export const decideConsent = defineAction(
  { name: 'decideConsent', access: 'public', input: z.object({ token: Token, code: z.string().trim().max(6).optional(), decision: z.enum(['approve', 'decline', 'revoke']) }),
    rateLimit: ({ token }, { ip }) => [
      { key: `consent:decide:${ip}`, max: 20, windowSeconds: 3600 },
      { key: key('consent:token', token), max: 10, windowSeconds: 3600 },
    ] },
  async ({ token, code, decision }) => {
    const { data, error } = await createAdminClient().rpc('consent_decide', { p_token: token, p_code: code ?? '', p_decision: decision })
    if (error) throw error
    const outcome = data as unknown as 'approved' | 'declined' | 'revoked' | 'wrong_code'
    if (outcome === 'wrong_code') throw new ValidationError('That code is not right. Check the text message and try again.')
    return { outcome }
  }
)
