import React from 'react';
import { PageContainer } from '@/components/layout/PageContainer';
import { MatchesView } from '@/features/matches/MatchesView';

export const metadata = {
  title: 'Matches · Relok',
  description: 'Roommates ranked by how well your preferences fit.',
};

export const dynamic = 'force-dynamic';

export default function MatchesPage() {
  return (
    <PageContainer>
      <MatchesView />
    </PageContainer>
  );
}
