import React, { Suspense } from 'react';
import { PageContainer, PageHeader } from '@/components/layout/PageContainer';
import { ChatView } from '@/features/chats/components/ChatView';
import { featureOn } from '@/lib/features';

export const metadata = {
  title: 'Messages · Relok',
  description: 'Your conversations with owners and potential flatmates.',
};

export const dynamic = 'force-dynamic';

export default async function ChatsPage() {
  const agreementsOn = await featureOn('agreements');
  return (
    <PageContainer>
      <PageHeader title="Messages" />
      <Suspense>
        <ChatView agreementsOn={agreementsOn} />
      </Suspense>
    </PageContainer>
  );
}
