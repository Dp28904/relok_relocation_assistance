// lib/server/staff.ts
// Shared by the staff actions (admins and moderators).
import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { invalidateViewer } from '@/lib/viewer'
import type { Db } from '@/lib/server/action'
import type { AuthUser } from '@/lib/auth'

/**
 * Admins read and write through their own session, so Row Level Security (and the database's
 * two-step-verification rule) still apply. Moderators have no table rights of their own, on
 * purpose: their actions run through the service client AFTER defineAction has checked that they
 * are staff and have passed two-step verification. A moderator holding the public API key can
 * therefore reach nothing directly.
 */
export function staffDb(db: Db, user: AuthUser) {
  return user.role === 'admin' ? db : createAdminClient()
}

/**
 * Suspends or restores an account: the flag the app checks, plus a Supabase Auth ban so the person
 * cannot sign in again and their refresh tokens stop working. Used by the Members tab and by appeals.
 */
export async function applySuspension(userId: string, suspended: boolean) {
  const admin = createAdminClient()
  const { error: dbError } = await admin.from('users').update({ is_active: !suspended }).eq('id', userId)
  if (dbError) throw dbError
  const { error: authError } = await admin.auth.admin.updateUserById(userId, {
    ban_duration: suspended ? '876000h' : 'none', // ~100 years, or lift the ban
  })
  if (authError) throw authError
  invalidateViewer(userId) // the shell of that member's open tabs must notice
}
