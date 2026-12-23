"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { Inbox } from 'lucide-react';
import { listReports, setListingHidden, setUserSuspended, updateReportStatus } from '@/actions/moderation.actions';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';
import { selectClasses } from '@/components/ui/Input';
import { EmptyState } from '@/components/common/EmptyState';
import { relativeDay } from '@/lib/format';
import type { AdminDashboard } from '@/lib/types/admin';
import type { Preset, Runner } from '../nav';
import { ExportButton, KindBadge, LoadingBlock, ReasonDialog, SegTabs, ShowMore, useAdminList } from './kit';

type Tab = 'pending' | 'open' | 'in_review' | 'resolved' | 'rejected' | 'all';
type Kind = '' | 'listing' | 'user';

const STATUS_TONE = { open: 'warn', in_review: 'info', resolved: 'brand', rejected: 'neutral' } as const;
const STATUS_LABEL = { open: 'Open', in_review: 'In review', resolved: 'Resolved', rejected: 'Dismissed' } as const;
const REASONS = ['Spam', 'Fake Listing', 'Inappropriate Content', 'Scam', 'Harassment', 'Other'] as const;

type Dialog =
  | { kind: 'resolve' | 'dismiss' | 'suspend' | 'restore' | 'hide' | 'show'; reportId: string; targetId: string; name: string; reason: string };

export function ReportsPanel({ stats, preset, run, isAdmin }: { stats?: AdminDashboard['reports']; preset?: Preset; run: Runner; isAdmin: boolean }) {
  const initial = (['pending', 'open', 'in_review', 'resolved', 'rejected', 'all'] as Tab[]).find((t) => t === preset?.status) ?? 'pending';
  const [tab, setTab] = useState<Tab>(initial);
  const [target, setTarget] = useState<Kind>('');
  const [reason, setReason] = useState('');
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const list = useAdminList(
    (offset) =>
      listReports({
        status: tab === 'all' ? undefined : tab,
        targetType: target || undefined,
        reason: (reason || undefined) as (typeof REASONS)[number] | undefined,
        limit: 50,
        offset,
      }),
    [tab, target, reason]
  );

  const setStatus = (id: string, status: 'open' | 'in_review' | 'resolved' | 'rejected', note?: string) =>
    run(() => updateReportStatus({ id, status, notes: note || undefined }), list.reload);

  const pending = stats ? stats.open + stats.in_review : undefined;

  return (
    <section className="space-y-4">
      <SegTabs
        label="Report status"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'pending', label: 'Needs review', count: pending, alert: true },
          { id: 'open', label: 'New', count: stats?.open },
          { id: 'in_review', label: 'In review', count: stats?.in_review },
          { id: 'resolved', label: 'Resolved', count: stats?.resolved },
          { id: 'rejected', label: 'Dismissed', count: stats?.rejected },
          { id: 'all', label: 'All', count: stats?.total },
        ]}
      />

      <div className="flex flex-col gap-2 sm:flex-row">
        <select aria-label="What was reported" value={target} onChange={(e) => setTarget(e.target.value as Kind)} className={selectClasses}>
          <option value="">Listings and people</option>
          <option value="listing">Listings only</option>
          <option value="user">People only</option>
        </select>
        <select aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} className={selectClasses}>
          <option value="">Any reason</option>
          {REASONS.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
        {isAdmin && <ExportButton kind="reports" />}
        <p className="self-center text-xs text-faint sm:ml-auto">Newest first. Resolve when you took action; dismiss if nothing was wrong. Closing a report emails the person who filed it (never your internal note).</p>
      </div>

      {list.error && <FormAlert>{list.error}</FormAlert>}
      {list.isLoading ? (
        <LoadingBlock rows={3} />
      ) : list.items.length === 0 && list.error ? null : list.items.length === 0 ? (
        <EmptyState icon={Inbox} title="Nothing here" description="No reports match this filter." />
      ) : (
        <ul className="space-y-3">
          {list.items.map((r) => {
            const targetName =
              r.targetType === 'user' ? r.targetUser?.name ?? r.targetUser?.email ?? 'Deleted user' : r.targetListing?.title ?? 'Deleted listing';
            const isPending = r.status === 'open' || r.status === 'in_review';
            const open = (kind: Dialog['kind']) => setDialog({ kind, reportId: r.id, targetId: r.targetId, name: targetName, reason: r.reason });

            return (
              <li key={r.id} className="rounded-xl border border-line bg-white p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="danger">{r.reason}</Badge>
                  <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
                  <Badge tone="neutral">{r.targetType === 'user' ? 'About a person' : 'About a listing'}</Badge>
                  {isPending && r.pendingAgainstTarget > 1 && (
                    <Badge tone="warn">{r.pendingAgainstTarget} pending reports against the same {r.targetType === 'user' ? 'person' : 'listing'}</Badge>
                  )}
                  <span className="ml-auto text-xs text-faint">{relativeDay(r.createdAt)}</span>
                </div>

                <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink">
                  {r.targetType === 'listing' && r.targetListing ? (
                    <Link href={`/rooms/${r.targetId}`} prefetch={false} className="font-medium text-brand hover:underline">{targetName}</Link>
                  ) : (
                    <span className="font-medium">{targetName}</span>
                  )}
                  {r.targetUser && (
                    <>
                      <KindBadge kind={r.targetUser.kind} />
                      <span className="text-muted">{r.targetUser.email}</span>
                      {!r.targetUser.isActive && <Badge tone="danger">Suspended</Badge>}
                    </>
                  )}
                  {r.targetListing?.moderation_hidden && <Badge tone="danger">Hidden</Badge>}
                  {r.targetListing?.status === 'deleted' && <Badge tone="neutral">Previous listing</Badge>}
                </p>
                <p className="mt-1 text-xs text-muted">
                  Reported by {r.reporter?.name ?? 'unknown'} ({r.reporter?.email ?? '–'})
                </p>
                {r.description && <p className="mt-3 rounded-lg bg-canvas px-3 py-2 text-sm text-body">{r.description}</p>}
                {r.moderatorNotes && (
                  <p className="mt-2 text-xs text-muted">
                    <span className="font-medium text-body">Admin note:</span> {r.moderatorNotes}
                  </p>
                )}

                <div className="mt-4 flex flex-wrap gap-2">
                  {isPending ? (
                    <>
                      {r.status === 'open' && (
                        <Button size="sm" variant="secondary" fullWidth={false} onClick={() => setStatus(r.id, 'in_review')}>
                          Start review
                        </Button>
                      )}
                      <Button size="sm" fullWidth={false} onClick={() => open('resolve')}>Mark resolved</Button>
                      <Button size="sm" variant="secondary" fullWidth={false} onClick={() => open('dismiss')}>Dismiss</Button>
                    </>
                  ) : (
                    <Button size="sm" variant="secondary" fullWidth={false} onClick={() => setStatus(r.id, 'open')}>Reopen</Button>
                  )}
                  {r.targetUser && r.targetUser.role !== 'admin' && (
                    <Button size="sm" fullWidth={false} variant={r.targetUser.isActive ? 'danger' : 'secondary'} onClick={() => open(r.targetUser!.isActive ? 'suspend' : 'restore')}>
                      {r.targetUser.isActive ? 'Suspend user' : 'Restore user'}
                    </Button>
                  )}
                  {r.targetListing && r.targetListing.status !== 'deleted' && (
                    <Button size="sm" fullWidth={false} variant={r.targetListing.moderation_hidden ? 'secondary' : 'danger'} onClick={() => open(r.targetListing!.moderation_hidden ? 'show' : 'hide')}>
                      {r.targetListing.moderation_hidden ? 'Show listing' : 'Hide listing'}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <ShowMore hasMore={list.hasMore} loading={list.loadingMore} onClick={list.showMore} />

      {dialog && (
        <ReasonDialog
          key={`${dialog.kind}-${dialog.reportId}`}
          open
          danger={dialog.kind === 'suspend' || dialog.kind === 'hide'}
          title={
            { resolve: 'Mark as resolved', dismiss: 'Dismiss this report', suspend: `Suspend ${dialog.name}?`, restore: `Restore ${dialog.name}?`, hide: 'Hide this listing?', show: 'Show this listing again?' }[dialog.kind]
          }
          description={dialog.kind === 'resolve' || dialog.kind === 'dismiss' ? dialog.name : undefined}
          bullets={
            dialog.kind === 'suspend'
              ? ['They are signed out and cannot sign in again.', 'Their profile and listings disappear for everyone else.']
              : dialog.kind === 'hide'
                ? ['Members can no longer see it. The owner cannot undo this.']
                : undefined
          }
          confirmLabel={{ resolve: 'Mark resolved', dismiss: 'Dismiss', suspend: 'Suspend', restore: 'Restore', hide: 'Hide listing', show: 'Show listing' }[dialog.kind]}
          noteLabel={dialog.kind === 'resolve' || dialog.kind === 'dismiss' ? 'What was done? (optional)' : 'Why? (kept in the admin log)'}
          defaultNote={dialog.kind === 'suspend' || dialog.kind === 'hide' ? dialog.reason : ''}
          onClose={() => setDialog(null)}
          onConfirm={async (note) => {
            const d = dialog;
            if (d.kind === 'resolve') return setStatus(d.reportId, 'resolved', note);
            if (d.kind === 'dismiss') return setStatus(d.reportId, 'rejected', note);
            if (d.kind === 'suspend' || d.kind === 'restore')
              return run(() => setUserSuspended({ userId: d.targetId, suspended: d.kind === 'suspend', note: note || undefined }), list.reload);
            return run(() => setListingHidden({ listingId: d.targetId, hidden: d.kind === 'hide', note: note || undefined }), list.reload);
          }}
        />
      )}
    </section>
  );
}
