import React, { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { PageContainer } from '@/components/layout/PageContainer';
import { MarketplaceView } from '@/features/marketplace/components/MarketplaceView';
import { getViewer } from '@/lib/viewer';
import { areaMentioned } from '@/lib/geo';
import { DEFAULT_CITY, openCity } from '@/lib/cities';
import { getMarketplaceData } from '@/actions/marketplace.actions';
import { exploreStart } from '@/features/marketplace/lib/query';
import { createClient } from '@/lib/supabase/server';
import { viewerCompletion } from '@/lib/server/completion';
import { CompletionBanner } from '@/features/profile/CompletionBanner';
import { featureOn } from '@/lib/features';

export const metadata = {
  title: 'Explore · Relok',
  description: 'Rooms for rent and people looking for roommates.',
};

export const dynamic = 'force-dynamic';

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // The app shell already loaded the viewer (cached), so this costs nothing.
  const viewer = await getViewer();
  // Owners list places, they do not search for one: their home is My places.
  if (viewer?.role === 'owner' || viewer?.role === 'broker') redirect('/places');

  // Explore and Matches open on an open city: a member whose profile says Ahmedabad (coming soon) starts in
  // Gandhinagar, with no area chosen (their area belongs to the other city).
  const city = openCity(viewer?.city ?? DEFAULT_CITY);
  const home = { city, area: city === viewer?.city ? areaMentioned(city, viewer?.locality) : null };
  // Fetch the first results here, with the same action the browser would call, so the page arrives with its
  // rooms in it instead of loading them in a second request after it opens.
  const sp = await searchParams;
  const start = exploreStart((k) => (Array.isArray(sp[k]) ? sp[k]![0] : (sp[k] as string | undefined)), home);
  const [result, completion, requestOpen] = await Promise.all([
    getMarketplaceData({ city: start.city, area: start.area || undefined, roomType: start.roomType || undefined }),
    viewer ? createClient().then((db) => viewerCompletion(db, viewer)) : null,
    featureOn('relocate'),
  ]);

  return (
    <PageContainer>
      {completion && <CompletionBanner completion={completion} />}
      <Suspense>
        <MarketplaceView home={home} initial={{ ...start, result }} requestOpen={requestOpen} />
      </Suspense>
    </PageContainer>
  );
}
