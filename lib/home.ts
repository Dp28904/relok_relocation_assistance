// lib/home.ts
// Where each kind of member lands after signing in, and where "home" is for them.
// An owner has no use for the marketplace's Explore and Matches (they list places, they do not
// look for one), so their home is My places. Brokers list places too, so they land there as well. Admins land on the admin area, everyone else on Explore.

export type HomeRole = 'tenant' | 'owner' | 'broker' | 'admin'

export function homeFor(role?: string | null): '/admin' | '/places' | '/home' {
  if (role === 'admin') return '/admin'
  if (role === 'owner' || role === 'broker') return '/places'
  return '/home'
}
