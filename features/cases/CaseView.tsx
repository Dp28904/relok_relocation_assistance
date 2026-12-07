"use client";

import React, { useState } from 'react';
import { Check, Circle, CircleDot, MessageSquare, Minus } from 'lucide-react';
import { addCaseComment, addCaseTask, getCase, setCaseStage, updateCaseTask, type CaseStage, type TaskStatus } from '@/actions/cases.actions';
import { useServerData } from '@/hooks/useServerData';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert, inputClasses, selectClasses } from '@/components/ui/Input';
import { rupees, shortDate } from '@/lib/format';

export const STAGE_LABEL: Record<CaseStage, string> = { open: 'Getting started', searching: 'Finding a home', booked: 'Home booked', moved_in: 'Moved in', closed: 'Closed' };
const OWNER_LABEL = { relok: 'Relok', employee: 'You', hr: 'HR' } as const;
const STATUS_ICON = { todo: Circle, doing: CircleDot, done: Check, skipped: Minus } as const;

/** One move's tracker (migration 041), shared by the employee, their HR and the Relok coordinator. */
export function CaseTracker({ id, initial }: { id: string; initial: Awaited<ReturnType<typeof getCase>> }) {
  const data = useServerData(() => getCase({ id }), [id], initial);
  const [comment, setComment] = useState('');
  const [newTask, setNewTask] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const c = data.data;
  if (!c) return <FormAlert>{data.error || 'Case not found.'}</FormAlert>;
  const staff = c.my_role === 'staff' || c.my_role === 'coordinator';
  const canEdit = (owner: string) => staff || owner === c.my_role;
  const done = c.tasks.filter((t) => t.status === 'done').length;
  const counted = c.tasks.filter((t) => t.status !== 'skipped').length;

  const run = async (what: string, fn: () => Promise<{ success: boolean; error?: string }>) => {
    setBusy(what); setError('');
    const res = await fn();
    setBusy('');
    if (!res.success) setError(res.error ?? 'That did not work.');
    data.reload();
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-line bg-white p-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={c.stage === 'moved_in' ? 'brand' : 'warn'}>{STAGE_LABEL[c.stage]}</Badge>
          {c.org_name && <span className="text-muted">{c.org_name}</span>}
          {staff && (
            <select aria-label="Stage" value={c.stage} onChange={(e) => run('stage', () => setCaseStage({ caseId: c.id, stage: e.target.value as CaseStage }))} className={`${selectClasses} ml-auto`}>
              {Object.entries(STAGE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          )}
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[['Moving', c.employee_name ?? '—'], ['Arriving', c.arrival_date ? shortDate(c.arrival_date) : 'Not set'], ['Budget', c.budget_monthly ? `${rupees(c.budget_monthly)}/mo` : '—'], ['Coordinator', c.coordinator_name ?? 'Relok']].map(([k, v]) => (
            <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="text-ink">{v}</dd></div>
          ))}
        </dl>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-canvas" aria-label={`${done} of ${counted} done`}>
          <div className="h-full rounded-full bg-brand" style={{ width: `${counted ? (done / counted) * 100 : 0}%` }} />
        </div>
        <p className="mt-1 text-xs text-muted">{done} of {counted} done</p>
      </div>

      {error && <FormAlert>{error}</FormAlert>}

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-ink">Checklist</h2>
        <ul className="divide-y divide-line rounded-xl border border-line bg-white">
          {c.tasks.map((t) => {
            const Icon = STATUS_ICON[t.status];
            const late = t.due_date && t.status !== 'done' && t.status !== 'skipped' && t.due_date < new Date().toISOString().slice(0, 10);
            return (
              <li key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <Icon className={`size-4 shrink-0 ${t.status === 'done' ? 'text-brand' : 'text-muted'}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className={`block ${t.status === 'done' || t.status === 'skipped' ? 'text-muted line-through' : 'text-ink'}`}>{t.title}</span>
                  <span className="block text-xs text-muted">
                    {c.my_role === 'hr' && t.owner === 'hr' ? 'HR' : c.my_role !== 'employee' && t.owner === 'employee' ? (c.employee_name?.split(' ')[0] ?? 'Employee') : OWNER_LABEL[t.owner]}
                    {t.due_date ? ` · by ${shortDate(t.due_date)}` : ''}{t.notes ? ` · ${t.notes}` : ''}
                  </span>
                </span>
                {late && <Badge tone="danger">Late</Badge>}
                {canEdit(t.owner) ? (
                  <select aria-label={`Status of ${t.title}`} value={t.status} disabled={busy === t.id}
                    onChange={(e) => run(t.id, () => updateCaseTask({ taskId: t.id, status: e.target.value as TaskStatus }))} className={selectClasses}>
                    <option value="todo">To do</option><option value="doing">In progress</option><option value="done">Done</option><option value="skipped">Not needed</option>
                  </select>
                ) : (
                  <span className="text-xs text-muted">{t.status === 'todo' ? 'To do' : t.status === 'doing' ? 'In progress' : t.status === 'done' ? 'Done' : 'Not needed'}</span>
                )}
              </li>
            );
          })}
        </ul>
        {staff && (
          <div className="flex gap-2">
            <input value={newTask} onChange={(e) => setNewTask(e.target.value)} maxLength={120} placeholder="Add a task (Relok)" className={inputClasses} />
            <Button size="sm" variant="secondary" fullWidth={false} disabled={newTask.trim().length < 2} isLoading={busy === 'add'}
              onClick={() => run('add', async () => { const r = await addCaseTask({ caseId: c.id, title: newTask, owner: 'relok' }); if (r.success) setNewTask(''); return r; })}>Add</Button>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 text-base font-semibold text-ink"><MessageSquare className="size-4 text-muted" aria-hidden /> Updates</h2>
        <ul className="space-y-2">
          {c.comments.map((m) => (
            <li key={m.id} className={`rounded-xl p-3 text-sm ${m.mine ? 'bg-brand-soft' : 'border border-line bg-white'}`}>
              <span className="block text-xs text-muted">{m.mine ? 'You' : m.author} · {shortDate(m.created_at)}</span>
              <span className="mt-0.5 block whitespace-pre-line text-ink">{m.body}</span>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={2} maxLength={2000} placeholder="Write an update for everyone on this move" className={`${inputClasses} h-auto py-2`} />
          <Button fullWidth={false} disabled={!comment.trim()} isLoading={busy === 'comment'}
            onClick={() => run('comment', async () => { const r = await addCaseComment({ caseId: c.id, body: comment }); if (r.success) setComment(''); return r; })}>Send</Button>
        </div>
        <p className="text-xs text-muted">Everyone on this move sees updates: {c.employee_name ?? 'the employee'}{c.org_name ? `, ${c.org_name} HR` : ''} and Relok.</p>
      </section>
    </div>
  );
}
