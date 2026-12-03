import React, { Suspense } from 'react';
import { PageContainer, PageHeader } from '@/components/layout/PageContainer';
import { ChatView } from '@/features/chats/components/ChatView';

export const metadata = {
  title: 'Messages · Relok',
  description: 'Your conversations with owners and potential flatmates.',
};

export const dynamic = 'force-dynamic';

export default function ChatsPage() {
  return (
    <PageContainer>
      <PageHeader title="Messages" />
      <Suspense>
        <ChatView />
      </Suspense>
    </PageContainer>
  );
}
