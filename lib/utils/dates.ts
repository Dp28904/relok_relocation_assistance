// lib/utils/dates.ts — dependency-free, safe to import in client components.

/** Today's date in India as YYYY-MM-DD (listings are India-only). */
export function todayInIndia(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
}

const INDIA_OFFSET_MS = 5.5 * 3_600_000 // India has no daylight saving

/** India clock time as "2026-12-12T17:30" (the value of a datetime-local input), rounded up to the next half hour. */
export function indiaSlot(at: number): string {
  const d = new Date(at + INDIA_OFFSET_MS)
  d.setUTCMinutes(d.getUTCMinutes() < 30 ? 30 : 60, 0, 0)
  return d.toISOString().slice(0, 16)
}

/** Reads a datetime-local value as India time, whatever time zone the browser is in. */
export const indiaSlotToIso = (slot: string) => new Date(`${slot.slice(0, 16)}:00+05:30`).toISOString()

/** Whole days between two moments by the calendar in India (0 = the same day there). */
export const indiaDaysBetween = (from: number, to: number) =>
  Math.floor((to + INDIA_OFFSET_MS) / 86_400_000) - Math.floor((from + INDIA_OFFSET_MS) / 86_400_000)
