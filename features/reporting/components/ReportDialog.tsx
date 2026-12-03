"use client";

import React, { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { reportContent } from '@/actions/moderation.actions';
import { useAction } from '@/hooks/useServerData';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';
import { toReportInput } from '../lib/reasons';

const REASONS = {
  listing: ['Fake Listing', 'Fraud / Scam', 'Wrong Information', 'Already Rented', 'Duplicate Listing', 'Offensive Content', 'Other'],
  user: ['Scam', 'Fake Profile', 'Harassment', 'Inappropriate Behaviour', 'Spam', 'Other'],
};

/** Report a listing or a person. Goes to the admin moderation queue. */
export function ReportDialog({
  open,
  onClose,
  targetType,
  targetId,
  targetName,
}: {
  open: boolean;
  onClose: () => void;
  targetType: 'listing' | 'user';
  targetId?: string;
  targetName: string;
}) {
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [sent, setSent] = useState(false);
  const report = useAction(reportContent);

  const close = () => {
    onClose();
    // Reset after the closing render.
    setTimeout(() => {
      setReason('');
      setDetails('');
      setSent(false);
      report.clearError();
    }, 0);
  };

  const submit = async () => {
    if (!reason || !targetId) return;
    const res = await report.run(toReportInput(targetType, targetId, reason, details));
    if (res.success) setSent(true);
  };

  if (sent) {
    return (
      <Modal
        open={open}
        onClose={close}
        title="Report sent"
        footer={
          <Button fullWidth={false} onClick={close}>
            Done
          </Button>
        }
      >
        <div className="flex gap-3 text-sm text-body">
          <CheckCircle2 className="size-5 shrink-0 text-brand" aria-hidden />
          <p>
            Thanks. Our team reviews reports within 24 hours. You won&apos;t be told the outcome, but the other person
            won&apos;t know who reported them.
          </p>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title={targetType === 'listing' ? 'Report this listing' : `Report ${targetName}`}
      description="Reports are private and reviewed by the Relok team."
      footer={
        <>
          <Button variant="secondary" fullWidth={false} onClick={close}>
            Cancel
          </Button>
          <Button fullWidth={false} onClick={submit} isLoading={report.isPending} disabled={!reason || !targetId}>
            Send report
          </Button>
        </>
      }
    >
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium text-ink">What&apos;s wrong?</legend>
        {REASONS[targetType].map((r) => (
          <label
            key={r}
            className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm ${
              reason === r ? 'border-brand bg-brand-soft text-brand-ink' : 'border-line text-body hover:bg-canvas'
            }`}
          >
            <input type="radio" name="reason" value={r} checked={reason === r} onChange={() => setReason(r)} className="accent-[var(--color-brand)]" />
            {r}
          </label>
        ))}
      </fieldset>
      <label className="mt-4 block text-sm font-medium text-ink">
        Details <span className="font-normal text-muted">(optional)</span>
        <textarea
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          maxLength={900}
          rows={3}
          placeholder="What happened? Include dates or messages if you can."
          className="mt-1.5 w-full rounded-lg border border-line px-3 py-2 text-sm font-normal focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
        />
      </label>
      {report.error && (
        <div className="mt-3">
          <FormAlert>{report.error}</FormAlert>
        </div>
      )}
    </Modal>
  );
}
