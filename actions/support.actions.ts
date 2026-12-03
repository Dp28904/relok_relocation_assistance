'use server'

import { z } from 'zod'
import { defineAction } from '@/lib/server/action'
import { createAdminClient } from '@/lib/supabase/admin'
import { key } from '@/lib/security/rate-limit'
import { FreeText } from '@/lib/validators/common'

/**
 * A suspended person asks for a review. They are signed out and cannot sign in, so this is public;
 * it is protected instead by limits per address and per email, and it answers the same way whether
 * or not the email belongs to a suspended account (so it cannot be used to find out who is registered).
 * Only an account that really is suspended gets an appeal recorded, and only one can be open at a time.
 */
export const submitAppeal = defineAction(
  {
    name: 'submitAppeal',
    access: 'public',
    input: z.object({
      email: z.string().trim().toLowerCase().email('Enter the email you signed up with').max(254),
      message: FreeText(1500).pipe(z.string().min(10, 'Please tell us a little more (at least 10 characters)')),
    }),
    rateLimit: ({ email }, { ip }) => [
      { key: `appeal:ip:${ip}`, max: 5, windowSeconds: 3600, message: 'Too many requests from your network. Please try again later.' },
      { key: key('appeal:email', email), max: 3, windowSeconds: 24 * 3600, message: 'You have already sent a few requests today. Please wait for our reply.' },
    ],
  },
  async ({ email, message }) => {
    const admin = createAdminClient()
    const { data: account } = await admin
      .from('users')
      .select('id, is_active')
      .ilike('email', email.replace(/[\\%_]/g, '\\$&')) // case-insensitive, and _ or % in an address match literally
      .maybeSingle()
    if (account && !account.is_active) {
      const { error } = await admin.from('appeals').insert({ user_id: account.id, message })
      // 23505: an appeal is already waiting. Fine: it stays the one being reviewed.
      if (error && error.code !== '23505') throw error
    }
    return { received: true }
  }
)

/** Feedback from a signed-in member: something broken, an idea, or anything else. Staff read it in the admin Inbox. */
export const sendFeedback = defineAction(
  {
    name: 'sendFeedback',
    input: z.object({
      category: z.enum(['problem', 'idea', 'other']),
      message: FreeText(2000).pipe(z.string().min(5, 'Please write a few words')),
      page: z.string().max(200).optional(),
    }),
    rateLimit: (_i, { user }) => [{ key: `feedback:${user!.id}`, max: 10, windowSeconds: 3600 }],
  },
  async ({ category, message, page }, { db, user }) => {
    // Row Level Security accepts only your own id, and only while your account is active.
    const { error } = await db.from('feedback').insert({ user_id: user.id, category, message, page: page?.startsWith('/') ? page : null })
    if (error) throw error
    return null
  }
)
