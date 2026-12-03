import React, { Suspense } from 'react';
import { PageContainer } from '@/components/layout/PageContainer';
import { MarketplaceView } from '@/features/marketplace/components/MarketplaceView';

export const metadata = {
  title: 'Explore · Relok',
  description: 'Rooms for rent and people looking for roommates.',
};

export const dynamic = 'force-dynamic';

export default function HomePage() {
  return (
    <PageContainer>
      <Suspense>
        <MarketplaceView />
      </Suspense>
    </PageContainer>
  );
}
