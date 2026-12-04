import React from 'react';
import { redirect } from 'next/navigation';
import { PageContainer } from '@/components/layout/PageContainer';
import { MatchesView } from '@/features/matches/MatchesView';
import { getViewer } from '@/lib/viewer';
import { areaMentioned } from '@/lib/geo';
import { DEFAULT_CITY } from '@/lib/cities';
import { knownArea } from '@/lib/geo';
import { searchRoommates } from '@/actions/profile.actions';
import { createClient } from '@/lib/supabase/server';
import { viewerCompletion } from '@/lib/server/completion';
import { CompletionBanner } from '@/features/profile/CompletionBanner';

export const metadata = {
  title: 'Matches · Relok',
  description: 'Roommates ranked by how well your preferences fit.',
};

export const dynamic = 'force-dynamic';

export default async function MatchesPage() {
  const viewer = await getViewer();
  if (viewer?.role === 'owner') redirect('/places'); // owners are not looking for a roommate

  const city = viewer?.city ?? DEFAULT_CITY;
  const home = { city, area: areaMentioned(city, viewer?.locality) };
  // First results fetched on the server (same action the browser would call): no second request after the page opens.
  const area = knownArea(city, home.area) ?? '';
  const [result, completion] = await Promise.all([
    searchRoommates({ city, area: area || undefined, limit: 50 }),
    viewer ? createClient().then((db) => viewerCompletion(db, viewer)) : null,
  ]);

  return (
    <PageContainer>
      {completion && <CompletionBanner completion={completion} />}
      <MatchesView home={home} initial={{ city, area, result }} />
    </PageContainer>
  );
}
