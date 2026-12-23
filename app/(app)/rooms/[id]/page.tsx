import React, { cache } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Check, MapPin, ShieldCheck } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getViewer, getViewerId } from '@/lib/viewer';
import { PropertiesRepository } from '@/lib/repositories/properties.repository';
import { Id } from '@/lib/validators/common';
import { NotFoundError } from '@/lib/errors';
import { one } from '@/lib/mappers';
import { rupees, shortDate, monthYear, FOOD } from '@/lib/format';
import { PageContainer } from '@/components/layout/PageContainer';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { RoomActions } from '@/features/marketplace/components/RoomActions';
import { RoomGallery } from '@/features/marketplace/components/RoomGallery';
import { kindName, placeFacts, POSTED_BY, SERVICES } from '@/lib/listing-options';
import { HOUSEKEEPING, STAY_INCLUDES, stayLength } from '@/lib/stays';
import { minutesFromArea, WORKPLACES } from '@/lib/commute';
import { featureOn } from '@/lib/features';
import { BookVisitButton } from '@/features/visits/BookVisitButton';

export const dynamic = 'force-dynamic';

const ROOM_TYPE: Record<string, string> = {
  PG: 'PG (shared)',
  Hostel: 'Hostel',
  Apartment: 'Entire flat',
  'Independent Room': 'Private room',
  'Co-Living': 'Shared room (co-living)',
};

/**
 * One database query (the saved state is embedded in it) that starts immediately, without waiting
 * for the app shell. cache() lets generateMetadata and the page share the same result.
 */
const loadRoom = cache(async (id: string) => {
  if (!Id.safeParse(id).success) return null;
  try {
    const db = await createClient();
    // Four independent reads, started together: the listing, who is signed in, who lives there, and the
    // exact address (null unless the viewer is the owner or staff: migration 029).
    const repo = new PropertiesRepository(db);
    const [room, viewerId, residents, location] = await Promise.all([
      repo.findById(id),
      getViewerId(),
      db.rpc('listing_residents', { p_property_id: id }),
      repo.location(id).catch(() => null),
    ]);
    return {
      room,
      saved: (room.favorites?.length ?? 0) > 0,
      viewerId,
      address: location?.address ?? null,
      residents: (residents.data ?? []) as { profile_id: string; first_name: string; occupation: string | null; move_in: string | null }[],
    };
  } catch (e) {
    // Only a missing (or hidden) one is a 404. A database problem shows the error page, with a way to try again.
    if (e instanceof NotFoundError) return null;
    throw e;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const data = await loadRoom((await params).id);
  return { title: data ? `${data.room.title}` : 'Room not found' };
}

export default async function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const data = await loadRoom((await params).id);
  if (!data) notFound();
  const { room, saved, viewerId, residents, address } = data;
  const db = await createClient();
  const [visitsOpen, viewer, ownerVerified, ownerIdVerified, broker] = await Promise.all([
    featureOn('visits'), getViewer(),
    db.rpc('listing_owner_verified', { p_property: room.id }).then((r) => r.data === true),
    db.rpc('is_verified', { p_user: room.owner_id, p_kind: 'identity' }).then((r) => r.data === true),
    db.rpc('listing_broker', { p_property: room.id }).then((r) => r.data as { brokerage_months: number; verified: boolean; owner_consent: boolean } | null),
  ]);

  const owner = one(room.owner);
  const gallery: { url: string; category: string | null }[] = [...(room.property_images ?? [])]
    .sort((a, b) => a.display_order - b.display_order)
    .map((i) => ({ url: i.url, category: i.category ?? null }));
  const amenities: string[] = (room.property_amenities ?? []).map((pa) => one(pa.amenities)?.name).filter((n): n is string => !!n);
  const isOwner = room.owner_id === viewerId;
  // The app shell already loaded the viewer (cached), so this costs nothing. Owners came from My places.
  const ownerView = isOwner && (await getViewer())?.role === 'owner';
  const ownerName: string = owner?.full_name ?? 'the owner';
  const postedBy = room.details?.postedBy;
  const postedByLabel = POSTED_BY.find((o) => o.key === postedBy)?.label;
  const services = SERVICES.filter((o) => room.details?.services?.includes(o.key));
  const tenantPosted = postedBy === 'tenant';
  const stay = one(room.stay_terms);
  // The three nearest workplaces, from the area (never the address).
  const commutes = room.locality
    ? WORKPLACES.map((w) => ({ name: w.name, minutes: minutesFromArea(room.city, room.locality, w) }))
        .filter((c): c is { name: string; minutes: number } => c.minutes !== null && c.minutes <= 60)
        .sort((a, b) => a.minutes - b.minutes)
        .slice(0, 3)
    : [];

  const facts = [
    ['Monthly rent', rupees(room.monthly_rent)],
    ['Security deposit', rupees(room.security_deposit)],
    ['Maintenance', room.maintenance_fee ? `${rupees(room.maintenance_fee)} /month` : 'Included'],
    ['Available from', shortDate(room.available_from)],
    ['Room type', ROOM_TYPE[room.property_type] ?? room.property_type],
    ['Furnishing', room.furnished === 'Full' ? 'Fully furnished' : room.furnished === 'Semi' ? 'Semi-furnished' : 'Unfurnished'],
    ['Bedrooms', String(room.bedrooms)],
    ['Bathrooms', String(room.bathrooms)],
    ...(room.size_sqft ? [['Size', `${room.size_sqft} sq ft`]] : []),
  ];

  const rules = [
    ['Who can stay', room.gender_preference === 'Any' ? 'Anyone' : `${room.gender_preference} only`],
    ['Food', FOOD[room.food_preference] ?? room.food_preference],
    ['Smoking', room.smoking_allowed ? 'Allowed' : 'Not allowed'],
    ['Pets', room.pets_allowed ? 'Allowed' : 'Not allowed'],
    ['Parking', room.parking ? 'Available' : 'Not available'],
    ['Balcony', room.balcony ? 'Yes' : 'No'],
  ];

  return (
    <PageContainer>
      <Link href={ownerView ? '/places' : '/home'} className="inline-flex w-fit items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden /> {ownerView ? 'Back to My places' : 'Back to Explore'}
      </Link>

      {(room.status !== 'active' || room.moderation_hidden) && isOwner && (
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone="warn">
            {room.moderation_hidden
              ? 'Hidden by Relok moderators'
              : room.needs_payment
                ? 'Waiting for its payment: not live yet'
                : `This listing is ${room.status}`}{' '}
            · only you can see it
          </Badge>
          {room.needs_payment && !room.moderation_hidden && (
            <Link href="/places" className="text-sm font-medium text-brand hover:underline">
              Pay in My places
            </Link>
          )}
        </div>
      )}

      <RoomGallery photos={gallery} title={room.title} />

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_340px]">
        <div className="space-y-8">
          <div>
            <div className="flex flex-wrap gap-2">
              <Badge tone="brand">{kindName(room.details, room.gender_preference) || ROOM_TYPE[room.property_type] || room.property_type}</Badge>
              <Badge>Available {shortDate(room.available_from)}</Badge>
            </div>
            {broker && (
              <p className="mt-3 text-sm text-body">
                Listed by a {broker.verified ? 'verified ' : ''}broker{broker.owner_consent ? ' with the owner\u2019s consent' : ''} ·{' '}
                {Number(broker.brokerage_months) === 0 ? 'no brokerage' : `brokerage ${broker.brokerage_months} month${Number(broker.brokerage_months) === 1 ? '' : 's'} of rent`}
              </p>
            )}
            {(ownerVerified || ownerIdVerified) && (
              <p className="mt-3 flex flex-wrap gap-1.5">
                {ownerVerified && <Badge tone="brand"><ShieldCheck className="size-3" aria-hidden /> Owner verified</Badge>}
                {ownerIdVerified && <Badge tone="brand"><ShieldCheck className="size-3" aria-hidden /> ID verified</Badge>}
              </p>
            )}
            <h1 className="mt-3 text-2xl font-semibold tracking-tight text-ink">{room.title}</h1>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
              <MapPin className="size-4" aria-hidden />
              {room.locality ? `${room.locality}, ` : ''}
              {room.city}
            </p>
          </div>

          <section aria-labelledby="facts">
            <h2 id="facts" className="text-base font-semibold text-ink">Key details</h2>
            {address ? (
              <p className="mt-3 rounded-lg border border-line bg-white p-3.5 text-sm">
                <span className="block text-xs text-muted">{isOwner ? 'Address (only you and Relok staff can see it)' : viewer?.isStaff ? 'Address (staff view)' : 'Address, shared for your confirmed visit'}</span>
                <span className="mt-1 block whitespace-pre-line break-words font-medium text-ink">{address}</span>
              </p>
            ) : (
              <p className="mt-3 flex gap-2.5 rounded-lg border border-line bg-white p-3.5 text-sm">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
                <span>
                  <span className="block font-medium text-ink">
                    {room.locality ? `${room.locality}, ` : ''}{room.city}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted">
                    The exact address is kept private to protect the owner. {visitsOpen ? 'It opens here 3 hours before a confirmed visit.' : `Message ${ownerName} to arrange a visit.`}
                  </span>
                </span>
              </p>
            )}
            <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {facts.map(([label, value]) => (
                <div key={label} className="rounded-lg border border-line bg-white p-3.5">
                  <dt className="text-xs text-muted">{label}</dt>
                  <dd className="mt-1 text-sm font-medium text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          {stay && (
            <section aria-labelledby="stay" className="rounded-xl border border-brand/20 bg-brand-soft/40 p-4">
              <h2 id="stay" className="text-base font-semibold text-ink">Furnished monthly stay</h2>
              <p className="mt-1 text-sm text-body">
                {rupees(stay.monthly_price)} a month, all-inclusive · {stayLength(stay)} · {stay.furnished_level === 'full' ? 'fully furnished' : 'semi-furnished'}
              </p>
              <ul className="mt-3 flex flex-wrap gap-1.5 text-xs">
                {stay.includes.filter((k) => !(k === 'housekeeping' && stay.housekeeping !== 'none')).map((k) => (
                  <li key={k} className="rounded-md bg-white px-2 py-1 text-ink ring-1 ring-line">Includes {STAY_INCLUDES.find((i) => i.key === k)?.label.toLowerCase() ?? k}</li>
                ))}
                {stay.wifi_mbps && <li className="rounded-md bg-white px-2 py-1 text-ink ring-1 ring-line">Wi-Fi {stay.wifi_mbps} Mbps</li>}
                {stay.power_backup && <li className="rounded-md bg-white px-2 py-1 text-ink ring-1 ring-line">Power backup</li>}
                {stay.housekeeping !== 'none' && <li className="rounded-md bg-white px-2 py-1 text-ink ring-1 ring-line">Housekeeping {HOUSEKEEPING.find((h) => h.key === stay.housekeeping)?.label.toLowerCase()}</li>}
                {stay.kitchen && <li className="rounded-md bg-white px-2 py-1 text-ink ring-1 ring-line">Kitchen</li>}
                {stay.gst_invoice && <li className="rounded-md bg-white px-2 py-1 text-ink ring-1 ring-line">GST invoice for your company</li>}
                {stay.foreign_guests_ok && <li className="rounded-md bg-white px-2 py-1 text-ink ring-1 ring-line">Foreign guests welcome</li>}
              </ul>
            </section>
          )}

          {commutes.length > 0 && (
            <section aria-labelledby="commute">
              <h2 id="commute" className="text-base font-semibold text-ink">Getting to work</h2>
              <ul className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
                {commutes.map((c) => (
                  <li key={c.name} className="rounded-lg border border-line bg-white p-3">
                    <span className="block text-ink">About {c.minutes} min</span>
                    <span className="block text-xs text-muted">to {c.name}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-xs text-faint">Rough driving times from the centre of {room.locality}, not from the exact address.</p>
            </section>
          )}

          {placeFacts(room.details, room.gender_preference).filter(([l]) => l !== 'Type').length > 0 && (
            <section aria-labelledby="place">
              <h2 id="place" className="text-base font-semibold text-ink">About the place</h2>
              <dl className="mt-3 divide-y divide-line rounded-xl border border-line bg-white">
                {placeFacts(room.details, room.gender_preference)
                  .filter(([l]) => l !== 'Type')
                  .map(([label, value]) => (
                    <div key={label} className="flex justify-between gap-4 px-4 py-3 text-sm">
                      <dt className="text-muted">{label}</dt>
                      <dd className="text-right font-medium text-ink">{value}</dd>
                    </div>
                  ))}
              </dl>
            </section>
          )}

          <section aria-labelledby="about">
            <h2 id="about" className="text-base font-semibold text-ink">Description</h2>
            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-body">{room.description}</p>
          </section>

          {services.length > 0 && (
            <section aria-labelledby="services">
              <h2 id="services" className="text-base font-semibold text-ink">Services provided</h2>
              <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {services.map((o) => (
                  <li key={o.key} className="flex items-center gap-2 text-sm text-body">
                    <Check className="size-4 text-brand" aria-hidden /> {o.label}
                  </li>
                ))}
              </ul>
              {room.details?.servicesNote && <p className="mt-3 text-sm text-body">{room.details.servicesNote}</p>}
            </section>
          )}

          <section aria-labelledby="people">
            <h2 id="people" className="text-base font-semibold text-ink">{tenantPosted ? 'Who you would be sharing with' : 'Who lives here'}</h2>
            {residents.length > 0 ? (
              <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {residents.map((r) => (
                  <li key={r.profile_id}>
                    <Link href={`/roommates/${r.profile_id}`} prefetch={false} className="flex items-center gap-3 rounded-xl border border-line bg-white p-3.5 transition-shadow hover:shadow-sm">
                      <Avatar name={r.first_name} />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-ink">{r.first_name}</span>
                        <span className="block truncate text-xs text-muted">
                          {[r.occupation, r.move_in ? `here since ${monthYear(r.move_in)}` : null].filter(Boolean).join(' · ') || 'View profile'}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted">
                No one has chosen to be shown here. {room.details?.residents?.count ? 'The details above say how many people live here.' : 'Ask the owner who else lives in the place before you decide.'}
              </p>
            )}
            <p className="mt-2 text-xs text-faint">Only people who agreed are shown, with their first name and what they do.</p>
          </section>

          {amenities.length > 0 && (
            <section aria-labelledby="amenities">
              <h2 id="amenities" className="text-base font-semibold text-ink">Amenities</h2>
              <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {amenities.map((a) => (
                  <li key={a} className="flex items-center gap-2 text-sm text-body">
                    <Check className="size-4 text-brand" aria-hidden /> {a}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {room.details?.landlordNote && (
            <section aria-labelledby="landlord">
              <h2 id="landlord" className="text-base font-semibold text-ink">About the owner</h2>
              <p className="mt-2 whitespace-pre-line rounded-xl border border-line bg-white p-4 text-sm leading-relaxed text-body">{room.details.landlordNote}</p>
              <p className="mt-1.5 text-xs text-faint">Written by {ownerName}, who lives here. Not verified by Relok.</p>
            </section>
          )}

          <section aria-labelledby="rules">
            <h2 id="rules" className="text-base font-semibold text-ink">House rules</h2>
            <dl className="mt-3 divide-y divide-line rounded-xl border border-line bg-white">
              {rules.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 px-4 py-3 text-sm">
                  <dt className="text-muted">{label}</dt>
                  <dd className="font-medium text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section aria-labelledby="before" className="rounded-xl border border-line bg-canvas p-5">
            <h2 id="before" className="flex items-center gap-2 text-base font-semibold text-ink">
              <ShieldCheck className="size-4 text-brand" aria-hidden /> Before you decide
            </h2>
            <ul className="mt-3 space-y-2 text-sm text-body">
              <li>See the place in person, in daylight, and meet the people you would be living with.</li>
              <li>
                Ask how the deposit ({rupees(room.security_deposit)}) is returned and when.
                {room.details?.agreement === true ? ' A rent agreement is provided.' : room.details?.agreement === false ? ' No rent agreement is offered, so ask for one in writing.' : ' Ask for a written rent agreement.'}
              </li>
              {room.maintenance_fee ? <li>Maintenance is {rupees(room.maintenance_fee)} a month on top of the rent.</li> : null}
              {services.length > 0 && room.details?.servicesNote ? <li>Services may cost extra: {room.details.servicesNote}</li> : null}
              <li>Do not pay anyone before visiting. Relok never asks for payment. <Link href="/safety" className="text-brand underline">Safety tips</Link></li>
            </ul>
          </section>
        </div>

        {/* Sticky summary with actions */}
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <div className="space-y-5 rounded-xl border border-line bg-white p-5">
            <div>
              <p className="text-2xl font-semibold text-ink">
                {rupees(room.monthly_rent)}
                <span className="text-sm font-normal text-muted"> /month</span>
              </p>
              <p className="mt-0.5 text-sm text-muted">Deposit {rupees(room.security_deposit)}</p>
            </div>

            <div className="flex items-center gap-3 border-y border-line py-4">
              <Avatar name={ownerName} src={owner?.avatar_url} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-ink">{ownerName}</p>
                <p className="text-xs text-muted">
                  {postedByLabel ? `${postedBy === 'tenant' ? 'Lives here' : postedBy === 'owner' ? 'Owner' : 'Manager'} · ` : ''}On Relok since {monthYear(owner?.created_at)}
                </p>
              </div>
            </div>

            <RoomActions
              listingId={room.id}
              title={room.title}
              ownerFirstName={ownerName.split(' ')[0]}
              initiallySaved={saved}
              isOwner={isOwner}
            />
            {!isOwner && visitsOpen && <div className="mt-2"><BookVisitButton listingId={room.id} ownerFirstName={ownerName.split(' ')[0]} /></div>}
          </div>

          <p className="mt-4 flex gap-2 rounded-xl border border-line bg-white p-4 text-xs text-muted">
            <ShieldCheck className="size-4 shrink-0 text-brand" aria-hidden />
            Visit before paying anything. Never send a token amount or deposit online to someone you haven&apos;t met.{' '}
            <Link href="/safety" className="whitespace-nowrap text-brand hover:underline">
              Safety tips
            </Link>
          </p>
        </aside>
      </div>
    </PageContainer>
  );
}
