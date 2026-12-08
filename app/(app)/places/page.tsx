import React from 'react';
import { PageContainer } from '@/components/layout/PageContainer';
import { PlacesView } from '@/features/places/PlacesView';
import { getMyPlaces } from '@/actions/residents.actions';
import { getViewer } from '@/lib/viewer';
import { createClient } from '@/lib/supabase/server';
import { viewerCompletion } from '@/lib/server/completion';
import { CompletionBanner } from '@/features/profile/CompletionBanner';

export const metadata = {
  title: 'My places · Relok',
  description: 'Your places, who lives in them, and the services you offer.',
};

export const dynamic = 'force-dynamic';

export default async function PlacesPage() {
  // Fetched here with the same action the browser would call, so the page opens with its data.
  // Owners and brokers start here, so the profile bar (ID checks first) shows here too.
  const viewer = await getViewer();
  const [initial, completion] = await Promise.all([
    getMyPlaces(),
    viewer ? createClient().then((db) => viewerCompletion(db, viewer)) : null,
  ]);
  return (
    <PageContainer>
      {completion && <CompletionBanner completion={completion} />}
      <PlacesView initial={initial} />
    </PageContainer>
  );
}
