// lib/server/notify.ts
// "Email this member", for server actions. It never throws and never blocks the action that
// triggered it: a failed email must not undo a confirmation or a moderation decision.
import 'server-only'
import { after } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendEmail, type Email } from '@/lib/email'

/**
 * Looks up the member's address and preference, builds the email and sends it.
 * Skipped when the account is suspended or has no real address, or when the member switched
 * "updates" emails off (unless `force`, for account decisions they need to see).
 * Returns true when the provider accepted the message.
 */
export async function emailMember(userId: string, build: (to: string) => Email, opts: { force?: boolean } = {}): Promise<boolean> {
  try {
    const db = createAdminClient()
    const [{ data: user }, { data: settings }] = await Promise.all([
      db.from('users').select('email, is_active').eq('id', userId).maybeSingle(),
      db.from('notification_settings').select('email_updates').eq('user_id', userId).maybeSingle(),
    ])
    if (!user || user.email.endsWith('@users.noemail')) return false
    if (!opts.force && (!user.is_active || settings?.email_updates === false)) return false
    return await sendEmail(build(user.email))
  } catch (err) {
    console.error('[notify] could not email member:', err instanceof Error ? err.message : err)
    return false
  }
}

/** Same, but runs after the response has been sent, so the person never waits for the mail provider. */
export function emailMemberAfter(userId: string, build: (to: string) => Email, opts: { force?: boolean } = {}): void {
  after(() => emailMember(userId, build, opts))
}
