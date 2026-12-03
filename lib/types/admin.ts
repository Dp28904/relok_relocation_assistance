// Shapes returned by the admin analytics functions (migration 022).
// Member "kind" is decided by behaviour, not by users.role: an OWNER has the owner role or at least
// one listing that is not deleted; everyone else except admins is a TENANT.

export type MemberKind = 'tenant' | 'owner' | 'admin'

export interface AdminDashboard {
  generated_at: string
  members: {
    total: number
    tenants: number
    owners: number
    admins: number
    suspended: number
    tenants_suspended: number
    owners_suspended: number
    new_7d: number
    prev_7d: number
    new_30d: number
    onboarded: number
    not_onboarded: number
  }
  listings: {
    /** Active and not hidden by a moderator: what members can actually see. */
    live: number
    paused: number
    /** Deleted by the owner: kept for history. */
    deleted: number
    /** Hidden by a moderator (can overlap with live-looking listings the owner still sees). */
    hidden: number
    total: number
    new_7d: number
    prev_7d: number
  }
  reports: {
    open: number
    in_review: number
    resolved: number
    rejected: number
    total: number
    pending_listing: number
    pending_user: number
    oldest_pending: string | null
    avg_resolution_hours: number | null
    new_7d: number
  }
  report_reasons: Record<string, number>
  engagement: {
    conversations: number
    conversations_7d: number
    messages: number
    messages_7d: number
    favorites: number
    chatters_7d: number
  }
  by_city: { city: string; members: number; live_listings: number; avg_rent: number | null }[]
  by_type: { type: string; count: number; avg_rent: number | null }[]
  top_areas: { city: string; locality: string; count: number }[]
  /** Last 30 days, oldest first, in India time. */
  daily: { day: string; members: number; listings: number; messages: number }[]
  funnel: { signed_up: number; onboarded: number; posted_room: number; sent_message: number }
  recent_actions: AuditEntry[]
}

export type AuditAction = 'suspend_user' | 'restore_user' | 'hide_listing' | 'show_listing' | 'report_status'

export interface AuditEntry {
  id: string
  action: AuditAction
  target_type: 'user' | 'listing' | 'report'
  target_id: string
  target_label: string | null
  note: string | null
  admin_name: string | null
  created_at: string
}

export interface AdminMember {
  id: string
  email: string
  name: string | null
  city: string | null
  role: 'tenant' | 'owner' | 'admin'
  kind: MemberKind
  isActive: boolean
  createdAt: string
  onboarded: boolean
  listings: number
  openReports: number
}

export interface AdminListing {
  id: string
  title: string
  city: string
  locality: string | null
  type: string
  rent: number
  status: 'active' | 'paused' | 'deleted'
  hidden: boolean
  createdAt: string
  ownerId: string
  ownerName: string | null
  ownerEmail: string | null
  photos: number
  saves: number
  openReports: number
}
