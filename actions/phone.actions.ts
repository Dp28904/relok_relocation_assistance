'use server'

// Verifying a member's mobile number. Required before the app opens (app/(app)/layout.tsx and defineAction).
//
// The code is sent and checked by Supabase Auth (Authentication → Providers → Phone, with an SMS provider such
// as Twilio, Vonage or Textlocal). Supabase writes the number to the account only once the code matches, and
// migration 027 copies it to public.users. Changing the number later works the same way.
//
// PHONE_TEST_MODE=on (development and the e2e suite only; ignored on Vercel production) sends no SMS and accepts
// the code 123456, then sets the number through the admin API.

import { z } from 'zod'
import { defineAction } from '@/lib/server/action'
import { createAdminClient } from '@/lib/supabase/admin'
import { invalidateViewer } from '@/lib/viewer'
import { ValidationError } from '@/lib/errors'
import { isOtp, normalizeIndianMobile } from '@/lib/phone'
import { testShortcutsAllowed } from '@/lib/test-shortcuts'

const MIN = 60
const TEST_CODE = '123456'

const testMode = () => process.env.PHONE_TEST_MODE === 'on' && testShortcutsAllowed()

/** Supabase Auth's wording → something a member can act on. */
function friendly(message: string): string {
  if (/already.*(registered|exists|in use)|phone_exists|unique/i.test(message)) return 'This number is already linked to another Relok account.'
  if (/provider.*(disabled|not enabled)|unsupported phone provider|sms.*(not|disabled)/i.test(message)) {
    console.warn('[phone] SMS is not set up in Supabase (Authentication → Providers → Phone):', message)
    return 'We cannot send codes right now. Please try again later.'
  }
  if (/expired|invalid|token/i.test(message)) return 'That code is wrong or has expired. Check it, or send a new one.'
  if (/rate|too many|security purposes/i.test(message)) return 'Too many codes asked for. Please wait a minute and try again.'
  return 'Something went wrong. Please try again.'
}

const PhoneInput = z.object({ phone: z.string().trim().min(10).max(20) })

/** Sends a 6-digit code to the number. */
export const sendPhoneCode = defineAction(
  {
    name: 'sendPhoneCode',
    phone: 'optional',
    input: PhoneInput,
    rateLimit: (_i, { user, ip }) => [
      { key: `phone-send:user:${user!.id}`, max: 4, windowSeconds: 10 * MIN, message: 'Too many codes asked for. Try again in {minutes} minute(s).' },
      { key: `phone-send:ip:${ip}`, max: 15, windowSeconds: 60 * MIN, message: 'Too many codes asked for. Try again in {minutes} minute(s).' },
    ],
  },
  async ({ phone }, { db, user }) => {
    const number = normalizeIndianMobile(phone)
    if (!number) throw new ValidationError('Enter a 10-digit Indian mobile number, for example 98765 43210.')
    if (user.phone === number) throw new ValidationError('This number is already verified on your account.')

    if (testMode()) {
      const { data } = await createAdminClient().from('users').select('id').eq('phone', number).neq('id', user.id).maybeSingle()
      if (data) throw new ValidationError('This number is already linked to another Relok account.')
      return { phone: number, test: true }
    }

    const { error } = await db.auth.updateUser({ phone: number })
    if (error) throw new ValidationError(friendly(error.message))
    return { phone: number, test: false }
  }
)

/** Checks the code. On success the number is on the account and the session carries it. */
export const verifyPhoneCode = defineAction(
  {
    name: 'verifyPhoneCode',
    phone: 'optional',
    input: PhoneInput.extend({ code: z.string().trim().max(10) }),
    rateLimit: (_i, { user }) => [
      { key: `phone-verify:${user!.id}`, max: 6, windowSeconds: 10 * MIN, message: 'Too many wrong codes. Try again in {minutes} minute(s), or send a new code.' },
    ],
  },
  async ({ phone, code }, { db, user }) => {
    const number = normalizeIndianMobile(phone)
    const token = code.replace(/\s/g, '')
    if (!number) throw new ValidationError('Enter a 10-digit Indian mobile number.')
    if (!isOtp(token)) throw new ValidationError('Enter the 6-digit code from the SMS.')

    if (testMode()) {
      if (token !== TEST_CODE) throw new ValidationError('That code is wrong or has expired. Check it, or send a new one.')
      const { error } = await createAdminClient().auth.admin.updateUserById(user.id, { phone: number, phone_confirm: true })
      if (error) throw new ValidationError(friendly(error.message))
      // The token in the cookie still has no number; refresh it so the gate opens straight away.
      const { error: refreshError } = await db.auth.refreshSession()
      if (refreshError) throw new ValidationError('Your number is verified. Please sign in again.')
    } else {
      const { error } = await db.auth.verifyOtp({ phone: number, token, type: 'phone_change' })
      if (error) throw new ValidationError(friendly(error.message))
    }

    invalidateViewer(user.id)
    return { phone: number }
  }
)
