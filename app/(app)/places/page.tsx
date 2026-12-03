import React from 'react';
import { PageContainer } from '@/components/layout/PageContainer';
import { PlacesView } from '@/features/places/PlacesView';
import { getMyPlaces } from '@/actions/residents.actions';

export const metadata = {
  title: 'My places · Relok',
  description: 'Your places, who lives in them, and the services you offer.',
};

export const dynamic = 'force-dynamic';

export default async function PlacesPage() {
  // Fetched here with the same action the browser would call, so the page opens with its data.
  const initial = await getMyPlaces();
  return (
    <PageContainer>
      <PlacesView initial={initial} />
    </PageContainer>
  );
}
