// lib/repositories/moderation.repository.ts
// Reports and blocks.
import { ConflictError } from '@/lib/errors'
import type { Database } from '@/lib/types/database'
import type { AuditAction } from '@/lib/types/admin'
import { BaseRepository, unwrap, unwrapOne } from './base'

export type ReportStatus = 'open' | 'in_review' | 'resolved' | 'rejected'

/** The columns the admin queue reads (see listReports). */
export type ReportRow = Pick<
  Database['public']['Tables']['reports']['Row'],
  'id' | 'target_type' | 'target_id' | 'reason' | 'description' | 'status' | 'created_at' | 'resolved_at'
>

export class ModerationRepository extends BaseRepository {
  async createReport(report: {
    reporter_id: string
    target_type: 'listing' | 'user'
    target_id: string
    reason: Database['public']['Enums']['report_reason']
    description?: string
  }) {
    const { error } = await this.db.from('reports').insert(report)
    // Unique index idx_reports_one_open_per_target
    if (error?.code === '23505') throw new ConflictError("You've already reported this. Our team is reviewing it.")
    unwrap({ data: null, error })
  }

  /** Admin queue, newest first. Returns limit + 1 rows for hasMore. */
  async listReports(status: ReportStatus | undefined, limit: number, offset: number): Promise<ReportRow[]> {
    let query = this.db
      .from('reports')
      .select('id, target_type, target_id, reason, description, status, created_at, resolved_at')
      .order('created_at', { ascending: false })
      .range(offset, offset + limit)
    if (status) query = query.eq('status', status)
    return unwrap<ReportRow[] | null>(await query) ?? []
  }

  async updateReportStatus(id: string, status: ReportStatus, moderatorId: string, notes?: string) {
    const closed = status === 'resolved' || status === 'rejected'
    return unwrapOne(
      await this.db
        .from('reports')
        .update({
          status,
          moderator_id: moderatorId,
          resolved_at: closed ? new Date().toISOString() : null,
          ...(notes !== undefined && { moderator_notes: notes }),
        })
        .eq('id', id)
        .select('id, status, resolved_at')
        .maybeSingle(),
      'Report not found.'
    )
  }

  /** Idempotent: blocking twice is not an error. */
  async block(blockerId: string, blockedId: string) {
    unwrap(
      await this.db
        .from('blocks')
        .upsert(
          { blocker_id: blockerId, blocked_id: blockedId },
          { onConflict: 'blocker_id,blocked_id', ignoreDuplicates: true }
        )
    )
  }

  /**
   * Writes one line to the append-only admin log (who did what to whom, and why).
   * Best effort: the action it describes has already happened, so a logging failure is
   * reported to the server log instead of turning a successful moderation into an error.
   */
  async recordAdminAction(
    adminId: string,
    action: AuditAction,
    targetType: 'user' | 'listing' | 'report' | 'appeal' | 'payment',
    targetId: string,
    note?: string | null
  ) {
    return this.recordAdminActions(adminId, action, targetType, [targetId], note)
  }

  /** One audit line per target, written in a single insert (bulk hide, for example). */
  async recordAdminActions(
    adminId: string,
    action: AuditAction,
    targetType: 'user' | 'listing' | 'report' | 'appeal' | 'payment',
    targetIds: string[],
    note?: string | null
  ) {
    if (targetIds.length === 0) return
    const { error } = await this.db
      .from('admin_audit')
      .insert(targetIds.map((id) => ({ admin_id: adminId, action, target_type: targetType, target_id: id, note: note ?? null })))
    if (error) console.error('[admin-audit] could not record', action, targetIds.length, error.message)
  }

  /** People this member blocked, newest first, with names. 2 small queries (the second only if there are any). */
  async listBlocked(blockerId: string): Promise<{ userId: string; name: string }[]> {
    const rows =
      unwrap<{ blocked_id: string }[] | null>(
        await this.db
          .from('blocks')
          .select('blocked_id')
          .eq('blocker_id', blockerId)
          .order('created_at', { ascending: false })
          .limit(200)
      ) ?? []
    if (rows.length === 0) return []

    const { data } = await this.db.from('profiles').select('user_id, full_name').in('user_id', rows.map((r) => r.blocked_id))
    const names = new Map((data ?? []).map((p) => [p.user_id, p.full_name]))
    return rows.map((r) => ({ userId: r.blocked_id, name: names.get(r.blocked_id) ?? 'Member' }))
  }

  async unblock(blockerId: string, blockedId: string) {
    unwrap(
      await this.db.from('blocks').delete().eq('blocker_id', blockerId).eq('blocked_id', blockedId)
    )
  }
}
