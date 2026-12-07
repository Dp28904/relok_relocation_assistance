// Shapes returned by the admin analytics functions (migration 022).
// Member "kind" is decided by behaviour, not by users.role: an OWNER has the owner role or at least
// one listing that is not deleted; everyone else except admins is a TENANT.

export type MemberKind = 'tenant' | 'owner' | 'admin'
/** The member list can also be filtered to moderators (a flag on top of tenant or owner). */
export type MemberFilter = 'all' | MemberKind | 'moderator'

export interface AdminDashboard {
  generated_at: string
  members: {
    total: number
    tenants: number
    owners: number
    admins: number
    moderators: number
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
    /** Paused because the owner marked the place as rented. */
    rented: number
    /** Paused automatically because the owner did not confirm it for 30 days. */
    expired: number
    /** Live, and the owner has been reminded that it will expire soon. */
    expiring_soon: number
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
  /** Things waiting for a person to read them. */
  inbox: { appeals_open: number; feedback_new: number }
  /** Paid listings. Amounts are in paise. */
  revenue: {
    enabled: boolean
    /** UTRs sent by owners, waiting for you to match them in the bank. */
    waiting: number
    /** Listings that cannot go live until they are paid for. */
    awaiting_payment: number
    approved_30d: number
    approved_30d_paise: number
    approved_total: number
    approved_total_paise: number
  }
}

export type AuditAction =
  | 'suspend_user'
  | 'restore_user'
  | 'hide_listing'
  | 'show_listing'
  | 'report_status'
  | 'make_moderator'
  | 'remove_moderator'
  | 'export_data'
  | 'appeal_granted'
  | 'appeal_declined'
  | 'payment_approved'
  | 'payment_rejected'
  | 'payments_imported'

export interface AuditEntry {
  id: string
  action: AuditAction
  target_type: 'user' | 'listing' | 'report' | 'appeal' | 'payment'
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
  role: 'tenant' | 'owner' | 'broker' | 'admin'
  kind: MemberKind
  isActive: boolean
  isModerator: boolean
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
  /** Set when the owner marked the place as rented. */
  filledAt: string | null
  /** Set when the daily job paused it for not being confirmed. */
  autoPausedAt: string | null
  lastConfirmedAt: string
}

export type AppealStatus = 'open' | 'granted' | 'declined'

export interface AdminAppeal {
  id: string
  message: string
  status: AppealStatus
  decisionNote: string | null
  createdAt: string
  decidedAt: string | null
  userId: string
  email: string
  name: string | null
  /** Still suspended right now. */
  suspended: boolean
  /** Why staff suspended them (from the admin log), to judge the appeal against. */
  suspendedBecause: string | null
}

export type FeedbackCategory = 'problem' | 'idea' | 'other'
export type FeedbackStatus = 'new' | 'seen' | 'done'

export interface AdminFeedback {
  id: string
  category: FeedbackCategory
  message: string
  page: string | null
  status: FeedbackStatus
  createdAt: string
  userId: string | null
  name: string | null
  email: string | null
}

export interface AdminPayment {
  id: string
  reference: string
  status: 'pending' | 'submitted' | 'approved' | 'rejected' | 'expired' | 'cancelled'
  amountPaise: number
  utr: string | null
  createdAt: string
  submittedAt: string | null
  decidedAt: string | null
  note: string | null
  ownerId: string | null
  ownerName: string | null
  ownerEmail: string | null
  propertyId: string | null
  propertyTitle: string | null
  propertyDeleted: boolean
}
