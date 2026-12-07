// lib/visits.ts
// Visits (migration 037): the shape /visits shows, and date formatting in India time.

export type VisitStatus = 'requested' | 'confirmed' | 'declined' | 'cancelled' | 'done' | 'no_show'

export interface MyVisit {
  id: string
  role: 'tenant' | 'host'
  property_id: string
  title: string
  locality: string | null
  city: string
  kind: 'in_person' | 'video'
  proposed_times: string[]
  starts_at: string | null
  status: VisitStatus
  tenant_note: string | null
  host_note: string | null
  video_link: string | null
  other_name: string
  other_user_id: string
  created_at: string
}

export const VISIT_STATUS_LABEL: Record<VisitStatus, string> = {
  requested: 'Waiting for a reply',
  confirmed: 'Confirmed',
  declined: 'Declined',
  cancelled: 'Cancelled',
  done: 'Done',
  no_show: 'Did not happen',
}

/** "Sat 13 Dec, 5:30 pm" in India time. */
export const visitTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })
