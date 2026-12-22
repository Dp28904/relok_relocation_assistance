"use client";

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Camera, CheckCircle2, Circle, Heart, Home, KeyRound, Smartphone } from 'lucide-react';
import { getProfileOverview, saveProfileBundle } from '@/actions/profile.actions';
import { updatePassword } from '@/actions/auth.actions';
import { useAction, useServerData } from '@/hooks/useServerData';
import { uploadImage } from '@/lib/storage/upload';
import { PageHeader } from '@/components/layout/PageContainer';
import { Captcha, captchaEnabled, type CaptchaHandle } from '@/components/auth/Captcha';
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
import { GUESTS, NOISE, ROUTINES, workplaceSuggestions } from '@/lib/living';
import { profileCompletion } from '@/lib/profile-completion';
import { formatPhone } from '@/lib/phone';
import { getMyVerifications } from '@/actions/verification.actions';
import { VerifyView, type VerifyData } from '@/features/verify/VerifyView';

// While ID checks are switched off there is nothing to load.
const ID_OFF = { success: true, data: { checks: [], places: [], identityProvider: null, panRequired: false } } as unknown as VerifyData;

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
  move_in_date: string;
  workplace: string;
  daily_routine: '' | 'early' | 'night' | 'shifts' | 'flexible';
  noise_tolerance: number | null;
  guest_policy: '' | 'rarely' | 'sometimes' | 'often';
  pets: '' | 'yes' | 'no';
}

const EMPTY: FormState = {
  full_name: '', occupation: '', city: DEFAULT_CITY, locality: '', bio: '', gender: '', date_of_birth: '',
  budget_min: '', budget_max: '', food_preference: '', smoking_preference: '', cleanliness_level: null,
  move_in_date: '', workplace: '', daily_routine: '', noise_tolerance: null, guest_policy: '', pets: '',
};

const selectClass = `${inputClasses} cursor-pointer`;

type Overview = NonNullable<Extract<Awaited<ReturnType<typeof getProfileOverview>>, { success: true }>['data']>;

function toForm(d: Overview): FormState {
  const p = d.profile;
  const pr = d.preferences;
  return {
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
    move_in_date: pr?.move_in_date ?? '',
    workplace: pr?.workplace ?? '',
    daily_routine: (['early', 'night', 'shifts', 'flexible'].includes(pr?.daily_routine ?? '') ? pr?.daily_routine : '') as FormState['daily_routine'],
    noise_tolerance: pr?.noise_tolerance ?? null,
    guest_policy: (['rarely', 'sometimes', 'often'].includes(pr?.guest_policy ?? '') ? pr?.guest_policy : '') as FormState['guest_policy'],
    pets: pr?.pets_allowed == null ? '' : pr.pets_allowed ? 'yes' : 'no',
  };
}


function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-ink">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function ProfileView({ initial, verify, isBroker = false }: {
  initial?: Awaited<ReturnType<typeof getProfileOverview>>;
  /** ID checks (Aadhaar, PAN, ownership papers), present while the 'verification' switch is on. */
  verify?: VerifyData | null;
  isBroker?: boolean;
}) {
  // One request for the whole screen (profile, listings, saved rooms, email setting, blocked people);
  // the page already made it on the server, `initial` is its result.
  const overview = useServerData(() => getProfileOverview(), [], initial);
  const listings = overview.data?.listings;
  const saved = overview.data?.saved;
  const filled = useRef(false);
  const save = useAction(saveProfileBundle);
  // Approved ID checks count towards the bar; reloaded when the ID section changes.
  const idState = useServerData(() => (verify ? getMyVerifications() : Promise.resolve(ID_OFF)), [], verify ?? ID_OFF);
  const approved = (kind: string) => !!idState.data?.checks.some((c) => c.kind === kind && c.status === 'approved');

  // Start from the data the page already fetched on the server, so the first paint shows the real form (and
  // the real completion), not an empty one that fills in a moment later.
  const [form, setForm] = useState<FormState>(() => (overview.data ? toForm(overview.data) : EMPTY));
  const [userId, setUserId] = useState(overview.data?.profile.user_id ?? '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(overview.data?.profile.avatar_url ?? null);
  const [savedMsg, setSavedMsg] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  if (overview.data && !filled.current) filled.current = true;

  // Fill the form once, when the profile first arrives (when it was not already there on the first render).
  // Later reloads (after pausing or deleting a listing) must not overwrite what the person is typing.
  useEffect(() => {
    const d = overview.data;
    if (!d || filled.current) return;
    filled.current = true;
    setUserId(d.profile.user_id);
    setAvatarUrl(d.profile.avatar_url);
    setForm(toForm(d));
  }, [overview.data]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setSavedMsg('');
  };

  // The bar counts what is filled in on screen, so it moves as the person types (saved or not).
  const completion = profileCompletion({
    kind: overview.data?.accountType ?? 'tenant',
    phoneVerified: !!overview.data?.phoneVerified,
    idChecks: !!verify,
    aadhaarVerified: approved('identity'),
    panVerified: approved('pan'),
    avatarUrl,
    fullName: form.full_name,
    occupation: form.occupation,
    bio: form.bio,
    gender: form.gender,
    dateOfBirth: form.date_of_birth,
    locality: form.locality,
    budgetMin: form.budget_min,
    budgetMax: form.budget_max,
    food: form.food_preference,
    smoking: form.smoking_preference,
    tidiness: form.cleanliness_level,
    moveIn: form.move_in_date,
    workplace: form.workplace,
    routine: form.daily_routine,
    noise: form.noise_tolerance,
    guests: form.guest_policy,
    pets: form.pets === '' ? null : form.pets === 'yes',
  });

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
        move_in_date: form.move_in_date || undefined,
        workplace: form.workplace.trim() || undefined,
        daily_routine: form.daily_routine || undefined,
        noise_tolerance: form.noise_tolerance ?? undefined,
        guest_policy: form.guest_policy || undefined,
        pets_allowed: form.pets === '' ? undefined : form.pets === 'yes',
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
        <div className="min-w-0 space-y-6">
        {verify && (
          <section id="verify" aria-labelledby="verify-title" className="scroll-mt-20 rounded-xl border border-line bg-canvas/40 p-5">
            <h2 id="verify-title" className="text-base font-semibold text-ink">ID verification</h2>
            <p className="mt-1 text-sm text-muted">
              Verified members get more replies: tenants trust a checked owner, owners trust a checked tenant.
              {isBroker || idState.data?.panRequired ? ' Verify your Aadhaar and PAN.' : ' Verify your Aadhaar.'}
            </p>
            <div className="mt-4">
              <VerifyView initial={verify} isBroker={isBroker} onChange={idState.reload} />
            </div>
          </section>
        )}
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

          {/* More about how you live: all optional, each answer improves matches */}
          <section className="rounded-xl border border-line bg-white p-5">
            <h2 className="text-base font-semibold text-ink">More about how you live</h2>
            <p className="mt-0.5 text-sm text-muted">Optional. Each answer makes your matches more accurate and helps people decide faster.</p>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input label="When do you want to move in?" type="date" value={form.move_in_date} onChange={(e) => set('move_in_date', e.target.value)} />
              <Field label="Where do you work or study?" hint="People nearby, or at the same place, are shown higher.">
                <input
                  className={inputClasses}
                  list="workplace-suggestions"
                  maxLength={100}
                  value={form.workplace}
                  onChange={(e) => set('workplace', e.target.value)}
                  placeholder="GIFT City, Infocity, IIT Gandhinagar…"
                />
                <datalist id="workplace-suggestions">
                  {workplaceSuggestions(form.city).map((w) => (
                    <option key={w} value={w} />
                  ))}
                </datalist>
              </Field>
              <Field label="Guests at home">
                <select className={selectClass} value={form.guest_policy} onChange={(e) => set('guest_policy', e.target.value as FormState['guest_policy'])}>
                  <option value="">Not set</option>
                  {GUESTS.map((g) => (
                    <option key={g.value} value={g.value}>{g.label}</option>
                  ))}
                </select>
              </Field>
              <Field label="Pets">
                <select className={selectClass} value={form.pets} onChange={(e) => set('pets', e.target.value as FormState['pets'])}>
                  <option value="">Not set</option>
                  <option value="yes">Fine living with pets</option>
                  <option value="no">Prefer no pets</option>
                </select>
              </Field>
            </div>
            <fieldset className="mt-4">
              <legend className="text-sm font-medium text-ink">Your daily routine</legend>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {ROUTINES.map((r) => (
                  <button
                    key={r.value}
                    type="button"
                    aria-pressed={form.daily_routine === r.value}
                    onClick={() => set('daily_routine', form.daily_routine === r.value ? '' : r.value)}
                    className={`rounded-lg border px-2 py-2 text-left text-xs cursor-pointer ${
                      form.daily_routine === r.value ? 'border-brand bg-brand-soft text-brand-ink' : 'border-line text-body hover:bg-canvas'
                    }`}
                  >
                    <span className="block text-sm font-semibold">{r.label}</span>
                    {r.hint}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset className="mt-4">
              <legend className="text-sm font-medium text-ink">How much noise is fine for you?</legend>
              <div className="mt-2 grid grid-cols-5 gap-2">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={form.noise_tolerance === n}
                    onClick={() => set('noise_tolerance', form.noise_tolerance === n ? null : n)}
                    className={`rounded-lg border px-2 py-2 text-xs cursor-pointer ${
                      form.noise_tolerance === n ? 'border-brand bg-brand-soft font-medium text-brand-ink' : 'border-line text-body hover:bg-canvas'
                    }`}
                  >
                    <span className="block text-sm font-semibold">{n}</span>
                    {NOISE[n]}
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
        </div>

        <aside className="space-y-6">
          <section aria-label="Profile completion" className="rounded-xl border border-line bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink">Your profile is {completion.percent}% complete</h2>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={completion.percent} aria-label="Profile completion">
              <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${completion.percent}%` }} />
            </div>
            <p className="mt-2 text-xs text-muted">Only the mobile number is required. Every other answer is optional and helps people find you.</p>
            <ul className="mt-3 space-y-2">
              {completion.steps.map((c) => (
                <li key={c.key} className="flex gap-2 text-sm">
                  {c.done ? (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
                  ) : (
                    <Circle className="mt-0.5 size-4 shrink-0 text-faint" aria-hidden />
                  )}
                  <span className={c.done ? 'text-muted' : 'text-ink'}>
                    {!c.done && (c.key === 'aadhaar' || c.key === 'pan') ? <a href="#verify" className="underline-offset-2 hover:underline">{c.label}</a> : c.label}
                    {c.required && !c.done && <span className="text-danger"> (required)</span>}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section aria-label="Mobile number" className="rounded-xl border border-line bg-white p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Smartphone className="size-4 text-muted" aria-hidden /> Mobile number
            </h2>
            {overview.data?.phoneVerified ? (
              <p className="mt-2 flex items-center gap-2 text-sm text-body">
                {formatPhone(overview.data.phone)}
                <span className="inline-flex items-center gap-1 rounded-md bg-brand-soft px-1.5 py-0.5 text-xs font-medium text-brand-ink">
                  <CheckCircle2 className="size-3" aria-hidden /> Verified
                </span>
              </p>
            ) : (
              <p className="mt-2 text-sm text-danger">Not verified yet.</p>
            )}
            <p className="mt-1 text-xs text-muted">Never shown to other members.</p>
            <Link href="/verify-phone?change=1" className="mt-3 inline-block text-sm font-medium text-brand hover:underline">
              {overview.data?.phoneVerified ? 'Change number' : 'Verify now'}
            </Link>
          </section>

          <PasswordCard />
          <LivingSection accountType={overview.data?.accountType ?? 'tenant'} isBroker={!!overview.data?.isBroker} residences={overview.data?.residences ?? []} />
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
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const captchaRef = useRef<CaptchaHandle>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDone('');
    const res = await change.run({ currentPassword: current, password: next, confirmPassword: next, captchaToken: captchaToken ?? undefined });
    captchaRef.current?.reset();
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
      <Captcha ref={captchaRef} onToken={setCaptchaToken} />
      <Button type="submit" variant="secondary" isLoading={change.isPending} disabled={!current || !next || (captchaEnabled && !captchaToken)}>
        Update password
      </Button>
      <p className="text-xs text-muted">Signed in with Google or Facebook? Use “Forgot password” on the sign-in page to set one.</p>
    </form>
  );
}
