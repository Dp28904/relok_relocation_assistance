"use client";

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Ban, Flag, MessageSquare } from 'lucide-react';
import { useStartConversation } from '@/features/chats/hooks/useStartConversation';
import { ReportDialog } from '@/features/reporting/components/ReportDialog';
import { BlockDialog } from '@/features/reporting/components/BlockDialog';
import { Button } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';

/** Message / Report / Block for a person's profile. */
export function PersonActions({ userId, name }: { userId: string; name: string }) {
  const router = useRouter();
  const chat = useStartConversation();
  const [reportOpen, setReportOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const firstName = name.split(' ')[0];

  return (
    <div className="space-y-2">
      {chat.error && <FormAlert>{chat.error}</FormAlert>}
      <Button
        size="lg"
        icon={<MessageSquare className="size-4" aria-hidden />}
        isLoading={chat.isStarting}
        onClick={() => chat.start({ userId })}
      >
        Message {firstName}
      </Button>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" icon={<Flag className="size-4" aria-hidden />} onClick={() => setReportOpen(true)}>
          Report
        </Button>
        <Button variant="secondary" icon={<Ban className="size-4" aria-hidden />} onClick={() => setBlockOpen(true)}>
          Block
        </Button>
      </div>
      <ReportDialog open={reportOpen} onClose={() => setReportOpen(false)} targetType="user" targetId={userId} targetName={firstName} />
      <BlockDialog
        open={blockOpen}
        onClose={() => setBlockOpen(false)}
        userId={userId}
        userName={firstName}
        onBlocked={() => router.push('/home?tab=people')}
      />
    </div>
  );
}
