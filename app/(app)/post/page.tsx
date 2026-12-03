import React from 'react';
import { PageContainer } from '@/components/layout/PageContainer';
import { PostingWizard } from '@/features/post/components/PostingWizard';

export const metadata = {
  title: 'Post a room · Relok',
  description: 'List a room or flat. Only rent and area are required.',
};

export const dynamic = 'force-dynamic';

/** `?as=owner` or `?as=tenant` (sent from onboarding) pre-selects who is posting. */
export default async function PostPage({ searchParams }: { searchParams: Promise<{ as?: string }> }) {
  const { as } = await searchParams;
  return (
    <PageContainer>
      <PostingWizard postedBy={as === 'owner' || as === 'tenant' ? as : undefined} />
    </PageContainer>
  );
}
