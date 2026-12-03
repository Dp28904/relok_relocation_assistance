// lib/supabase/cookie-options.ts
// One cookie policy for the browser, server and middleware Supabase clients.
//
// - secure: sent over HTTPS only in production (the @supabase/ssr default is unset).
// - sameSite 'lax': not sent on cross-site POSTs (CSRF), but still sent on
//   the top-level redirect back from Google/Facebook.
// - maxAge 30 days instead of the library default of 400: a stolen or
//   forgotten device stops being signed in after a month of inactivity.
// httpOnly stays false: the browser Supabase client must read the session
// (realtime chat, direct uploads). The Content-Security-Policy in
// next.config.ts limits what injected script could do with it.
export const SESSION_COOKIE_OPTIONS = {
  path: '/',
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  maxAge: 60 * 60 * 24 * 30,
}
