"use client";

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Camera, CheckCircle2, Circle, Heart, Home, KeyRound } from 'lucide-react';
import { getProfileOverview, saveProfileBundle } from '@/actions/profile.actions';
import { updatePassword } from '@/actions/auth.actions';
import { useAction, useServerData } from '@/hooks/useServerData';
import { uploadImage } from '@/lib/storage/upload';
import { PageHeader } from '@/components/layout/PageContainer';
import { Avatar } from '@/components/ui/Avatar';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Input, FormAlert, inputClasses } from '@/components/ui/Input';
import { EmptyState, Skeleton } from '@/components/common/EmptyState';
import { ListingCard } from '@/features/marketplace/components/ListingCard';
import { ListingManageBar } from './ListingManageBar';
import { AccountSection } from './AccountSection';
import { LivingSection } from './LivingSection';
import { CitySelect } from '@/components/common/CitySelect';
import { TIDINESS } from '@/lib/format';
import { DEFAULT_CITY, asCity } from '@/lib/cities';
import { LocalityOptions } from '@/components/ui/LocalityOptions';

interface FormState {
  full_name: string;
  occupation: string;
  city: string;
  locality: string;
  bio: string;
  gender: '' | 'Male' | 'Female' | 'Any';
  date_of_birth: string;
  budget_min: string;
  budget_max: string;
  food_preference: '' | 'Veg' | 'Non-Veg' | 'Both';
  smoking_preference: '' | 'Not Allowed' | 'Occasional' | 'Allowed';
  cleanliness_level: number | null;
}

const EMPTY: FormState = {
  full_name: '', occupation: '', city: DEFAULT_CITY, locality: '', bio: '', gender: '', date_of_birth: '',
  budget_min: '', budget_max: '', food_preference: '', smoking_preference: '', cleanliness_level: null,
};

const selectClass = `${inputClasses} cursor-pointer`;

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-ink">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function ProfileView({ initial }: { initial?: Awaited<ReturnType<typeof getProfileOverview>> }) {
  // One request for the whole screen (profile, listings, saved rooms, email setting, blocked people);
  // the page already made it on the server, `initial` is its result.
  const overview = useServerData(() => getProfileOverview(), [], initial);
  const listings = overview.data?.listings;
  const saved = overview.data?.saved;
  const filled = useRef(false);
  const save = useAction(saveProfileBundle);

  const [form, setForm] = useState<FormState>(EMPTY);
  const [userId, setUserId] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Fill the form once, when the profile first arrives. Later reloads (after pausing or deleting a
  // listing) must not overwrite what the person is typing.
  useEffect(() => {
    const d = overview.data;
    if (!d || filled.current) return;
    filled.current = true;
    const p = d.profile;
    const pr = d.preferences;
    setUserId(p.user_id);
    setAvatarUrl(p.avatar_url);
    setForm({
      full_name: p.full_name ?? '',
      occupation: p.occupation ?? '',
      city: asCity(p.city),
      locality: p.locality ?? '',
      bio: p.bio ?? '',
      gender: p.gender ?? '',
      date_of_birth: p.date_of_birth ?? '',
      budget_min: pr?.budget_min?.toString() ?? '',
      budget_max: pr?.budget_max?.toString() ?? '',
      food_preference: pr?.food_preference ?? '',
      smoking_preference: pr?.smoking_preference ?? '',
      cleanliness_level: pr?.cleanliness_level ?? null,
    });
  }, [overview.data]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setSavedMsg('');
  };

  const checklist = [
    { done: !!form.full_name && !!form.occupation && !!form.bio, label: 'Name, job and a short bio' },
    { done: !!form.budget_min && !!form.budget_max, label: 'Budget range' },
    {
      done: !!form.food_preference && !!form.smoking_preference && !!form.cleanliness_level,
      label: 'Food, smoking and tidiness (needed for match scores)',
    },
    { done: !!avatarUrl, label: 'A profile photo' },
  ];
  const doneCount = checklist.filter((c) => c.done).length;

  const onSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedMsg('');
    const min = form.budget_min ? Number(form.budget_min) : undefined;
    const max = form.budget_max ? Number(form.budget_max) : undefined;
    const res = await save.run({
      profile: {
        full_name: form.full_name,
        occupation: form.occupation,
        city: form.city,
        locality: form.locality,
        bio: form.bio,
        gender: form.gender || undefined,
        date_of_birth: form.date_of_birth || undefined,
      },
      preferences: {
        budget_min: min,
        budget_max: max,
        food_preference: form.food_preference || undefined,
        smoking_preference: form.smoking_preference || undefined,
        cleanliness_level: form.cleanliness_level ?? undefined,
      },
    });
    if (res.success) setSavedMsg('Saved. Match scores now use your updated preferences.');
  };

  const onPhoto = async (file?: File) => {
    if (!file || !userId) return;
    setPhotoError('');
    setUploading(true);
    try {
      const url = await uploadImage('avatars', userId, file);
      const res = await saveProfileBundle({ profile: { avatar_url: url } });
      if (res.success) setAvatarUrl(url);
      else setPhotoError(res.error);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Upload failed.');
    }
    setUploading(false);
  };

  if (overview.isLoading && !overview.data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24" />
        <Skeleton className="h-96" />
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Profile"
        description="Other members see your name, photo, job, area, bio and living preferences. Your email and phone are never shown."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
        <form onSubmit={onSave} className="space-y-6" noValidate>
          {/* About you */}
          <section className="rounded-xl border border-line bg-white p-5">
            <div className="flex items-center gap-4">
              <Avatar name={form.full_name || 'You'} src={avatarUrl} size="lg" />
              <div>
                <Button
                  variant="secondary"
                  size="sm"
                  fullWidth={false}
                  icon={<Camera className="size-4" aria-hidden />}
                  isLoading={uploading}
                  onClick={() => fileRef.current?.click()}
                >
                  {avatarUrl ? 'Change photo' : 'Add photo'}
                </Button>
                <p className="mt-1 text-xs text-muted">JPEG, PNG or WebP, up to 5 MB.</p>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => onPhoto(e.target.files?.[0])}
                />
              </div>
            </div>
            {photoError && (
              <div className="mt-3">
                <FormAlert>{photoError}</FormAlert>
              </div>
            )}

            <h2 className="mt-6 text-base font-semibold text-ink">About you</h2>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input label="Full name" value={form.full_name} onChange={(e) => set('full_name', e.target.value)} required />
              <Input label="Occupation" value={form.occupation} onChange={(e) => set('occupation', e.target.value)} placeholder="e.g. Software engineer" />
              <Field label="City">
                <CitySelect className={selectClass} value={form.city} onChange={(city) => { setForm((f) => ({ ...f, city, locality: '' })); setSavedMsg(''); }} />
              </Field>
              <Field label="Area">
                <select className={selectClass} value={form.locality} onChange={(e) => set('locality', e.target.value)}>
                  <option value="">Not set</option>
                  <LocalityOptions city={form.city} />
                </select>
              </Field>
              <Field label="Gender">
                <select className={selectClass} value={form.gender} onChange={(e) => set('gender', e.target.value as FormState['gender'])}>
                  <option value="">Prefer not to say</option>
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                </select>
              </Field>
              <Input
                label="Date of birth"
                type="date"
                value={form.date_of_birth}
                onChange={(e) => set('date_of_birth', e.target.value)}
                helperText="Only your age is shown."
              />
            </div>
            <div className="mt-4">
              <Field label="Bio" hint={`${form.bio.length}/500`}>
                <textarea
                  value={form.bio}
                  maxLength={500}
                  rows={3}
                  onChange={(e) => set('bio', e.target.value)}
                  placeholder="Your routine, what you're like to live with, what you're looking for."
                  className="w-full rounded-lg border border-line px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
                />
              </Field>
            </div>
          </section>

          {/* Living preferences */}
          <section className="rounded-xl border border-line bg-white p-5">
            <h2 className="text-base font-semibold text-ink">Living preferences</h2>
            <p className="mt-0.5 text-sm text-muted">Used to calculate match scores with other people.</p>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input label="Budget from (₹/month)" type="number" min={0} step={500} value={form.budget_min} onChange={(e) => set('budget_min', e.target.value)} />
              <Input label="Budget up to (₹/month)" type="number" min={0} step={500} value={form.budget_max} onChange={(e) => set('budget_max', e.target.value)} />
              <Field label="Food">
                <select className={selectClass} value={form.food_preference} onChange={(e) => set('food_preference', e.target.value as FormState['food_preference'])}>
                  <option value="">Not set</option>
                  <option value="Veg">Vegetarian</option>
                  <option value="Non-Veg">Non-vegetarian</option>
                  <option value="Both">Either is fine</option>
                </select>
              </Field>
              <Field label="Smoking">
                <select className={selectClass} value={form.smoking_preference} onChange={(e) => set('smoking_preference', e.target.value as FormState['smoking_preference'])}>
                  <option value="">Not set</option>
                  <option value="Not Allowed">I don&apos;t smoke</option>
                  <option value="Occasional">Occasionally</option>
                  <option value="Allowed">I smoke</option>
                </select>
              </Field>
            </div>
            <fieldset className="mt-4">
              <legend className="text-sm font-medium text-ink">How tidy are you?</legend>
              <div className="mt-2 grid grid-cols-5 gap-2">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={form.cleanliness_level === n}
                    onClick={() => set('cleanliness_level', n)}
                    className={`rounded-lg border px-2 py-2 text-xs cursor-pointer ${
                      form.cleanliness_level === n ? 'border-brand bg-brand-soft font-medium text-brand-ink' : 'border-line text-body hover:bg-canvas'
                    }`}
                  >
                    <span className="block text-sm font-semibold">{n}</span>
                    {TIDINESS[n]}
                  </button>
                ))}
              </div>
            </fieldset>
          </section>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
            {save.error && <FormAlert>{save.error}</FormAlert>}
            {savedMsg && <FormAlert tone="success">{savedMsg}</FormAlert>}
            <Button type="submit" size="lg" fullWidth={false} isLoading={save.isPending}>
              Save changes
            </Button>
          </div>
        </form>

        <aside className="space-y-6">
          <section className="rounded-xl border border-line bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink">Profile checklist</h2>
              <span className="text-sm text-muted">
                {doneCount}/{checklist.length}
              </span>
            </div>
            <ul className="mt-3 space-y-2.5">
              {checklist.map((c) => (
                <li key={c.label} className="flex gap-2 text-sm">
                  {c.done ? (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
                  ) : (
                    <Circle className="mt-0.5 size-4 shrink-0 text-faint" aria-hidden />
                  )}
                  <span className={c.done ? 'text-muted' : 'text-ink'}>{c.label}</span>
                </li>
              ))}
            </ul>
          </section>

          <PasswordCard />
          <LivingSection accountType={overview.data?.accountType ?? 'tenant'} residences={overview.data?.residences ?? []} />
          <AccountSection emailMessages={overview.data?.emailMessages ?? true} emailUpdates={overview.data?.emailUpdates ?? true} blocked={overview.data?.blocked ?? []} />
        </aside>
      </div>

      {/* Your listings */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink">Your listings</h2>
          <ButtonLink href="/post" variant="secondary" size="sm">
            Post a room
          </ButtonLink>
        </div>
        {listings && listings.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {listings.map((l) => (
              <div key={l.id} className="space-y-3">
                <ListingCard room={l} />
                <ListingManageBar id={l.id} status={l.status} title={l.title} filledAt={l.filledAt} autoPausedAt={l.autoPausedAt} lastConfirmedAt={l.lastConfirmedAt} needsPayment={l.needsPayment} onChanged={overview.reload} />
              </div>
            ))}
          </div>
        ) : (
          <EmptyState icon={Home} title="You haven't listed a room" description="Have a spare room? Listing it takes five short steps." />
        )}
      </section>

      {/* Saved */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-ink">Saved rooms</h2>
        {saved && saved.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {saved.map((l) => (
              <ListingCard key={l.id} room={l} />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={Heart}
            title="No saved rooms yet"
            description="Tap the heart on any room to keep it here."
            action={<Link href="/home" className="text-sm font-medium text-brand hover:underline">Browse rooms</Link>}
          />
        )}
      </section>
    </>
  );
}

function PasswordCard() {
  const change = useAction(updatePassword);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [done, setDone] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDone('');
    const res = await change.run({ currentPassword: current, password: next, confirmPassword: next });
    if (res.success) {
      setDone(res.data.message);
      setCurrent('');
      setNext('');
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-line bg-white p-5" noValidate>
      <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
        <KeyRound className="size-4 text-muted" aria-hidden /> Change password
      </h2>
      <Input label="Current password" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
      <Input
        label="New password"
        type="password"
        autoComplete="new-password"
        value={next}
        onChange={(e) => setNext(e.target.value)}
        helperText="8–72 characters, a letter and a number."
      />
      {change.error && <FormAlert>{change.error}</FormAlert>}
      {done && <FormAlert tone="success">{done}</FormAlert>}
      <Button type="submit" variant="secondary" isLoading={change.isPending} disabled={!current || !next}>
        Update password
      </Button>
      <p className="text-xs text-muted">Signed in with Google or Facebook? Use “Forgot password” on the sign-in page to set one.</p>
    </form>
  );
}
