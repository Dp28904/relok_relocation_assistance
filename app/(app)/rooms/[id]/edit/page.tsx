import React from 'react';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getViewerId } from '@/lib/viewer';
import { PropertiesRepository } from '@/lib/repositories/properties.repository';
import { Id } from '@/lib/validators/common';
import { PageContainer, PageHeader } from '@/components/layout/PageContainer';
import { EditListingForm } from '@/features/post/components/EditListingForm';
import { StayTermsForm } from '@/features/post/components/StayTermsForm';
import { featureOn } from '@/lib/features';
import { one } from '@/lib/mappers';

export const metadata = { title: 'Edit listing · Relok' };
export const dynamic = 'force-dynamic';

/** Owners only. Anyone else, or a deleted listing, gets a 404. */
export default async function EditRoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!Id.safeParse(id).success) notFound();

  // The id comes from the verified token, so the listing query starts at once.
  const repo = createClient().then((db) => new PropertiesRepository(db));
  const [viewerId, room, location, staysOpen] = await Promise.all([
    getViewerId(),
    repo.then((r) => r.findById(id)).catch(() => null),
    repo.then((r) => r.location(id)).catch(() => null), // answers the owner only (migration 029)
    featureOn('stays'),
  ]);
  if (!viewerId || !room || room.owner_id !== viewerId || room.status === 'deleted') notFound();

  const photos = [...(room.property_images ?? [])]
    .sort((a, b) => a.display_order - b.display_order)
    .map((p) => ({ id: p.id, url: p.url, category: p.category }));

  return (
    <PageContainer width="narrow">
      <PageHeader title="Edit listing" description="Changes show up straight away. To change the type of place or its rules, post a new listing." />
      <EditListingForm
        listing={{
          id: room.id,
          title: room.title,
          description: room.description,
          rent: room.monthly_rent,
          deposit: room.security_deposit,
          maintenance: room.maintenance_fee,
          availableFrom: room.available_from,
          address: location?.address ?? '',
          status: room.status,
          needsPayment: room.needs_payment,
          details: room.details ?? {},
        }}
        photos={photos}
      />
      {staysOpen && (
        <div className="mt-6">
          <StayTermsForm propertyId={room.id} initial={one(room.stay_terms) ?? null} rent={room.monthly_rent} />
        </div>
      )}
    </PageContainer>
  );
}
