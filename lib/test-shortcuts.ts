// lib/test-shortcuts.ts
// One rule for every test shortcut: PHONE_TEST_MODE (code 123456), ESIGN_PROVIDER=stub, KYC_PROVIDER=stub and
// SMS_PROVIDER=log. Each one would let a real user skip a real check (a fake signature, a fake ID check, any mobile
// number "verified"), so a production server must refuse them even when the variable is set by mistake.
//
// Checking only VERCEL_ENV left self-hosting (the Dockerfile, where VERCEL_ENV is not set) unprotected. Allowed:
//   * development and tests (NODE_ENV is not "production")
//   * a Vercel Preview deployment (it uses the staging database, MASTER_PLAN.md §4.1)
//   * a production build running locally on http(s)://localhost for the e2e suite (a real deployment never uses
//     localhost as its site URL)
// Never on the Vercel production deployment.

export function testShortcutsAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.VERCEL_ENV === 'production') return false
  if (env.NODE_ENV !== 'production') return true
  if (env.VERCEL_ENV === 'preview') return true
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(env.NEXT_PUBLIC_SITE_URL ?? '')
}
