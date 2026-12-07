"use client";

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { acceptOrgInvite } from '@/actions/business.actions';
import { Button } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';

export function JoinOrg({ token, invite, myEmail }: { token: string; invite: { org: string; role: string; email: string } | null; myEmail: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!invite) return <FormAlert>This invite link is not valid any more. Ask your HR team for a new one.</FormAlert>;
  const employee = invite.role === 'employee';
  const wrongEmail = myEmail.toLowerCase() !== invite.email;
  return (
    <div className="space-y-4 rounded-xl border border-line bg-white p-5 text-sm">
      <p className="text-base font-medium text-ink">{invite.org} invited you to its Relok company account{employee ? '' : ' as HR'}.</p>
      {employee ? (
        <p className="text-body">
          By accepting, you agree that {invite.org}&apos;s HR team can see how your move is going on Relok: visits booked, your rent agreement&apos;s stage, and when you have moved in.
          They never see your messages, the addresses you visit, or your payments. You can leave the company account at any time.
        </p>
      ) : (
        <p className="text-body">You will be able to invite the people you are relocating and follow their moves.</p>
      )}
      {wrongEmail && <FormAlert>This invite was sent to {invite.email}, but you are signed in as {myEmail}. Sign out and sign in with {invite.email}.</FormAlert>}
      {error && <FormAlert>{error}</FormAlert>}
      <Button fullWidth={false} isLoading={busy} disabled={wrongEmail} onClick={async () => {
        setBusy(true); setError('');
        const res = await acceptOrgInvite({ token });
        setBusy(false);
        if (res.success) router.push(employee ? '/business' : `/business?org=${res.data.orgId}`);
        else setError(res.error);
      }}>{employee ? 'Accept and share my progress' : 'Accept'}</Button>
    </div>
  );
}
