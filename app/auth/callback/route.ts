import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { SafePath } from '@/lib/validators/common'
import { homeFor } from '@/lib/home'

/**
 * Landing point for OAuth sign-in, email confirmation and password-reset links.
 *
 * 1. Exchange the one-time code for a session cookie (Supabase Auth).
 * 2. One query for suspension + onboarding state. Suspended accounts are
 *    signed straight back out. (users + profiles rows are created by the
 *    on_auth_user_created trigger, migration 013.)
 * 3. Redirect to `next` (validated same-site path), onboarding, or /home.
 *
 * The redirect host comes from NEXT_PUBLIC_SITE_URL, never from the
 * spoofable x-forwarded-host header.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const base = process.env.NEXT_PUBLIC_SITE_URL || origin

  const code = searchParams.get('code')
  const nextParam = searchParams.get('next')
  const next = nextParam && SafePath.safeParse(nextParam).success ? nextParam : null

  // Provider-side failure, e.g. the user pressed "Cancel" on Google.
  const providerError = searchParams.get('error_description') || searchParams.get('error')
  if (!code) {
    const reason = providerError ? 'provider-cancelled' : 'missing-code'
    return NextResponse.redirect(`${base}/login?error=${reason}`)
  }

  const supabase = await createClient()
  const { data, error } = await supabase.auth.exchangeCodeForSession(code)

  if (error || !data?.user) {
    console.error('[auth/callback] code exchange failed:', error?.message)
    // Expired or already-used link (e.g. opened twice, or in another browser).
    return NextResponse.redirect(`${base}/login?error=link-expired`)
  }

  // Suspended accounts must not get a session, whatever the sign-in method.
  const { data: account } = await supabase
    .from('users')
    .select('is_active, role, profiles(onboarded_at)')
    .eq('id', data.user.id)
    .maybeSingle()

  if (account?.is_active === false) {
    await supabase.auth.signOut({ scope: 'local' })
    return NextResponse.redirect(`${base}/login?error=suspended`)
  }

  if (next) {
    return NextResponse.redirect(`${base}${next}`)
  }

  const profile = Array.isArray(account?.profiles) ? account.profiles[0] : account?.profiles
  const destination =
    account?.role === 'tenant' && !profile?.onboarded_at ? '/onboarding' : homeFor(account?.role)
  return NextResponse.redirect(`${base}${destination}`)
}
