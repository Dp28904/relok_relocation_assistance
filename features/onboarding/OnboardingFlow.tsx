"use client";

/* First-run setup, two short steps. Everything is optional except the name, and only
   what the person actually answers is saved (nothing is invented for skipped fields). */
import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Compass, KeyRound, Users } from 'lucide-react';
import { saveProfileBundle } from '@/actions/profile.actions';
import { setAccountType } from '@/actions/account.actions';
import { CITIES, DEFAULT_CITY } from '@/lib/cities';
import { CitySelect } from '@/components/common/CitySelect';
import { LocalityOptions } from '@/components/ui/LocalityOptions';
import { FOOD, SMOKING, TIDINESS } from '@/lib/format';
import { parseAmount } from '@/features/post/lib/form';
import { Button } from '@/components/ui/Button';
import { FormAlert, Input, inputClasses, selectClasses } from '@/components/ui/Input';
import { Logo } from '@/components/layout/Logo';

type Gender = 'Male' | 'Female' | 'Any';
type Food = 'Veg' | 'Non-Veg' | 'Both';
type Smoking = 'Allowed' | 'Not Allowed' | 'Occasional';

const pill = (on: boolean) =>
  `rounded-lg border px-3 py-2 text-sm cursor-pointer transition-colors ${
    on ? 'border-brand bg-brand-soft text-brand font-medium' : 'border-line bg-white text-body hover:bg-canvas'
  }`;

function Choice<T extends string | number>({
  label, hint, options, value, onChange,
}: {
  label: string;
  hint?: string;
  options: readonly (readonly [T, string])[];
  value: T | null;
  onChange: (v: T | null) => void;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-ink">{label}</legend>
      {hint && <p className="text-xs text-muted">{hint}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map(([v, text]) => (
          <button
            key={String(v)}
            type="button"
            aria-pressed={value === v}
            className={pill(value === v)}
            onClick={() => onChange(value === v ? null : v)} // tap again to clear
          >
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

type Goal = 'seek' | 'host' | 'own';

const GOALS: { id: Goal; title: string; text: string; points: string[]; icon: typeof Compass; tile: string; ring: string }[] = [
  {
    id: 'seek',
    title: "I'm looking for a place",
    text: 'Find a room and flatmates who suit the way you live.',
    points: ['Browse rooms with every detail upfront', 'Get matched on habits, not just budget'],
    icon: Compass,
    tile: 'from-sky-100 to-sky-50 text-sky-700',
    ring: 'border-sky-400 bg-sky-50/60',
  },
  {
    id: 'host',
    title: 'I live somewhere and need a flatmate',
    text: 'Share the room or flat you already live in.',
    points: ['Show the home, the house rules and who lives there', 'Tell people about the owner and what is included'],
    icon: Users,
    tile: 'from-amber-100 to-amber-50 text-amber-700',
    ring: 'border-amber-400 bg-amber-50/60',
  },
  {
    id: 'own',
    title: 'I own a place',
    text: 'Rent out your rooms or flats and keep everything in one place.',
    points: ['Keep a record of who lives in each place', 'List the services you provide, track leases and enquiries'],
    icon: KeyRound,
    tile: 'from-emerald-100 to-emerald-50 text-emerald-700',
    ring: 'border-brand bg-brand-soft/60',
  },
];

const GENDERS = [['Male', 'Male'], ['Female', 'Female']] as const;
const FOODS = (Object.keys(FOOD) as Food[]).map((k) => [k, FOOD[k]] as const);
const SMOKERS = (Object.keys(SMOKING) as Smoking[]).map((k) => [k, SMOKING[k]] as const);
const TIDY = ([1, 2, 3, 4, 5] as const).map((n) => [n, TIDINESS[n]] as const);
const WANTED = [['Any', 'Anyone'], ['Male', 'Men'], ['Female', 'Women']] as const;

export function OnboardingFlow({ initialName }: { initialName: string }) {
  const router = useRouter();
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [goal, setGoal] = useState<Goal | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [name, setName] = useState(initialName);
  const [city, setCity] = useState<string>(DEFAULT_CITY);
  const [locality, setLocality] = useState('');
  const [gender, setGender] = useState<'Male' | 'Female' | null>(null);
  const [occupation, setOccupation] = useState('');

  const [food, setFood] = useState<Food | null>(null);
  const [smoking, setSmoking] = useState<Smoking | null>(null);
  const [tidy, setTidy] = useState<number | null>(null);
  const [wanted, setWanted] = useState<Gender | null>(null);
  const [budgetMin, setBudgetMin] = useState('');
  const [budgetMax, setBudgetMax] = useState('');

  // Owners skip the "how you live" step: it is about sharing a home, which they are not doing.
  const lastStep = goal === 'own' ? 1 : 2;
  const total = goal === 'own' ? 2 : 3;

  const chooseGoal = async () => {
    if (!goal) return setError('Pick the one that sounds most like you. You can change it later.');
    setSaving(true);
    setError('');
    const res = await setAccountType({ type: goal === 'own' ? 'owner' : 'tenant' });
    setSaving(false);
    if (!res.success) return setError(res.error);
    setStep(1);
  };

  const next = () => {
    if (!name.trim()) return setError('Enter your name so people know who they are talking to.');
    setError('');
    if (lastStep === 1) return void finish();
    setStep(2);
  };

  const finish = async () => {
    const min = parseAmount(budgetMin);
    const max = parseAmount(budgetMax);
    if (min != null && max != null && min > max) return setError('Your lowest budget is higher than your highest.');

    setSaving(true);
    setError('');
    const res = await saveProfileBundle({
      markOnboarded: true,
      profile: {
        full_name: name.trim(),
        city: city as (typeof CITIES)[number],
        ...(locality && { locality }),
        ...(gender && { gender }),
        ...(occupation.trim() && { occupation: occupation.trim() }),
      },
      preferences: {
        ...(food && { food_preference: food }),
        ...(smoking && { smoking_preference: smoking }),
        ...(tidy && { cleanliness_level: tidy }),
        ...(wanted && { gender_preference: wanted }),
        ...(min != null && { budget_min: min }),
        ...(max != null && { budget_max: max }),
      },
    });
    if (!res.success) {
      setSaving(false);
      return setError(res.error);
    }
    // Where to go next depends on what they came to do; the mobile number is verified first.
    const dest = goal === 'own' ? '/post?as=owner' : goal === 'host' ? '/post?as=tenant' : '/home';
    router.replace(`/verify-phone?next=${encodeURIComponent(dest)}`);
    router.refresh();
  };

  return (
    <div className="min-h-screen bg-canvas">
      <div className={`mx-auto px-5 py-8 sm:py-12 ${step === 0 ? 'max-w-3xl' : 'max-w-xl'}`}>
        <Logo href="/" />
        <p className="mt-8 text-sm text-muted">Step {step + 1} of {total}</p>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={step + 1}>
          <div className="h-full bg-brand transition-all" style={{ width: `${((step + 1) / total) * 100}%` }} />
        </div>

        <div className="mt-6 space-y-6 rounded-xl border border-line bg-white p-5 sm:p-6">
          {step === 0 ? (
            <>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-ink">Welcome to Relok. What brings you here?</h1>
                <p className="mt-1 text-sm text-muted">Pick the one that sounds most like you. It shapes what we show you first, and you can change it any time in Profile.</p>
              </div>
              <div role="radiogroup" aria-label="How will you use Relok" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {GOALS.map((g) => {
                  const on = goal === g.id;
                  const Icon = g.icon;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => { setGoal(g.id); setError(''); }}
                      className={`group relative flex flex-col gap-3 rounded-2xl border-2 p-4 text-left transition-all cursor-pointer ${
                        on ? `${g.ring} shadow-sm` : 'border-line bg-white hover:-translate-y-0.5 hover:border-line-strong hover:shadow-sm'
                      }`}
                    >
                      <span className={`flex size-12 items-center justify-center rounded-xl bg-gradient-to-br ${g.tile}`}>
                        <Icon className="size-6" aria-hidden />
                      </span>
                      <span>
                        <span className="block text-[15px] font-semibold leading-snug text-ink">{g.title}</span>
                        <span className="mt-1 block text-sm text-muted">{g.text}</span>
                      </span>
                      <ul className="mt-auto space-y-1.5 text-xs text-body">
                        {g.points.map((pt) => (
                          <li key={pt} className="flex gap-1.5">
                            <Check className="mt-0.5 size-3.5 shrink-0 text-brand" aria-hidden /> {pt}
                          </li>
                        ))}
                      </ul>
                      {on && <span className="absolute right-3 top-3 flex size-5 items-center justify-center rounded-full bg-brand text-white"><Check className="size-3" aria-hidden /></span>}
                    </button>
                  );
                })}
              </div>
            </>
          ) : step === 1 ? (
            <>
              <div>
                <h1 className="text-xl font-semibold text-ink">About you</h1>
                <p className="mt-1 text-sm text-muted">People see this on your profile. You can change it any time.</p>
              </div>
              <Input label="Your name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-ink">City</span>
                  <CitySelect className={selectClasses} value={city} onChange={(c) => { setCity(c); setLocality(''); }} />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-ink">Area <span className="font-normal text-muted">(optional)</span></span>
                  <select className={selectClasses} value={locality} onChange={(e) => setLocality(e.target.value)}>
                    <option value="">Not sure yet</option>
                    <LocalityOptions city={city} />
                  </select>
                </label>
              </div>
              <Choice label="Gender" hint="Optional. Helps with matching." options={GENDERS} value={gender} onChange={setGender} />
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-ink">What do you do? <span className="font-normal text-muted">(optional)</span></span>
                <input className={inputClasses} value={occupation} onChange={(e) => setOccupation(e.target.value)} placeholder="Student at Nirma, software engineer, …" maxLength={100} />
              </label>
            </>
          ) : (
            <>
              <div>
                <h1 className="text-xl font-semibold text-ink">How you live</h1>
                <p className="mt-1 text-sm text-muted">Used to score how well you fit with others. Skip anything you prefer not to say.</p>
              </div>
              <Choice label="Food" options={FOODS} value={food} onChange={setFood} />
              <Choice label="Smoking" options={SMOKERS} value={smoking} onChange={setSmoking} />
              <Choice label="How tidy are you?" options={TIDY} value={tidy} onChange={setTidy} />
              <Choice label="Who would you like to share with?" options={WANTED} value={wanted} onChange={setWanted} />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input label="Budget from (₹ per month)" inputMode="numeric" value={budgetMin} onChange={(e) => setBudgetMin(e.target.value)} placeholder="5000" />
                <Input label="Budget up to (₹ per month)" inputMode="numeric" value={budgetMax} onChange={(e) => setBudgetMax(e.target.value)} placeholder="15000" />
              </div>
            </>
          )}

          {error && <FormAlert>{error}</FormAlert>}

          <div className="flex items-center justify-between gap-3 pt-1">
            {step > 0 ? (
              <button type="button" onClick={() => { setError(''); setStep((step - 1) as 0 | 1); }} className="text-sm text-muted hover:text-ink cursor-pointer">Back</button>
            ) : <span />}
            {step === 0 ? (
              <Button fullWidth={false} size="lg" isLoading={saving} onClick={chooseGoal}>Continue</Button>
            ) : step === lastStep ? (
              <Button fullWidth={false} size="lg" isLoading={saving} onClick={finish}>
                {goal === 'own' ? 'Finish and add my place' : goal === 'host' ? 'Finish and describe my home' : 'Finish and explore'}
              </Button>
            ) : (
              <Button fullWidth={false} size="lg" onClick={next}>Continue</Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
