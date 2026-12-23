"use client";

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { Upload, Wallet } from 'lucide-react';
import { decidePayment, importBankStatement, listPayments } from '@/actions/billing.actions';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';
import { EmptyState } from '@/components/common/EmptyState';
import { compactStatement, formatRupees, parseBankStatement } from '@/lib/billing';
import { relativeDay } from '@/lib/format';
import type { AdminDashboard, AdminPayment } from '@/lib/types/admin';
import type { Runner } from '../nav';
import { ExportButton, LoadingBlock, ReasonDialog, SegTabs, ShowMore, useAdminList } from './kit';

type View = 'submitted' | 'pending' | 'approved' | 'rejected' | 'all';

const TONE = { pending: 'neutral', submitted: 'warn', approved: 'brand', rejected: 'danger', expired: 'neutral', cancelled: 'neutral' } as const;
const LABEL = { pending: 'Not paid yet', submitted: 'Waiting for you', approved: 'Approved', rejected: 'Rejected', expired: 'Lapsed', cancelled: 'Cancelled' } as const;

interface ImportResult {
  approved: number;
  unmatched: string[];
  wrongAmount: { utr: string; expected: number; received: number }[];
  notOpen: number;
  skipped: number;
  rows: number;
  error: string | null;
}

/**
 * Money in. Owners pay by UPI to your account and send the 12-digit UTR; you match it against the bank
 * and approve, which puts the listing live for 30 days. Admins only: moderators never see this tab.
 * Import a bank statement to approve many at once (an exact UTR with the exact amount, nothing guessed).
 */
export function PaymentsPanel({ stats, run }: { stats?: AdminDashboard['revenue']; run: Runner }) {
  const [view, setView] = useState<View>('submitted');
  const [dialog, setDialog] = useState<{ payment: AdminPayment; decision: 'approve' | 'reject' } | null>(null);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [importError, setImportError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const list = useAdminList((offset) => listPayments({ status: view, limit: 30, offset }), [view]);

  const importFile = async (file: File) => {
    setImporting(true);
    setResult(null);
    setImportError('');
    try {
      // Read here and send only reference + amount: a real statement is larger than a server action accepts
      // (200 KB), and the rest of it (names, balances) never needs to leave this computer.
      const parsed = parseBankStatement(await file.text());
      if (parsed.error) return setImportError(parsed.error);
      if (parsed.rows.length > 5000) return setImportError('That file has more than 5,000 payments. Split it by month.');
      const res = await importBankStatement({ csv: compactStatement(parsed.rows) });
      if (!res.success) return setImportError(res.error);
      if (res.data.error) return setImportError(res.data.error);
      setResult({ ...res.data, skipped: parsed.skipped });
    } catch {
      return setImportError('Could not read or send that file. Check your connection and try again.');
    } finally {
      setImporting(false);
    }
    list.reload();
  };

  return (
    <section className="space-y-4">
      {stats && !stats.enabled && (
        <p className="rounded-xl border border-amber-200 bg-warn-soft px-4 py-3 text-sm text-ink">
          Paid listings are <strong>switched off</strong>, so owners are not being asked to pay. Switch them on in the database settings (see docs/DEPLOYMENT.md).
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <SegTabs<View>
          label="Payment status"
          value={view}
          onChange={setView}
          items={[
            { id: 'submitted', label: 'Waiting for you', count: stats?.waiting, alert: true },
            { id: 'pending', label: 'Not paid yet' },
            { id: 'approved', label: 'Approved', count: stats?.approved_total },
            { id: 'rejected', label: 'Rejected' },
            { id: 'all', label: 'All' },
          ]}
        />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <ExportButton kind="payments" />
          <input
            ref={fileInput}
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            aria-label="Bank statement CSV"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importFile(f);
              e.target.value = '';
            }}
          />
          <Button variant="secondary" size="sm" fullWidth={false} isLoading={importing} icon={<Upload className="size-3.5" aria-hidden />} onClick={() => fileInput.current?.click()}>
            Import bank statement
          </Button>
        </div>
      </div>

      {importError && <FormAlert>{importError}</FormAlert>}
      {result && (
        <div role="status" className="space-y-1 rounded-xl border border-line bg-white p-4 text-sm text-body">
          <p className="font-medium text-ink">
            {result.approved} of {result.rows} payment{result.rows === 1 ? '' : 's'} in the statement approved.
          </p>
          {result.wrongAmount.length > 0 && (
            <p>
              <strong className="text-ink">Wrong amount, not approved:</strong>{' '}
              {result.wrongAmount.map((w) => `…${w.utr.slice(-4)} (expected ${formatRupees(w.expected)}, received ${formatRupees(w.received)})`).join('; ')}
            </p>
          )}
          {result.unmatched.length > 0 && <p><strong className="text-ink">No matching request:</strong> {result.unmatched.length} reference{result.unmatched.length === 1 ? '' : 's'} (money received that no owner has reported).</p>}
          {result.notOpen > 0 && <p>{result.notOpen} already decided earlier.</p>}
          {result.skipped > 0 && <p className="text-muted">{result.skipped} line{result.skipped === 1 ? '' : 's'} skipped: no money received or no 12-digit reference.</p>}
        </div>
      )}

      <p className="text-xs text-faint">
        Match the UTR in your bank before approving. Approve puts the listing live for 30 days and emails the owner; reject tells them why. Every decision is written to the admin log.
      </p>

      {list.error && <FormAlert>{list.error}</FormAlert>}
      {list.isLoading ? (
        <LoadingBlock rows={3} />
      ) : list.items.length === 0 && list.error ? null : list.items.length === 0 ? (
        <EmptyState icon={Wallet} title="Nothing here" description={view === 'submitted' ? 'No payments are waiting for you.' : 'No payments in this list.'} />
      ) : (
        <ul className="space-y-3">
          {list.items.map((p) => {
            const open = p.status === 'submitted' || p.status === 'pending';
            return (
              <li key={p.id} className="rounded-xl border border-line bg-white p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={TONE[p.status]}>{LABEL[p.status]}</Badge>
                  <span className="font-semibold text-ink">{formatRupees(p.amountPaise)}</span>
                  <span className="font-mono text-xs text-muted">{p.reference}</span>
                  {p.propertyDeleted && <Badge tone="danger">Listing deleted</Badge>}
                  <span className="ml-auto text-xs text-faint">{relativeDay(p.submittedAt ?? p.createdAt)}</span>
                </div>
                <p className="mt-3 text-sm text-ink">
                  {p.ownerName ?? 'Owner'} <span className="text-muted">{p.ownerEmail}</span>
                </p>
                <p className="text-sm text-body">
                  {p.propertyId && !p.propertyDeleted ? (
                    <Link href={`/rooms/${p.propertyId}`} prefetch={false} className="text-brand hover:underline">{p.propertyTitle}</Link>
                  ) : (
                    p.propertyTitle ?? 'Listing removed'
                  )}
                </p>
                {p.utr && (
                  <p className="mt-2 text-sm">
                    <span className="text-muted">UTR to find in the bank:</span> <span className="select-all font-mono text-base text-ink">{p.utr}</span>
                  </p>
                )}
                {p.note && <p className="mt-1 text-xs text-muted"><span className="font-medium text-body">Note:</span> {p.note}</p>}
                {open && (
                  <div className="mt-3 flex justify-end gap-2">
                    <Button size="sm" variant="secondary" fullWidth={false} onClick={() => setDialog({ payment: p, decision: 'reject' })}>Reject</Button>
                    <Button size="sm" fullWidth={false} disabled={p.propertyDeleted} onClick={() => setDialog({ payment: p, decision: 'approve' })}>Approve</Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <ShowMore hasMore={list.hasMore} loading={list.loadingMore} onClick={list.showMore} />

      {dialog && (
        <ReasonDialog
          key={`${dialog.decision}-${dialog.payment.id}`}
          open
          danger={dialog.decision === 'reject'}
          title={dialog.decision === 'approve' ? `Approve ${formatRupees(dialog.payment.amountPaise)} from ${dialog.payment.ownerName ?? 'this owner'}?` : 'Reject this payment?'}
          description={dialog.payment.propertyTitle ?? undefined}
          bullets={
            dialog.decision === 'approve'
              ? [`Check that ${dialog.payment.utr ? `UTR ${dialog.payment.utr}` : 'the payment'} is in your bank for ${formatRupees(dialog.payment.amountPaise)}.`, 'The listing goes live for 30 days and the owner is emailed.']
              : ['The listing stays off. The owner is emailed your reason and can send the UTR again.']
          }
          confirmLabel={dialog.decision === 'approve' ? 'Approve and go live' : 'Reject'}
          noteLabel={dialog.decision === 'approve' ? 'Note (optional, kept in the log)' : 'Reason (sent to the owner)'}
          onClose={() => setDialog(null)}
          onConfirm={(note) => run(() => decidePayment({ id: dialog.payment.id, decision: dialog.decision, note: note || undefined }), list.reload)}
        />
      )}
    </section>
  );
}
