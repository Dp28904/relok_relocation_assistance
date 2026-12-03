import React, { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { PageContainer } from '@/components/layout/PageContainer';
import { MarketplaceView } from '@/features/marketplace/components/MarketplaceView';
import { getViewer } from '@/lib/viewer';
import { areaMentioned } from '@/lib/geo';
import { DEFAULT_CITY } from '@/lib/cities';

export const metadata = {
  title: 'Explore · Relok',
  description: 'Rooms for rent and people looking for roommates.',
};

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  // The app shell already loaded the viewer (cached), so this costs nothing.
  const viewer = await getViewer();
  // Owners list places, they do not search for one: their home is My places.
  if (viewer?.role === 'owner') redirect('/places');

  return (
    <PageContainer>
      <Suspense>
        <MarketplaceView home={{ city: viewer?.city ?? DEFAULT_CITY, area: areaMentioned(viewer?.city ?? DEFAULT_CITY, viewer?.locality) }} />
      </Suspense>
    </PageContainer>
  );
}
