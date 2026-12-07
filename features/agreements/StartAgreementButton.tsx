"use client";

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { FileSignature } from 'lucide-react';
import { startAgreement } from '@/actions/agreements.actions';
import { Button } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';

/**
 * Starts a rent agreement for a listing (migration 038) and opens the deal room. `otherUserId` is the other person:
 * when the owner starts it, they are the tenant; when the tenant starts it, the database ignores it.
 */
export function StartAgreementButton({ propertyId, otherUserId, size = 'sm' }: { propertyId: string; otherUserId?: string; size?: 'sm' | 'md' }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <span className="inline-flex flex-col gap-1">
      <Button size={size} variant="secondary" fullWidth={false} isLoading={busy} icon={<FileSignature className="size-3.5" aria-hidden />}
        onClick={async () => {
          setBusy(true);
          setError('');
          const res = await startAgreement({ propertyId, tenantId: otherUserId });
          setBusy(false);
          if (res.success) router.push(`/agreements/${res.data.id}`);
          else setError(res.error);
        }}>
        Start rent agreement
      </Button>
      {error && <FormAlert>{error}</FormAlert>}
    </span>
  );
}
