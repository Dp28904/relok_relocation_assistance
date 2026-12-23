"use client";

/* Edit an existing listing: details, status and photos. Every text field is free-form. */
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2, Plus, Star, X } from 'lucide-react';
import {
  addPropertyImages, deletePropertyImage, reorderPropertyImages, updateProperty,
} from '@/actions/property.actions';
import { uploadImage, looksLikeImage } from '@/lib/storage/upload';
import { Button } from '@/components/ui/Button';
import { FormAlert, Input, inputClasses } from '@/components/ui/Input';
import { parseAmount, PHOTO_SECTIONS } from '../lib/form';
import { rupees } from '@/lib/format';
import { SERVICES, type ListingDetails } from '@/lib/listing-options';

interface Photo {
  id: string;
  url: string;
  category: string | null;
}

interface Listing {
  id: string;
  title: string;
  description: string;
  rent: number;
  deposit: number;
  maintenance: number | null;
  availableFrom: string;
  address: string;
  status: string;
  /** Paid listings: waiting for its payment, so it cannot be switched on here. */
  needsPayment?: boolean;
  details: ListingDetails;
}

/** Keeps every other detail as it was and sets the three this form edits (removing the empty ones). */
function mergeDetails(
  current: ListingDetails,
  edit: { services: string[]; servicesNote: string; landlordNote: string }
): ListingDetails {
  const next: ListingDetails = { ...current };
  if (edit.services.length) next.services = edit.services; else delete next.services;
  if (edit.servicesNote.trim()) next.servicesNote = edit.servicesNote.trim(); else delete next.servicesNote;
  if (edit.landlordNote.trim()) next.landlordNote = edit.landlordNote.trim(); else delete next.landlordNote;
  return next;
}

const NETWORK_ERROR = 'Could not reach the server. Check your connection and try again.';

const textarea =
  'w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15';

export function EditListingForm({ listing, photos: initialPhotos }: { listing: Listing; photos: Photo[] }) {
  const router = useRouter();
  const [f, setF] = useState({
    title: listing.title,
    description: listing.description,
    rent: String(listing.rent),
    deposit: String(listing.deposit),
    maintenance: listing.maintenance != null ? String(listing.maintenance) : '',
    availableFrom: listing.availableFrom,
    address: listing.address,
  });
  const [active, setActive] = useState(listing.status === 'active');
  const [services, setServices] = useState<string[]>(listing.details.services ?? []);
  const [servicesNote, setServicesNote] = useState(listing.details.servicesNote ?? '');
  const [landlordNote, setLandlordNote] = useState(listing.details.landlordNote ?? '');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  const [photos, setPhotos] = useState<Photo[]>(initialPhotos);
  // router.refresh() brings the saved photos (with their ids) without losing what is typed in the form.
  useEffect(() => setPhotos(initialPhotos), [initialPhotos]);
  const [category, setCategory] = useState<string>(PHOTO_SECTIONS[0]);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [photoError, setPhotoError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const set = (k: keyof typeof f, v: string) => {
    setF((s) => ({ ...s, [k]: v }));
    setMessage(null);
  };

  const rent = parseAmount(f.rent);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rent || rent < 1) return setMessage({ tone: 'error', text: 'Enter the monthly rent.' });
    const deposit = parseAmount(f.deposit);
    const maintenance = parseAmount(f.maintenance);
    if (f.deposit.trim() && deposit === null) return setMessage({ tone: 'error', text: 'Enter the security deposit as a number.' });
    if (f.maintenance.trim() && maintenance === null) return setMessage({ tone: 'error', text: 'Enter the maintenance as a number.' });
    setSaving(true);
    setMessage(null);

    // Details and status go in ONE request.
    const res = await updateProperty({
      id: listing.id,
      changes: {
        title: f.title,
        description: f.description,
        address: f.address,
        monthly_rent: rent,
        security_deposit: deposit ?? 0,
        // Emptying the box removes the fee (0); leaving out the key would silently keep the old one.
        ...((maintenance !== null || listing.maintenance != null) && { maintenance_fee: maintenance ?? 0 }),
        available_from: f.availableFrom || listing.availableFrom,
        details: mergeDetails(listing.details, { services, servicesNote, landlordNote }),
        ...((listing.status === 'active') !== active && { status: active ? ('active' as const) : ('paused' as const) }),
      },
    }).catch(() => ({ success: false as const, error: NETWORK_ERROR }));
    if (!res.success) {
      setSaving(false);
      return setMessage({ tone: 'error', text: res.error });
    }
    setSaving(false);
    setMessage({ tone: 'success', text: 'Saved.' });
    router.refresh();
  };

  // ------------------------------------------------------------------ photos
  const addFiles = async (files: FileList | null) => {
    const images = Array.from(files ?? []).filter(looksLikeImage);
    if (!images.length) return;
    setPhotoError('');
    setUploading({ done: 0, total: images.length });

    // Kept in the order they were chosen, whichever upload finishes first.
    const uploaded: (string | null)[] = images.map(() => null);
    let done = 0;
    let next = 0;
    const worker = async () => {
      while (next < images.length) {
        const i = next++;
        try {
          uploaded[i] = await uploadImage('property-images', listing.id, images[i]);
        } catch (err) {
          setPhotoError(err instanceof Error ? err.message : 'A photo could not be uploaded.');
        }
        setUploading({ done: ++done, total: images.length });
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, images.length) }, worker));

    const urls = uploaded.filter((u): u is string => u !== null);
    for (let i = 0; i < urls.length; i += 40) {
      const res = await addPropertyImages({
        propertyId: listing.id,
        photos: urls.slice(i, i + 40).map((url) => ({ url, category })),
      }).catch(() => ({ success: false as const, error: NETWORK_ERROR }));
      if (!res.success) setPhotoError(res.error);
    }
    setUploading(null);
    router.refresh();
  };

  const removePhoto = async (photo: Photo) => {
    setPhotoError('');
    const res = await deletePropertyImage({ imageId: photo.id }).catch(() => ({ success: false as const, error: NETWORK_ERROR }));
    if (res.success) setPhotos((p) => p.filter((x) => x.id !== photo.id));
    else setPhotoError(res.error);
  };

  const makeCover = async (photo: Photo) => {
    setPhotoError('');
    const ordered = [photo, ...photos.filter((p) => p.id !== photo.id)];
    const res = await reorderPropertyImages({ propertyId: listing.id, imageIds: ordered.map((p) => p.id) }).catch(() => ({ success: false as const, error: NETWORK_ERROR }));
    if (res.success) setPhotos(ordered);
    else setPhotoError(res.error);
  };

  return (
    <div className="space-y-6">
      <form onSubmit={save} className="space-y-5 rounded-xl border border-line bg-white p-5" noValidate>
        <Input label="Title" value={f.title} onChange={(e) => set('title', e.target.value)} />
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-ink">Description</span>
          <textarea className={textarea} rows={6} maxLength={5000} value={f.description} onChange={(e) => set('description', e.target.value)} />
        </label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input label="Monthly rent (₹)" value={f.rent} onChange={(e) => set('rent', e.target.value)} helperText={rent ? `Reads as ${rupees(rent)} per month` : 'Required'} />
          <Input label="Security deposit (₹)" value={f.deposit} onChange={(e) => set('deposit', e.target.value)} />
          <Input label="Maintenance per month (₹)" value={f.maintenance} onChange={(e) => set('maintenance', e.target.value)} />
          <Input label="Available from" type="date" value={f.availableFrom} onChange={(e) => set('availableFrom', e.target.value)} />
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-ink">Address</span>
          <textarea className={textarea} rows={2} maxLength={500} value={f.address} onChange={(e) => set('address', e.target.value)} />
        </label>

        <fieldset>
          <legend className="text-sm font-medium text-ink">Services you provide</legend>
          <p className="text-xs text-muted">Shown on the listing so people know what is included.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {SERVICES.map((o) => {
              const on = services.includes(o.key);
              return (
                <button
                  key={o.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => { setServices((s) => (on ? s.filter((k) => k !== o.key) : [...s, o.key])); setMessage(null); }}
                  className={`rounded-full border px-3 py-1.5 text-sm cursor-pointer transition-colors ${on ? 'border-brand bg-brand-soft text-brand font-medium' : 'border-line bg-white text-body hover:bg-canvas'}`}
                >
                  {o.label}
                </button>
              );
            })}
          </div>
          <div className="mt-3">
            <Input label="Prices or terms for the services" value={servicesNote} onChange={(e) => { setServicesNote(e.target.value); setMessage(null); }} placeholder="e.g. Tiffin ₹3,000 a month, laundry ₹200 a week" />
          </div>
        </fieldset>

        {listing.details.postedBy === 'tenant' && (
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink">About the owner or landlord</span>
            <textarea className={textarea} rows={3} maxLength={500} value={landlordNote} onChange={(e) => { setLandlordNote(e.target.value); setMessage(null); }} />
          </label>
        )}

        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line p-3 text-sm">
          <input type="checkbox" checked={active} disabled={!!listing.needsPayment} onChange={(e) => setActive(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-brand)]" />
          <span>
            <span className="font-medium text-ink">Show this listing in search</span>
            <span className="block text-xs text-muted">
              {listing.needsPayment ? (
                <>
                  It is not live yet: it is waiting for its payment. <Link href="/places" className="text-brand hover:underline">Pay in My places</Link>.
                </>
              ) : (
                'Untick to pause it, for example while you are away.'
              )}
            </span>
          </span>
        </label>

        {message && <FormAlert tone={message.tone}>{message.text}</FormAlert>}
        <div className="flex items-center justify-between gap-3">
          <Link href={`/rooms/${listing.id}`} prefetch={false} className="text-sm text-muted hover:text-ink">
            View listing
          </Link>
          <Button type="submit" size="lg" fullWidth={false} isLoading={saving}>
            Save changes
          </Button>
        </div>
      </form>

      <section className="space-y-4 rounded-xl border border-line bg-white p-5">
        <div>
          <h2 className="text-base font-semibold text-ink">Photos</h2>
          <p className="text-sm text-muted">{photos.length} photo{photos.length === 1 ? '' : 's'}. Add as many as you like. The first is the cover.</p>
        </div>

        {photoError && <FormAlert>{photoError}</FormAlert>}

        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-5">
          {photos.map((p, i) => (
            <div key={p.id} className="group relative aspect-square overflow-hidden rounded-lg border border-line bg-canvas">
              <img src={p.url} alt={p.category ?? 'Photo'} loading="lazy" className="size-full object-cover" />
              {i === 0 && (
                <span className="absolute left-1.5 top-1.5 flex items-center gap-1 rounded bg-ink/80 px-1.5 py-0.5 text-[11px] font-medium text-white">
                  <Star className="size-3 fill-current" aria-hidden /> Cover
                </span>
              )}
              {p.category && <span className="absolute bottom-1.5 left-1.5 rounded bg-white/90 px-1.5 py-0.5 text-[11px] text-ink">{p.category}</span>}
              <div className="absolute right-1.5 top-1.5 flex gap-1 opacity-100 sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100">
                {i !== 0 && (
                  <button type="button" onClick={() => makeCover(p)} aria-label="Make cover photo" className="flex size-6 items-center justify-center rounded bg-white/95 text-ink cursor-pointer">
                    <Star className="size-3.5" aria-hidden />
                  </button>
                )}
                <button type="button" onClick={() => removePhoto(p)} aria-label="Delete photo" className="flex size-6 items-center justify-center rounded bg-white/95 text-ink cursor-pointer">
                  <X className="size-3.5" aria-hidden />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-2 border-t border-line pt-4 sm:flex-row sm:items-center">
          <input
            list="photo-areas"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Area shown in the new photos"
            placeholder="Area shown, e.g. Kitchen"
            className={inputClasses}
          />
          <datalist id="photo-areas">
            {PHOTO_SECTIONS.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <Button
            variant="secondary"
            fullWidth={false}
            disabled={!!uploading}
            onClick={() => fileInput.current?.click()}
            icon={uploading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />}
          >
            {uploading ? `Uploading ${uploading.done} of ${uploading.total}` : 'Add photos'}
          </Button>
          <input ref={fileInput} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
        </div>
      </section>
    </div>
  );
}
