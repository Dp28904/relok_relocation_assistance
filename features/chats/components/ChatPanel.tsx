"use client";

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, CheckCheck, Flag, Home, Send, ShieldOff, TriangleAlert } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { FormAlert } from '@/components/ui/Input';
import { ReportDialog } from '@/features/reporting/components/ReportDialog';
import { BlockDialog } from '@/features/reporting/components/BlockDialog';
import { rupees } from '@/lib/format';
import { clock, dayLabel, sameDay } from '../lib/time';
import { hasContactDetails } from '@/lib/contact-filter';
import { StartAgreementButton } from '@/features/agreements/StartAgreementButton';
import { MAX_MESSAGE_LENGTH, type ChatMessage, type ChatThread } from '../types';

function Bubble({ m, onRetry }: { m: ChatMessage; onRetry: () => void }) {
  return (
    <div className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-sm ${m.mine ? 'rounded-br-md bg-brand text-white' : 'rounded-bl-md bg-canvas text-ink'}`}>
        <p className="whitespace-pre-wrap break-words">{m.text}</p>
        {m.masked && (
          <p className={`mt-1 text-[11px] ${m.mine ? 'text-white/80' : 'text-muted'}`}>
            {m.mine ? 'Relok hid your contact details to keep both of you safe. They can be shared after a confirmed visit.' : 'Contact details were hidden by Relok.'}
          </p>
        )}
        <p className={`mt-0.5 flex items-center justify-end gap-1 text-[11px] ${m.mine ? 'text-white/75' : 'text-faint'}`}>
          {m.state === 'failed' ? (
            <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 font-medium underline cursor-pointer">
              <TriangleAlert className="size-3" aria-hidden /> Not sent. Tap to retry
            </button>
          ) : (
            <>
              {m.state === 'sending' ? 'Sending…' : clock(m.createdAt)}
              {m.mine && m.state === 'sent' && (m.read ? <CheckCheck className="size-3" aria-label="Seen" /> : <Check className="size-3" aria-label="Sent" />)}
            </>
          )}
        </p>
      </div>
    </div>
  );
}

/** One conversation: who, what it is about, the messages and the box to reply. */
export function ChatPanel({
  thread,
  sendError,
  contactFiltered = false,
  agreementsOn = false,
  onSend,
  onRetry,
  onBack,
  onBlocked,
}: {
  thread: ChatThread;
  sendError: string;
  /** Contact details are hidden in this chat (migration 030): warn while typing one. */
  contactFiltered?: boolean;
  /** Rent agreements are on (migration 038): a listing chat offers "Start rent agreement". */
  agreementsOn?: boolean;
  onSend: (text: string) => void;
  onRetry: (id: string) => void;
  onBack: () => void;
  onBlocked: () => void;
}) {
  const [draft, setDraft] = useState('');
  const [reportOpen, setReportOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const { partner, listing, messages } = thread;

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, thread.id]);

  const submit = () => {
    const text = draft.trim();
    if (!text || text.length > MAX_MESSAGE_LENGTH) return;
    onSend(text);
    setDraft('');
  };

  const left = MAX_MESSAGE_LENGTH - draft.length;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-3 border-b border-line px-3 py-2.5">
        <button type="button" onClick={onBack} aria-label="Back to conversations" className="rounded-md p-1.5 text-muted hover:bg-canvas md:hidden cursor-pointer">
          <ArrowLeft className="size-5" aria-hidden />
        </button>
        <Link href={`/roommates/${partner.profileId}`} prefetch={false} className="flex min-w-0 flex-1 items-center gap-3">
          <Avatar name={partner.name} src={partner.avatarUrl} />
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-ink">{partner.name}</span>
            <span className="block truncate text-xs text-muted">{[partner.occupation, partner.city].filter(Boolean).join(' · ') || 'View profile'}</span>
          </span>
        </Link>
        <button type="button" onClick={() => setReportOpen(true)} className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-muted hover:bg-canvas hover:text-danger cursor-pointer">
          <Flag className="size-3.5" aria-hidden /> Report
        </button>
        <button type="button" onClick={() => setBlockOpen(true)} className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-muted hover:bg-canvas hover:text-danger cursor-pointer">
          <ShieldOff className="size-3.5" aria-hidden /> Block
        </button>
      </header>

      {listing && (
        <Link href={`/rooms/${listing.id}`} prefetch={false} className="flex items-center gap-3 border-b border-line bg-canvas px-3 py-2 text-sm hover:bg-brand-soft/40">
          <Home className="size-4 shrink-0 text-brand" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-ink">{listing.title}</span>
          <span className="shrink-0 text-muted">{rupees(listing.rent)}/mo</span>
        </Link>
      )}
      {listing && agreementsOn && (
        <div className="flex items-center justify-between gap-3 border-b border-line px-3 py-2 text-xs text-muted">
          <span>Agreed on the place? Make the rent agreement here: terms, fee and Aadhaar e-sign in one place.</span>
          <StartAgreementButton propertyId={listing.id} otherUserId={partner.userId} />
        </div>
      )}

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-4" role="log" aria-live="polite">
        <p className="mx-auto max-w-sm pb-2 text-center text-xs text-faint">
          Relok never asks for payment. See the place in person before you pay anyone anything.
        </p>
        {messages.map((m, i) => (
          <React.Fragment key={m.id}>
            {(i === 0 || !sameDay(messages[i - 1].createdAt, m.createdAt)) && (
              <p className="py-1 text-center text-xs font-medium text-faint">{dayLabel(m.createdAt)}</p>
            )}
            <Bubble m={m} onRetry={() => onRetry(m.id)} />
          </React.Fragment>
        ))}
        {messages.length === 0 && <p className="py-10 text-center text-sm text-muted">Say hello to {partner.name.split(' ')[0]}.</p>}
        <div ref={bottom} />
      </div>

      {sendError && <div className="px-3 pb-2"><FormAlert>{sendError}</FormAlert></div>}
      {contactFiltered && hasContactDetails(draft) && (
        <p role="status" className="mx-3 mb-2 rounded-lg bg-canvas px-3 py-2 text-xs text-muted">
          Phone numbers, emails and WhatsApp links are hidden in this chat until a visit is confirmed. Keep talking here: Relok can help only with deals made through Relok.
        </p>
      )}

      <form
        onSubmit={(e) => { e.preventDefault(); submit(); }}
        className="flex items-end gap-2 border-t border-line p-3"
      >
        <label className="flex-1">
          <span className="sr-only">Message</span>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
            }}
            rows={1}
            placeholder="Write a message"
            className="max-h-32 w-full resize-none rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
          />
          {left < 200 && <span className={`text-xs ${left < 0 ? 'text-danger' : 'text-faint'}`}>{left} characters left</span>}
        </label>
        <button
          type="submit"
          disabled={!draft.trim() || left < 0}
          aria-label="Send message"
          className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand text-white transition-opacity disabled:opacity-40 cursor-pointer"
        >
          <Send className="size-4" aria-hidden />
        </button>
      </form>

      <ReportDialog open={reportOpen} onClose={() => setReportOpen(false)} targetType="user" targetId={partner.userId} targetName={partner.name} />
      <BlockDialog open={blockOpen} onClose={() => setBlockOpen(false)} userId={partner.userId} userName={partner.name} onBlocked={onBlocked} />
    </div>
  );
}
