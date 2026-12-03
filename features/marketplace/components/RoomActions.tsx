"use client";

import React, { useState } from 'react';
import { Flag, Heart, MessageSquare } from 'lucide-react';
import { setListingSaved } from '@/actions/property.actions';
import { requestResidency } from '@/actions/residents.actions';
import { useStartConversation } from '@/features/chats/hooks/useStartConversation';
import { ReportDialog } from '@/features/reporting/components/ReportDialog';
import { Button, ButtonLink } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';

/** Message / Save / Report for a room. Owners see a note instead of contact buttons. */
export function RoomActions({
  listingId,
  title,
  ownerFirstName,
  initiallySaved,
  isOwner,
}: {
  listingId: string;
  title: string;
  ownerFirstName: string;
  initiallySaved: boolean;
  isOwner: boolean;
}) {
  const [saved, setSaved] = useState(initiallySaved);
  const [saving, setSaving] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const chat = useStartConversation();
  const [live, setLive] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [liveError, setLiveError] = useState('');

  if (isOwner) {
    return (
      <div className="space-y-2">
        <FormAlert tone="info">This is your listing. People will message you about it in Messages.</FormAlert>
        <ButtonLink href={`/rooms/${listingId}/edit`} size="lg" fullWidth>
          Edit listing and photos
        </ButtonLink>
      </div>
    );
  }

  const toggleSave = async () => {
    setSaving(true);
    const next = !saved;
    setSaved(next);
    const res = await setListingSaved({ id: listingId, saved: next });
    if (!res.success) setSaved(!next);
    setSaving(false);
  };

  return (
    <div className="space-y-2">
      {chat.error && <FormAlert>{chat.error}</FormAlert>}
      <Button
        size="lg"
        icon={<MessageSquare className="size-4" aria-hidden />}
        isLoading={chat.isStarting}
        onClick={() => chat.start({ listingId })}
      >
        Message {ownerFirstName}
      </Button>
      <Button
        variant="secondary"
        size="lg"
        icon={<Heart className={`size-4 ${saved ? 'fill-red-500 text-red-500' : ''}`} aria-hidden />}
        onClick={toggleSave}
        disabled={saving}
        aria-pressed={saved}
      >
        {saved ? 'Saved' : 'Save listing'}
      </Button>
      {live === 'sent' ? (
        <p className="rounded-lg bg-brand-soft px-3 py-2 text-center text-xs text-brand-ink">
          Request sent. The owner will confirm, and you choose whether to be shown on this listing (Profile → Where you live).
        </p>
      ) : (
        <>
          <button
            type="button"
            disabled={live === 'busy'}
            onClick={async () => {
              setLive('busy');
              setLiveError('');
              const res = await requestResidency({ propertyId: listingId });
              if (res.success) setLive('sent');
              else { setLive('idle'); setLiveError(res.error); }
            }}
            className="flex w-full items-center justify-center py-1.5 text-sm text-muted hover:text-ink cursor-pointer disabled:opacity-50"
          >
            I live here
          </button>
          {liveError && <FormAlert>{liveError}</FormAlert>}
        </>
      )}
      <button
        type="button"
        onClick={() => setReportOpen(true)}
        className="flex w-full items-center justify-center gap-1.5 py-2 text-sm text-muted hover:text-danger cursor-pointer"
      >
        <Flag className="size-3.5" aria-hidden /> Report this listing
      </button>
      <ReportDialog open={reportOpen} onClose={() => setReportOpen(false)} targetType="listing" targetId={listingId} targetName={title} />
    </div>
  );
}
