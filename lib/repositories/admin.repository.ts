// lib/repositories/admin.repository.ts
// Read models for the admin dashboard. Runs with the admin's own session;
// RLS (is_admin()) lets admins read every row.
import type { Database } from '@/lib/types/database'
import type { Embedded } from '@/lib/types/rows'
import type { AdminDashboard, AdminListing, AdminMember, MemberFilter, MemberKind } from '@/lib/types/admin'
import { BaseRepository, unwrap } from './base'

type ReportStatusDb = Database['public']['Enums']['report_status']

/** A person shown inside a report (reporter or reported). */
export interface AdminUserRow {
  id: string
  email: string
  role: 'tenant' | 'owner' | 'broker' | 'admin'
  /** Same rule as the member list: an owner has the owner role or a live listing. */
  kind: MemberKind
  isActive: boolean
  createdAt: string
  name: string | null
  city: string | null
}

const one = <T>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null)

interface UserSource {
  id: string
  email: string
  role: AdminUserRow['role']
  is_active: boolean
  created_at: string
  profiles: Embedded<{ full_name: string; city: string }>
}

function toUser(row: UserSource, listers: Set<string>): AdminUserRow {
  const p = one(row.profiles)
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    kind: row.role === 'admin' ? 'admin' : row.role === 'owner' || listers.has(row.id) ? 'owner' : 'tenant',
    isActive: row.is_active,
    createdAt: row.created_at,
    name: p?.full_name ?? null,
    city: p?.city ?? null,
  }
}

export interface ListingSummary {
  id: string
  title: string
  city: string
  owner_id: string
  status: string
  moderation_hidden: boolean
}

interface ReportSource {
  id: string
  reporter_id: string
  target_type: string
  target_id: string
  reason: string
  description: string | null
  status: ReportStatusDb
  created_at: string
  resolved_at: string | null
  moderator_notes: string | null
}

type Fns = Database['public']['Functions']
type MemberRows = Fns['admin_list_users']['Returns']
type ListingRows = Fns['admin_list_listings']['Returns']

export class AdminRepository extends BaseRepository {
  /** Every dashboard number and chart series in ONE round trip (SQL function admin_dashboard). */
  async dashboard(): Promise<AdminDashboard> {
    return unwrap(await this.db.rpc('admin_dashboard')) as unknown as AdminDashboard
  }

  /**
   * Reports with readable names, plus how many reports are pending against the same target
   * (to spot repeat offenders). 1 query for the page, then 4 in parallel.
   */
  async reports(
    filter: { status?: string; targetType?: 'listing' | 'user'; reason?: string },
    limit: number,
    offset: number
  ) {
    let q = this.db
      .from('reports')
      .select('id, reporter_id, target_type, target_id, reason, description, status, created_at, resolved_at, moderator_notes')
      .order('created_at', { ascending: false })
      .range(offset, offset + limit)
    const { status, targetType, reason } = filter
    q = status === 'pending' ? q.in('status', ['open', 'in_review']) : status ? q.eq('status', status as ReportStatusDb) : q
    if (targetType) q = q.eq('target_type', targetType)
    if (reason) q = q.eq('reason', reason as Database['public']['Enums']['report_reason'])
    const rows = unwrap<ReportSource[] | null>(await q) ?? []

    const userIds = [
      ...new Set(
        rows
          .flatMap((r) => [r.reporter_id, r.target_type === 'user' ? r.target_id : null])
          .filter((id): id is string => !!id)
      ),
    ]
    const listingIds = [...new Set(rows.filter((r) => r.target_type === 'listing').map((r) => r.target_id))]
    const targetIds = [...new Set(rows.map((r) => r.target_id))]

    const [users, listings, listers, siblings] = await Promise.all([
      userIds.length
        ? this.db.from('users').select('id, email, role, is_active, created_at, profiles(full_name, city)').in('id', userIds)
        : { data: [] as UserSource[] },
      listingIds.length
        ? this.db.from('properties').select('id, title, city, owner_id, status, moderation_hidden').in('id', listingIds)
        : { data: [] as ListingSummary[] },
      userIds.length
        ? this.db.from('properties').select('owner_id').in('owner_id', userIds).neq('status', 'deleted')
        : { data: [] as { owner_id: string }[] },
      targetIds.length
        ? this.db.from('reports').select('target_id').in('target_id', targetIds).in('status', ['open', 'in_review'])
        : { data: [] as { target_id: string }[] },
    ])

    const listerIds = new Set(((listers.data ?? []) as { owner_id: string }[]).map((l) => l.owner_id))
    const pendingByTarget = new Map<string, number>()
    for (const r of (siblings.data ?? []) as { target_id: string }[]) {
      pendingByTarget.set(r.target_id, (pendingByTarget.get(r.target_id) ?? 0) + 1)
    }
    const userById = new Map<string, AdminUserRow>(
      ((users.data ?? []) as UserSource[]).map((u) => [u.id, toUser(u, listerIds)])
    )
    const listingById = new Map<string, ListingSummary>(((listings.data ?? []) as ListingSummary[]).map((l) => [l.id, l]))

    return rows.map((r) => ({
      id: r.id,
      reason: r.reason,
      description: r.description ?? null,
      status: r.status,
      createdAt: r.created_at,
      resolvedAt: r.resolved_at,
      moderatorNotes: r.moderator_notes ?? null,
      reporter: userById.get(r.reporter_id) ?? null,
      targetType: r.target_type as 'listing' | 'user',
      targetId: r.target_id,
      targetUser: r.target_type === 'user' ? userById.get(r.target_id) ?? null : null,
      targetListing: r.target_type === 'listing' ? listingById.get(r.target_id) ?? null : null,
      /** Pending reports against this same person or listing, this one included. */
      pendingAgainstTarget: pendingByTarget.get(r.target_id) ?? 0,
    }))
  }

  /** Members grouped by type and status, newest first (SQL function admin_list_users). limit + 1 rows for paging. */
  async members(
    kind: MemberFilter,
    status: 'all' | 'active' | 'suspended',
    search: string | undefined,
    limit: number,
    offset: number
  ): Promise<AdminMember[]> {
    const rows =
      unwrap<MemberRows | null>(
        await this.db.rpc('admin_list_users', {
          p_kind: kind,
          p_status: status,
          p_search: search || undefined,
          p_limit: limit + 1,
          p_offset: offset,
        })
      ) ?? []
    return rows.map((r) => ({
      id: r.id,
      email: r.email,
      name: r.name,
      city: r.city,
      role: r.role,
      kind: r.kind as MemberKind,
      isActive: r.is_active,
      isModerator: r.is_moderator,
      createdAt: r.created_at,
      onboarded: r.onboarded,
      listings: Number(r.listings),
      openReports: Number(r.open_reports),
    }))
  }

  /** Listings by state, newest first (SQL function admin_list_listings). limit + 1 rows for paging. */
  async listings(
    status: 'all' | 'live' | 'paused' | 'rented' | 'expired' | 'deleted' | 'hidden',
    search: string | undefined,
    limit: number,
    offset: number
  ): Promise<AdminListing[]> {
    const rows =
      unwrap<ListingRows | null>(
        await this.db.rpc('admin_list_listings', {
          p_status: status,
          p_search: search || undefined,
          p_limit: limit + 1,
          p_offset: offset,
        })
      ) ?? []
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      city: r.city,
      locality: r.locality,
      type: r.property_type,
      rent: r.monthly_rent,
      status: r.status as AdminListing['status'],
      hidden: r.moderation_hidden,
      createdAt: r.created_at,
      ownerId: r.owner_id,
      ownerName: r.owner_name,
      ownerEmail: r.owner_email,
      photos: Number(r.photos),
      saves: Number(r.saves),
      openReports: Number(r.open_reports),
      filledAt: r.filled_at,
      autoPausedAt: r.auto_paused_at,
      lastConfirmedAt: r.last_confirmed_at,
    }))
  }
}
