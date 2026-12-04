// lib/staff-mfa.ts
// Whether admins and moderators must complete two-step verification (a TOTP code from an
// authenticator app) before the admin area opens.
//
//   REQUIRE_STAFF_MFA=on   required
//   anything else / unset  not required
//
// TEMPORARILY OFF BY DEFAULT (pre-launch, Dec 2026): the owner asked for admin sign-in without the
// authenticator step for now. Before real users arrive, turn it back on in BOTH places:
//   1. REQUIRE_STAFF_MFA=on in the host's environment (Vercel → Settings → Environment Variables)
//   2. update private.app_settings set value = 'on' where key = 'require_staff_mfa';
// The database switch guards the admin SQL functions against direct API calls; it is off as well.

export function staffMfaRequired(): boolean {
  return process.env.REQUIRE_STAFF_MFA?.toLowerCase() === 'on'
}
