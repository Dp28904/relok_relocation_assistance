// lib/utils/dates.ts — dependency-free, safe to import in client components.

/** Today's date in India as YYYY-MM-DD (listings are India-only). */
export function todayInIndia(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
}
