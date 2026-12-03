// lib/staff-mfa.ts
// Whether admins and moderators must complete two-step verification (a TOTP code from an
// authenticator app) before the admin area opens.
//
//   REQUIRE_STAFF_MFA=on   always required
//   REQUIRE_STAFF_MFA=off  never required (local development with the demo accounts)
//   unset                  required in production, off elsewhere
//
// The database has its own switch (private.app_settings 'require_staff_mfa', default ON) that
// guards the admin SQL functions against direct API calls. Production must leave both on.

export function staffMfaRequired(): boolean {
  const setting = process.env.REQUIRE_STAFF_MFA?.toLowerCase()
  if (setting === 'on') return true
  if (setting === 'off') return false
  return process.env.NODE_ENV === 'production'
}
