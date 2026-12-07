// lib/movein.ts
// Move-in services (migration 042): categories and labels shared by /move-in and Admin → Services.

export const SERVICE_CATEGORIES = [
  { key: 'movers', label: 'Packers and movers', hint: 'Local and intercity moves' },
  { key: 'furniture', label: 'Furniture on rent', hint: 'Beds, sofas, appliances by the month' },
  { key: 'cleaning', label: 'Deep cleaning', hint: 'Before you move in or out' },
  { key: 'airport_pickup', label: 'Airport pickup', hint: 'Ahmedabad airport to your door' },
  { key: 'broadband', label: 'Wi-Fi connection', hint: 'Fibre installed in your first week' },
  { key: 'painting', label: 'Painting and repairs', hint: 'Touch-ups and small fixes' },
  { key: 'driver', label: 'Driver', hint: 'Daily or for the first weeks' },
  { key: 'interpreter', label: 'Interpreter', hint: 'Gujarati, Hindi, Mandarin, Japanese, Korean' },
] as const

export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number]['key']
export const SERVICE_KEYS = SERVICE_CATEGORIES.map((c) => c.key) as [ServiceCategory, ...ServiceCategory[]]
export const categoryLabel = (k: string) => SERVICE_CATEGORIES.find((c) => c.key === k)?.label ?? k

export type BookingStatus = 'requested' | 'confirmed' | 'completed' | 'cancelled'
export const BOOKING_LABEL: Record<BookingStatus, string> = { requested: 'Requested', confirmed: 'Confirmed', completed: 'Done', cancelled: 'Cancelled' }
