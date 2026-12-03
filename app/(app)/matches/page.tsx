import React from 'react';
import { redirect } from 'next/navigation';
import { PageContainer } from '@/components/layout/PageContainer';
import { MatchesView } from '@/features/matches/MatchesView';
import { getViewer } from '@/lib/viewer';
import { areaMentioned } from '@/lib/geo';

export const metadata = {
  title: 'Matches · Relok',
  description: 'Roommates ranked by how well your preferences fit.',
};

export const dynamic = 'force-dynamic';

export default async function MatchesPage() {
  const viewer = await getViewer();
  if (viewer?.role === 'owner') redirect('/places'); // owners are not looking for a roommate

  return (
    <PageContainer>
      <MatchesView home={{ city: viewer?.city ?? 'Ahmedabad', area: areaMentioned(viewer?.city ?? 'Ahmedabad', viewer?.locality) }} />
    </PageContainer>
  );
}
