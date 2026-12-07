"use client";

import React from 'react';
import { useSearchParams } from 'next/navigation';
import { MessageSquare } from 'lucide-react';
import { EmptyState } from '@/components/common/EmptyState';
import { Button } from '@/components/ui/Button';
import { useChat } from '../hooks/useChat';
import { ConversationList } from './ConversationList';
import { ChatPanel } from './ChatPanel';

/** Messages screen: list and conversation side by side on desktop, one at a time on a phone. */
export function ChatView({ agreementsOn = false }: { agreementsOn?: boolean }) {
  const chat = useChat(useSearchParams().get('c'));

  if (chat.status === 'loading') {
    return <div className="h-[60vh] animate-pulse rounded-xl border border-line bg-canvas" aria-busy="true" aria-label="Loading messages" />;
  }
  if (chat.status === 'error') {
    return (
      <EmptyState
        icon={MessageSquare}
        title="Could not load your messages"
        description="Check your connection and try again."
        action={<Button fullWidth={false} onClick={() => chat.reload()}>Try again</Button>}
      />
    );
  }
  if (chat.threads.length === 0) {
    return (
      <EmptyState
        icon={MessageSquare}
        title="No messages yet"
        description="Open a room or a person and tap Message to start a conversation."
      />
    );
  }

  return (
    <div className="grid h-[calc(100dvh-9rem)] min-h-[28rem] overflow-hidden rounded-xl border border-line bg-white md:grid-cols-[20rem_1fr]">
      <div className={`min-h-0 border-r border-line ${chat.active ? 'hidden md:block' : ''}`}>
        <ConversationList threads={chat.threads} activeId={chat.active?.id ?? null} onSelect={chat.select} />
      </div>
      <div className={`min-h-0 ${chat.active ? '' : 'hidden md:block'}`}>
        {chat.active ? (
          <ChatPanel
            key={chat.active.id}
            thread={chat.active}
            sendError={chat.sendError}
            contactFiltered={chat.contactFiltered}
            agreementsOn={agreementsOn}
            onSend={chat.send}
            onRetry={chat.retry}
            onBack={() => chat.select(null)}
            onBlocked={() => chat.remove(chat.active!.id)}
          />
        ) : (
          <div className="flex h-full items-center justify-center p-6 text-sm text-muted">Select a conversation</div>
        )}
      </div>
    </div>
  );
}
