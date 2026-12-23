"use client";

import React, { useState } from 'react';
import { Inbox, MessageSquareText } from 'lucide-react';
import { decideAppeal, listAppeals, listFeedback, setFeedbackStatus } from '@/actions/staff.actions';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';
import { EmptyState } from '@/components/common/EmptyState';
import { relativeDay } from '@/lib/format';
import type { AdminAppeal, AdminFeedback } from '@/lib/types/admin';
import type { Preset, Runner } from '../nav';
import { LoadingBlock, ReasonDialog, SegTabs, ShowMore, useAdminList } from './kit';

type Section = 'appeals' | 'feedback';

/** Messages that need a person: appeals from suspended members, and feedback from everyone else. */
export function InboxPanel({ counts, preset, run }: { counts?: { appeals: number; feedback: number }; preset?: Preset; run: Runner }) {
  const [section, setSection] = useState<Section>(preset?.section === 'feedback' ? 'feedback' : 'appeals');

  return (
    <section className="space-y-4">
      <SegTabs<Section>
        label="Inbox"
        value={section}
        onChange={setSection}
        items={[
          { id: 'appeals', label: 'Appeals', count: counts?.appeals, alert: true },
          { id: 'feedback', label: 'Feedback', count: counts?.feedback },
        ]}
      />
      {section === 'appeals' ? <Appeals run={run} /> : <Feedback run={run} />}
    </section>
  );
}

// ---------------------------------------------------------------------------------------- appeals
function Appeals({ run }: { run: Runner }) {
  const [view, setView] = useState<'open' | 'decided'>('open');
  const [dialog, setDialog] = useState<{ appeal: AdminAppeal; decision: 'granted' | 'declined' } | null>(null);
  const list = useAdminList((offset) => listAppeals({ status: view, limit: 30, offset }), [view]);

  return (
    <div className="space-y-4">
      <SegTabs<'open' | 'decided'>
        label="Appeal status"
        value={view}
        onChange={setView}
        items={[{ id: 'open', label: 'Waiting' }, { id: 'decided', label: 'Decided' }]}
      />
      <p className="text-xs text-faint">
        Suspended people cannot sign in, so they ask for a review from the sign-in page. Granting restores the account at once; either way they get an email.
      </p>

      {list.error && <FormAlert>{list.error}</FormAlert>}
      {list.isLoading ? (
        <LoadingBlock rows={2} />
      ) : list.items.length === 0 && list.error ? null : list.items.length === 0 ? (
        <EmptyState icon={Inbox} title="No appeals here" description={view === 'open' ? 'Nobody is waiting for a review.' : 'No appeals have been decided yet.'} />
      ) : (
        <ul className="space-y-3">
          {list.items.map((a) => (
            <li key={a.id} className="rounded-xl border border-line bg-white p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-ink">{a.name ?? a.email}</span>
                <span className="text-sm text-muted">{a.email}</span>
                {a.status === 'open' ? (
                  a.suspended ? <Badge tone="warn">Waiting · account suspended</Badge> : <Badge tone="info">Waiting · account already active</Badge>
                ) : a.status === 'granted' ? (
                  <Badge tone="brand">Granted</Badge>
                ) : (
                  <Badge tone="neutral">Declined</Badge>
                )}
                <span className="ml-auto text-xs text-faint">{relativeDay(a.createdAt)}</span>
              </div>
              <p className="mt-3 whitespace-pre-wrap rounded-lg bg-canvas px-3 py-2 text-sm text-body">{a.message}</p>
              <p className="mt-2 text-xs text-muted">
                <span className="font-medium text-body">Suspended because:</span> {a.suspendedBecause ?? 'no reason was recorded'}
              </p>
              {a.decisionNote && (
                <p className="mt-1 text-xs text-muted"><span className="font-medium text-body">Decision note:</span> {a.decisionNote}</p>
              )}
              {a.status === 'open' && (
                <div className="mt-3 flex justify-end gap-2">
                  <Button size="sm" variant="secondary" fullWidth={false} onClick={() => setDialog({ appeal: a, decision: 'declined' })}>Decline</Button>
                  <Button size="sm" fullWidth={false} onClick={() => setDialog({ appeal: a, decision: 'granted' })}>Grant and restore</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <ShowMore hasMore={list.hasMore} loading={list.loadingMore} onClick={list.showMore} />

      {dialog && (
        <ReasonDialog
          key={`${dialog.decision}-${dialog.appeal.id}`}
          open
          danger={dialog.decision === 'declined'}
          title={dialog.decision === 'granted' ? `Restore ${dialog.appeal.name ?? dialog.appeal.email}?` : 'Decline this appeal?'}
          description={dialog.appeal.email}
          bullets={
            dialog.decision === 'granted'
              ? ['Their account is restored now and they can sign in again.', 'They get an email telling them so.']
              : ['The suspension stays. They get an email, and can appeal again with new information.']
          }
          confirmLabel={dialog.decision === 'granted' ? 'Grant and restore' : 'Decline'}
          noteLabel="Note for them (optional, included in the email)"
          onClose={() => setDialog(null)}
          onConfirm={(note) => run(() => decideAppeal({ id: dialog.appeal.id, decision: dialog.decision, note: note || undefined }), list.reload)}
        />
      )}
    </div>
  );
}

// -------------------------------------------------------------------------------------- feedback
const CATEGORY = { problem: { label: 'Problem', tone: 'danger' }, idea: { label: 'Idea', tone: 'info' }, other: { label: 'Other', tone: 'neutral' } } as const;

function Feedback({ run }: { run: Runner }) {
  const [view, setView] = useState<'new' | 'seen' | 'done' | 'all'>('new');
  const list = useAdminList((offset) => listFeedback({ status: view, limit: 30, offset }), [view]);

  const mark = (f: AdminFeedback, status: 'new' | 'seen' | 'done') => run(() => setFeedbackStatus({ id: f.id, status }), list.reload);

  return (
    <div className="space-y-4">
      <SegTabs<'new' | 'seen' | 'done' | 'all'>
        label="Feedback status"
        value={view}
        onChange={setView}
        items={[{ id: 'new', label: 'New' }, { id: 'seen', label: 'Seen' }, { id: 'done', label: 'Done' }, { id: 'all', label: 'All' }]}
      />
      {list.error && <FormAlert>{list.error}</FormAlert>}
      {list.isLoading ? (
        <LoadingBlock rows={2} />
      ) : list.items.length === 0 && list.error ? null : list.items.length === 0 ? (
        <EmptyState icon={MessageSquareText} title="No feedback here" description="Nothing in this list." />
      ) : (
        <ul className="space-y-3">
          {list.items.map((f) => (
            <li key={f.id} className="rounded-xl border border-line bg-white p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={CATEGORY[f.category].tone}>{CATEGORY[f.category].label}</Badge>
                <span className="text-sm text-ink">{f.name ?? 'A member'}</span>
                {f.email && <span className="text-xs text-muted">{f.email}</span>}
                {f.page && <Badge tone="neutral">{f.page}</Badge>}
                <span className="ml-auto text-xs text-faint">{relativeDay(f.createdAt)}</span>
              </div>
              <p className="mt-3 whitespace-pre-wrap text-sm text-body">{f.message}</p>
              <div className="mt-3 flex justify-end gap-2">
                {f.status !== 'seen' && f.status !== 'done' && <Button size="sm" variant="secondary" fullWidth={false} onClick={() => mark(f, 'seen')}>Mark seen</Button>}
                {f.status !== 'done' && <Button size="sm" fullWidth={false} onClick={() => mark(f, 'done')}>Done</Button>}
                {f.status === 'done' && <Button size="sm" variant="secondary" fullWidth={false} onClick={() => mark(f, 'new')}>Reopen</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <ShowMore hasMore={list.hasMore} loading={list.loadingMore} onClick={list.showMore} />
    </div>
  );
}
