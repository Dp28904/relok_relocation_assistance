"use client";

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, Download, Trash2 } from 'lucide-react';
import { deleteMyAccount, exportMyData, setNotificationSettings } from '@/actions/account.actions';
import { unblockUser } from '@/actions/moderation.actions';
import { useAction } from '@/hooks/useServerData';
import { Button } from '@/components/ui/Button';
import { FormAlert, inputClasses } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';

/** Email preference, data download (right of access) and account deletion (right of erasure). */
export function AccountSection({
  emailMessages,
  emailUpdates,
  blocked: initialBlocked,
}: {
  emailMessages: boolean;
  emailUpdates: boolean;
  blocked: { userId: string; name: string }[];
}) {
  const router = useRouter();
  const [emailOn, setEmailOn] = useState<boolean>(emailMessages);
  const [updatesOn, setUpdatesOn] = useState<boolean>(emailUpdates);
  const [blocked, setBlocked] = useState(initialBlocked);
  const unblock = useAction(unblockUser);
  const [saving, setSaving] = useState(false);
  const exportData = useAction(exportMyData);
  const remove = useAction(deleteMyAccount);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [typed, setTyped] = useState('');

  const toggleEmail = async () => {
    const next = !emailOn;
    setEmailOn(next);
    setSaving(true);
    const res = await setNotificationSettings({ emailMessages: next });
    if (!res.success) setEmailOn(!next);
    setSaving(false);
  };

  const toggleUpdates = async () => {
    const next = !updatesOn;
    setUpdatesOn(next);
    setSaving(true);
    const res = await setNotificationSettings({ emailUpdates: next });
    if (!res.success) setUpdatesOn(!next);
    setSaving(false);
  };

  const download = async () => {
    const res = await exportData.run();
    if (!res.success) return;
    const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `relok-my-data-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const confirmDelete = async () => {
    const res = await remove.run({ confirm: 'DELETE' } as never);
    if (res.success) {
      router.replace('/?deleted=1');
      router.refresh();
    }
  };

  return (
    <section id="notifications" className="space-y-4 rounded-xl border border-line bg-white p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
        <Bell className="size-4 text-muted" aria-hidden /> Notifications and your data
      </h2>

      <label className="flex cursor-pointer items-start gap-3 text-sm">
        <input
          type="checkbox"
          checked={emailOn}
          disabled={saving}
          onChange={toggleEmail}
          className="mt-0.5 size-4 accent-[var(--color-brand)]"
        />
        <span>
          <span className="font-medium text-ink">Email me about new messages</span>
          <span className="block text-xs text-muted">At most one email per conversation every 15 minutes.</span>
        </span>
      </label>

      <label className="flex cursor-pointer items-start gap-3 text-sm">
        <input
          type="checkbox"
          checked={updatesOn}
          disabled={saving}
          onChange={toggleUpdates}
          className="mt-0.5 size-4 accent-[var(--color-brand)]"
        />
        <span>
          <span className="font-medium text-ink">Email me about my listings, requests and reports</span>
          <span className="block text-xs text-muted">A reminder before a listing is paused, requests to confirm where someone lives, and the outcome of reports you file.</span>
        </span>
      </label>

      {blocked.length > 0 && (
        <div className="space-y-2 border-t border-line pt-4">
          <h3 className="text-sm font-medium text-ink">Blocked people</h3>
          <ul className="space-y-1.5">
            {blocked.map((b) => (
              <li key={b.userId} className="flex items-center justify-between gap-3 text-sm">
                <span className="truncate text-body">{b.name}</span>
                <button
                  type="button"
                  disabled={unblock.isPending}
                  onClick={async () => {
                    const res = await unblock.run({ userId: b.userId });
                    if (res.success) setBlocked((all) => all.filter((x) => x.userId !== b.userId));
                  }}
                  className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-brand hover:bg-brand-soft cursor-pointer"
                >
                  Unblock
                </button>
              </li>
            ))}
          </ul>
          {unblock.error && <FormAlert>{unblock.error}</FormAlert>}
        </div>
      )}

      <div className="space-y-2 border-t border-line pt-4">
        <Button variant="secondary" icon={<Download className="size-4" aria-hidden />} isLoading={exportData.isPending} onClick={download}>
          Download my data
        </Button>
        {exportData.error && <FormAlert>{exportData.error}</FormAlert>}
        <Button variant="danger" icon={<Trash2 className="size-4" aria-hidden />} onClick={() => setConfirmOpen(true)}>
          Delete my account
        </Button>
      </div>

      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Delete your account?"
        description="This cannot be undone."
        footer={
          <>
            <Button variant="secondary" fullWidth={false} onClick={() => setConfirmOpen(false)}>
              Keep my account
            </Button>
            <Button variant="danger" fullWidth={false} onClick={confirmDelete} isLoading={remove.isPending} disabled={typed !== 'DELETE'}>
              Delete everything
            </Button>
          </>
        }
      >
        <ul className="list-disc space-y-1 pl-5 text-sm text-body">
          <li>Your profile, preferences, listings and photos are removed.</li>
          <li>Your messages and saved rooms are removed.</li>
          <li>You will be signed out on every device.</li>
        </ul>
        <label className="mt-4 block text-sm font-medium text-ink">
          Type <span className="font-mono">DELETE</span> to confirm
          <input value={typed} onChange={(e) => setTyped(e.target.value)} className={`${inputClasses} mt-1.5`} autoComplete="off" />
        </label>
        {remove.error && (
          <div className="mt-3">
            <FormAlert>{remove.error}</FormAlert>
          </div>
        )}
      </Modal>
    </section>
  );
}
