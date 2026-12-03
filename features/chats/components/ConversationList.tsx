"use client";

import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { inputClasses } from '@/components/ui/Input';
import { listStamp } from '../lib/time';
import type { ChatThread } from '../types';

/** Left column: search plus one row per conversation, newest first. */
export function ConversationList({
  threads,
  activeId,
  onSelect,
}: {
  threads: ChatThread[];
  activeId: string | null;
  onSelect: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? threads.filter((t) => t.partner.name.toLowerCase().includes(q) || t.listing?.title.toLowerCase().includes(q)) : threads;
  }, [threads, query]);

  return (
    <div className="flex h-full flex-col">
      <div className="p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search messages"
            aria-label="Search conversations"
            className={`${inputClasses} pl-9`}
          />
        </div>
      </div>

      <ul className="min-h-0 flex-1 overflow-y-auto">
        {shown.map((t) => {
          const last = t.messages[t.messages.length - 1];
          const unread = t.messages.filter((m) => !m.mine && !m.read).length;
          return (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => onSelect(t.id)}
                aria-current={t.id === activeId}
                className={`flex w-full items-center gap-3 px-3 py-3 text-left cursor-pointer transition-colors ${
                  t.id === activeId ? 'bg-brand-soft' : 'hover:bg-canvas'
                }`}
              >
                <Avatar name={t.partner.name} src={t.partner.avatarUrl} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className={`truncate text-sm ${unread ? 'font-semibold text-ink' : 'font-medium text-ink'}`}>{t.partner.name}</span>
                    <span className="shrink-0 text-xs text-faint">{listStamp(last?.createdAt ?? t.lastAt)}</span>
                  </span>
                  {t.listing && <span className="block truncate text-xs text-brand">{t.listing.title}</span>}
                  <span className="flex items-center justify-between gap-2">
                    <span className={`truncate text-[13px] ${unread ? 'text-ink' : 'text-muted'}`}>
                      {last ? `${last.mine ? 'You: ' : ''}${last.text}` : 'No messages yet'}
                    </span>
                    {unread > 0 && (
                      <span className="flex min-w-5 shrink-0 items-center justify-center rounded-full bg-brand px-1.5 text-[11px] font-semibold text-white" aria-label={`${unread} unread`}>
                        {unread}
                      </span>
                    )}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
        {shown.length === 0 && <li className="p-6 text-center text-sm text-muted">{query ? 'No matches.' : 'No conversations yet.'}</li>}
      </ul>
    </div>
  );
}
