import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

/**
 * Ends the current session and returns to the login page.
 * Used by the app shell when an account turns out to be suspended
 * (server components can't clear cookies themselves).
 * Signing someone out is harmless, so a GET is acceptable here.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const base = process.env.NEXT_PUBLIC_SITE_URL || origin
  const supabase = await createClient()
  await supabase.auth.signOut({ scope: 'local' })

  const reason = searchParams.get('reason') === 'suspended' ? '?error=suspended' : ''
  return NextResponse.redirect(`${base}/login${reason}`)
}
