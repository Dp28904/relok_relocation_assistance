// lib/listing-freshness.ts
// Where a listing is in its 30-day "is it still available?" cycle. Mirrors the SQL function
// run_listing_freshness (migration 024): the same two numbers, so the screen and the daily job agree.

export const EXPIRE_DAYS = 30
export const REMIND_DAYS = 7

export type Freshness =
  | { state: 'live'; daysLeft: number; expiringSoon: boolean }
  | { state: 'unpaid' } // paid listings: waiting for its payment (a second listing, or the period ended)
  | { state: 'paused' } // paused by the owner by hand
  | { state: 'rented' }
  | { state: 'expired' } // paused automatically because it was not confirmed in time

const DAY = 24 * 60 * 60 * 1000

export function freshnessOf(
  l: { status: string; filledAt?: string | null; autoPausedAt?: string | null; lastConfirmedAt?: string | null; needsPayment?: boolean },
  now: Date = new Date()
): Freshness {
  if (l.status !== 'active') {
    if (l.needsPayment) return { state: 'unpaid' }
    if (l.filledAt) return { state: 'rented' }
    if (l.autoPausedAt) return { state: 'expired' }
    return { state: 'paused' }
  }
  const confirmed = l.lastConfirmedAt ? new Date(l.lastConfirmedAt).getTime() : now.getTime()
  const age = Math.max(0, Math.floor((now.getTime() - confirmed) / DAY))
  const daysLeft = Math.max(0, EXPIRE_DAYS - age)
  return { state: 'live', daysLeft, expiringSoon: daysLeft <= REMIND_DAYS }
}
