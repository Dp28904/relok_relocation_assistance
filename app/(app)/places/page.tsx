import React from 'react';
import { PageContainer } from '@/components/layout/PageContainer';
import { PlacesView } from '@/features/places/PlacesView';

export const metadata = {
  title: 'My places · Relok',
  description: 'Your places, who lives in them, and the services you offer.',
};

export const dynamic = 'force-dynamic';

export default function PlacesPage() {
  return (
    <PageContainer>
      <PlacesView />
    </PageContainer>
  );
}
