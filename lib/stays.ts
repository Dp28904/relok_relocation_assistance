// lib/stays.ts
// Furnished monthly stays (migration 036): labels shared by the owner's form, the cards and the listing page.

export const STAY_INCLUDES = [
  { key: 'electricity', label: 'Electricity' },
  { key: 'water', label: 'Water' },
  { key: 'wifi', label: 'Wi-Fi' },
  { key: 'maintenance', label: 'Maintenance' },
  { key: 'housekeeping', label: 'Housekeeping' },
  { key: 'meals', label: 'Meals' },
  { key: 'laundry', label: 'Laundry' },
  { key: 'parking', label: 'Parking' },
] as const
export type StayInclude = (typeof STAY_INCLUDES)[number]['key']
export const STAY_INCLUDE_KEYS = STAY_INCLUDES.map((i) => i.key) as [StayInclude, ...StayInclude[]]

export const HOUSEKEEPING = [
  { key: 'none', label: 'Not included' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'twice_weekly', label: 'Twice a week' },
  { key: 'daily', label: 'Daily' },
] as const
export type Housekeeping = (typeof HOUSEKEEPING)[number]['key']

export interface StayTerms {
  furnished_level: 'full' | 'semi'
  monthly_price: number
  includes: StayInclude[]
  wifi_mbps: number | null
  power_backup: boolean
  housekeeping: Housekeeping
  kitchen: boolean
  min_months: number
  max_months: number | null
  gst_invoice: boolean
  foreign_guests_ok: boolean
}

/** "1 month minimum", "3 to 6 months". */
export function stayLength(t: Pick<StayTerms, 'min_months' | 'max_months'>): string {
  if (t.max_months && t.max_months !== t.min_months) return `${t.min_months} to ${t.max_months} months`
  if (t.max_months) return `${t.max_months} ${t.max_months === 1 ? 'month' : 'months'}`
  return `${t.min_months} ${t.min_months === 1 ? 'month' : 'months'} minimum`
}
