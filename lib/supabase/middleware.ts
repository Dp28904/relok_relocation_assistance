import { SESSION_COOKIE_OPTIONS } from './cookie-options'
import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { homeFor } from '@/lib/home'

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookieOptions: SESSION_COOKIE_OPTIONS,
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // IMPORTANT: Avoid writing any logic between createServerClient and the auth
  // check below. A simple mistake could make it very hard to debug issues with
  // users being randomly logged out.
  //
  // getClaims() verifies the JWT locally (asymmetric signing keys) instead of
  // calling the Auth server on every request like getUser() did. It still
  // refreshes an expired session and writes the new cookies.
  const { data } = await supabase.auth.getClaims()
  const claims = data?.claims
  const user = claims?.sub ? { id: claims.sub } : null

  const path = request.nextUrl.pathname

  // Pages anyone may open. Everything else requires a session (default deny).
  const isPublicRoute =
    PUBLIC_PATHS.has(path) ||
    path.startsWith('/auth/') ||
    path.startsWith('/consent/') || // an owner approving a broker listing may have no account (migration 046)
    path.startsWith('/api/health') ||
    path.startsWith('/api/webhooks/') || // authenticated by a shared secret, not a session
    path.startsWith('/api/cron/') // the same, for scheduled jobs

  // Redirects must carry the cookies getClaims() may have just refreshed;
  // a bare NextResponse.redirect() drops them and signs the user out.
  const redirectTo = (pathname: string, error?: string) => {
    const url = request.nextUrl.clone()
    url.pathname = pathname
    url.search = error ? `?error=${error}` : ''
    const res = NextResponse.redirect(url)
    supabaseResponse.cookies.getAll().forEach((c) => res.cookies.set(c))
    return res
  }

  if (!user) {
    if (isPublicRoute) return supabaseResponse
    const res = redirectTo('/login')
    // Remember where they were going so sign-in can bring them back (GET pages only).
    if (request.method === 'GET' && path !== '/' && !path.startsWith('/api/')) {
      const loc = new URL(res.headers.get('location')!)
      loc.searchParams.set('next', path + request.nextUrl.search)
      res.headers.set('location', loc.toString())
    }
    return res
  }

  // Suspended account (users.is_active = false, via the access-token hook):
  // end the session on this device and explain why.
  if (claims?.user_active === false) {
    await supabase.auth.signOut({ scope: 'local' })
    return path === '/login' ? supabaseResponse : redirectTo('/login', 'suspended')
  }

  // Fast path for /admin when the role is in the token. The page and every
  // admin action still check again on the server.
  // Admins and moderators only. (A token from before the moderator flag existed has no user_mod; the page decides then.)
  if (path.startsWith('/admin') && claims?.user_role && claims.user_role !== 'admin' && claims.user_mod === false) {
    return redirectTo('/home')
  }

  // Already signed in: the landing page and the sign-in pages have nothing for them.
  // Send them to their own home (admins to the dashboard, everyone else to Explore).
  if (SIGNED_OUT_ONLY_PATHS.has(path) || path === '/') {
    // The role is in the token when the access-token hook is on; otherwise read it (one row, own record).
    let role = claims?.user_role as string | undefined
    if (!role) {
      const { data: account } = await supabase.from('users').select('role').eq('id', user.id).maybeSingle()
      role = account?.role
    }
    return redirectTo(homeFor(role))
  }

  return supabaseResponse
}

const PUBLIC_PATHS = new Set(['/', '/login', '/signup', '/welcome', '/forgot-password', '/reset-password', '/offline', '/terms', '/privacy', '/contact', '/safety', '/help', '/appeal'])
/** Pages for signed-out visitors only. (/reset-password is not here: the reset link signs the person in first.) */
const SIGNED_OUT_ONLY_PATHS = new Set(['/login', '/signup', '/welcome', '/forgot-password'])
