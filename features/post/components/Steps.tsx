"use client";

import React from 'react';
import { Input, inputClasses, selectClasses } from '@/components/ui/Input';
import { CITY_OPTIONS, AMENITIES, KINDS, parseAmount, type PostingForm } from '../lib/form';
import {
  SERVICES, BATHROOM, BILLS, BROKERAGE, BUILDING, FIELDS_BY_KIND, KITCHEN, LAYOUTS, MEALS, NEARBY, OCCUPANCY, POSTED_BY,
  RESIDENTS, SUITABLE_FOR, type Option,
} from '@/lib/listing-options';
import { localitiesOf } from '@/lib/cities';
import { rupees } from '@/lib/format';

type Update = (fields: Partial<PostingForm>) => void;
interface StepProps {
  form: PostingForm;
  update: Update;
}

const textareaClasses =
  'w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink placeholder:text-faint transition-colors ' +
  'hover:border-line-strong focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15';

const pill = (on: boolean) =>
  `rounded-lg border px-3 py-2 text-sm cursor-pointer ${
    on ? 'border-brand bg-brand-soft font-medium text-brand-ink' : 'border-line text-body hover:bg-canvas'
  }`;

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-ink">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-ink">
        {title} {hint && <span className="font-normal text-muted">({hint})</span>}
      </legend>
      {children}
    </fieldset>
  );
}

/** Pick one. Clicking the selected option again clears it, because every answer is optional. */
function PickOne({ options, value, onChange }: { options: readonly Option[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button key={o.key} type="button" aria-pressed={value === o.key} onClick={() => onChange(value === o.key ? '' : o.key)} className={pill(value === o.key)} title={o.hint}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Pick any number. */
function PickMany({ options, value, onChange }: { options: readonly Option[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = value.includes(o.key);
        return (
          <button key={o.key} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((v) => v !== o.key) : [...value, o.key])} className={pill(on)}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-line px-3 py-2.5 text-sm text-ink hover:bg-canvas">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-[var(--color-brand)]" />
      {label}
    </label>
  );
}

/** Shows how a typed amount was read, so "15k" or "₹ 15,000/-" are never a surprise. */
const reads = (text: string, suffix = '') => {
  const n = parseAmount(text);
  return n == null ? undefined : `Reads as ${rupees(n)}${suffix}`;
};

// ------------------------------------------------------------------ 1. Basics

export function BasicsStep({ form, update }: StepProps) {
  return (
    <div className="space-y-6">
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-ink">What are you renting out?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {KINDS.map((t) => (
            <button
              key={t.key}
              type="button"
              aria-pressed={form.kind === t.key}
              onClick={() => update({ kind: t.key })}
              className={`rounded-lg border p-3 text-left cursor-pointer ${form.kind === t.key ? 'border-brand bg-brand-soft' : 'border-line hover:bg-canvas'}`}
            >
              <span className={`block text-sm font-medium ${form.kind === t.key ? 'text-brand-ink' : 'text-ink'}`}>{t.label}</span>
              <span className="block text-xs text-muted">{t.hint}</span>
            </button>
          ))}
        </div>
      </fieldset>

      {(form.kind === 'flat' || form.kind === 'house') && (
        <Group title="Which one?" hint="optional">
          <PickOne options={LAYOUTS} value={form.layout} onChange={(layout) => update({ layout })} />
        </Group>
      )}

      <Group title="Who is posting?" hint="optional">
        <PickOne options={POSTED_BY} value={form.postedBy} onChange={(postedBy) => update({ postedBy })} />
        {form.postedBy === 'tenant' && (
          <div className="space-y-3 pt-1">
            <p className="text-xs text-muted">
              You will be listed as someone who lives here, so people know who they would share with. Only your first name and job
              are shown, and you can hide yourself any time from your profile.
            </p>
            <Field label="About the owner or landlord" hint="Optional. Who they are, how they are to deal with, anything a new person should know.">
              <textarea
                className={textareaClasses}
                rows={3}
                maxLength={500}
                value={form.landlordNote}
                onChange={(e) => update({ landlordNote: e.target.value })}
                placeholder="e.g. Owner lives on the ground floor, friendly, fixes things within a day. Rent goes to him by the 5th."
              />
            </Field>
          </div>
        )}
      </Group>

      <Input
        label="Title"
        value={form.title}
        onChange={(e) => update({ title: e.target.value })}
        placeholder="e.g. Bright room near Vastrapur Lake, walking distance to metro"
        helperText="Optional. Write it any way you like. If you leave it empty, we'll write one for you."
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Monthly rent (₹) *"
          value={form.rent}
          onChange={(e) => update({ rent: e.target.value })}
          placeholder="e.g. 12000 or 12,000 or 12k"
          helperText={reads(form.rent, form.kind === 'shared_room' || form.kind === 'pg' || form.kind === 'hostel' ? ' per bed per month' : ' per month') ?? 'Required. Type it however you like.'}
        />
        <Input
          label="Security deposit (₹)"
          value={form.deposit}
          onChange={(e) => update({ deposit: e.target.value })}
          placeholder="Leave empty if there is none"
          helperText={reads(form.deposit)}
        />
        <Input
          label="Maintenance per month (₹)"
          value={form.maintenance}
          onChange={(e) => update({ maintenance: e.target.value })}
          placeholder="Leave empty if included"
          helperText={reads(form.maintenance, ' per month')}
        />
        <Input
          label="Available from"
          type="date"
          value={form.availableFrom}
          onChange={(e) => update({ availableFrom: e.target.value })}
          helperText="Leave empty if it's available right now."
        />
      </div>

      <Field label="Minimum stay">
        <select className={selectClasses} value={form.minStay} onChange={(e) => update({ minStay: e.target.value })}>
          {['Flexible', '1 month', '3 months', '6 months', '11 months', '12 months'].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </Field>
    </div>
  );
}

// --------------------------------------------------------------- 2. The place

/**
 * How the place is lived in. Only the questions that make sense for the kind
 * of place are shown (FIELDS_BY_KIND), and every one of them is optional.
 */
export function PlaceStep({ form, update }: StepProps) {
  const f = FIELDS_BY_KIND[form.kind];
  const isBedSpace = form.kind === 'shared_room' || form.kind === 'pg' || form.kind === 'hostel' || form.kind === 'coliving';

  return (
    <div className="space-y-7">
      <p className="rounded-lg bg-canvas px-3 py-2 text-sm text-body">
        Everything here is optional. The more you answer, the fewer questions people need to ask you.
      </p>

      {f.occupancy && (
        <Group title={isBedSpace ? 'How many people share a room?' : 'Sharing'}>
          <PickOne options={OCCUPANCY} value={form.occupancy} onChange={(occupancy) => update({ occupancy })} />
        </Group>
      )}

      {f.residents && (
        <Group title="Who already lives there?">
          <PickMany options={RESIDENTS} value={form.residentsWho} onChange={(residentsWho) => update({ residentsWho })} />
          <div className="max-w-56 pt-1">
            <Input
              label="How many people live there now?"
              value={form.residentsCount}
              onChange={(e) => update({ residentsCount: e.target.value })}
              placeholder="e.g. 2"
            />
          </div>
        </Group>
      )}

      {f.bathroom && (
        <Group title="Bathroom">
          <PickOne options={BATHROOM} value={form.bathroom} onChange={(bathroom) => update({ bathroom })} />
        </Group>
      )}

      {f.kitchen && (
        <Group title="Kitchen and cooking">
          <PickOne options={KITCHEN} value={form.kitchen} onChange={(kitchen) => update({ kitchen })} />
        </Group>
      )}

      {f.meals && (
        <Group title="Meals included in the rent" hint="tick any">
          <PickMany options={MEALS} value={form.meals} onChange={(meals) => update({ meals })} />
        </Group>
      )}

      {f.building && (
        <Group title="Building">
          <PickOne options={BUILDING} value={form.building} onChange={(building) => update({ building })} />
          <div className="grid gap-3 pt-1 sm:grid-cols-2">
            <Input label="Floor" value={form.floor} onChange={(e) => update({ floor: e.target.value })} placeholder="e.g. 3rd, ground, top floor" />
            <div className="flex items-end">
              <Toggle checked={form.lift} onChange={(lift) => update({ lift })} label="There is a lift" />
            </div>
          </div>
        </Group>
      )}

      <Group title="Electricity and water bills">
        <PickOne options={BILLS} value={form.bills} onChange={(bills) => update({ bills })} />
      </Group>

      <Group title="Best suited for" hint="tick any">
        <PickMany options={SUITABLE_FOR} value={form.suitableFor} onChange={(suitableFor) => update({ suitableFor })} />
      </Group>

      <Group title="Close by" hint="walking distance or a short ride">
        <PickMany options={NEARBY} value={form.nearby} onChange={(nearby) => update({ nearby })} />
      </Group>

      <div className="grid gap-6 sm:grid-cols-2">
        <Group title="Brokerage">
          <PickOne options={BROKERAGE} value={form.brokerage} onChange={(brokerage) => update({ brokerage })} />
        </Group>
        <Group title="Rent agreement">
          <PickOne
            options={[
              { key: 'yes', label: 'Provided' },
              { key: 'no', label: 'Not provided' },
            ]}
            value={form.agreement}
            onChange={(v) => update({ agreement: v as PostingForm['agreement'] })}
          />
        </Group>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------- 3. Details

export function DetailsStep({ form, update }: StepProps) {
  const toggle = (name: string) =>
    update({ amenities: form.amenities.includes(name) ? form.amenities.filter((a) => a !== name) : [...form.amenities, name] });
  const wholePlace = form.kind === 'flat' || form.kind === 'house';

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        {!wholePlace && (
          <Input label="Bedrooms in the home" value={form.bedrooms} onChange={(e) => update({ bedrooms: e.target.value })} placeholder="e.g. 3" />
        )}
        <Input label="Bathrooms" value={form.bathrooms} onChange={(e) => update({ bathrooms: e.target.value })} placeholder="e.g. 2" />
        <Input label="Size (sq ft)" value={form.sizeSqft} onChange={(e) => update({ sizeSqft: e.target.value })} placeholder="Optional" />
      </div>

      <Group title="Furnishing">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['Full', 'Fully furnished'],
              ['Semi', 'Semi-furnished'],
              ['Unfurnished', 'Unfurnished'],
            ] as const
          ).map(([value, text]) => (
            <button key={value} type="button" aria-pressed={form.furnished === value} onClick={() => update({ furnished: value })} className={pill(form.furnished === value)}>
              {text}
            </button>
          ))}
        </div>
      </Group>

      <Field label="Describe the place" hint="Optional. Write as much or as little as you like, in any style or language.">
        <textarea
          className={textareaClasses}
          rows={5}
          maxLength={5000}
          value={form.description}
          onChange={(e) => update({ description: e.target.value })}
          placeholder="The room, the building, the neighbours, how far the bus stop and the market are…"
        />
      </Field>

      <Group title="What's included" hint="tick any, or none">
        <div className="flex flex-wrap gap-2">
          {AMENITIES.map((a) => (
            <button key={a} type="button" aria-pressed={form.amenities.includes(a)} onClick={() => toggle(a)} className={pill(form.amenities.includes(a)).replace('rounded-lg', 'rounded-full')}>
              {a}
            </button>
          ))}
        </div>
      </Group>

      <Group title="Services you provide" hint="tick any, or none">
        <PickMany options={SERVICES} value={form.services} onChange={(services) => update({ services })} />
        <Input
          label="Prices or terms for the services"
          value={form.servicesNote}
          onChange={(e) => update({ servicesNote: e.target.value })}
          placeholder="e.g. Tiffin ₹3,000 a month, laundry ₹200 a week, Wi-Fi included"
        />
      </Group>

      <Input
        label="Anything else included"
        value={form.amenitiesOther}
        onChange={(e) => update({ amenitiesOther: e.target.value })}
        placeholder="e.g. Cook available, tiffin service, piped gas, RO water"
      />
    </div>
  );
}

// ------------------------------------------------------------- 4. Rules

export function PreferencesStep({ form, update }: StepProps) {
  return (
    <div className="space-y-6">
      <Group title="Who can stay?">
        <PickOne
          options={[
            { key: 'Any', label: 'Anyone' },
            { key: 'Female', label: 'Women only' },
            { key: 'Male', label: 'Men only' },
          ]}
          value={form.gender}
          onChange={(v) => update({ gender: (v || 'Any') as PostingForm['gender'] })}
        />
      </Group>
      <Group title="Food">
        <PickOne
          options={[
            { key: 'Both', label: 'Veg or non-veg' },
            { key: 'Veg', label: 'Vegetarian only' },
          ]}
          value={form.food}
          onChange={(v) => update({ food: (v || 'Both') as PostingForm['food'] })}
        />
      </Group>
      <div className="grid gap-2 sm:grid-cols-2">
        <Toggle checked={form.smoking} onChange={(smoking) => update({ smoking })} label="Smoking is allowed" />
        <Toggle checked={form.pets} onChange={(pets) => update({ pets })} label="Pets are allowed" />
      </div>
      <Field label="House rules" hint="Optional. Visitors, timings, cooking, noise, anything.">
        <textarea
          className={textareaClasses}
          rows={3}
          maxLength={2000}
          value={form.houseRules}
          onChange={(e) => update({ houseRules: e.target.value })}
          placeholder="e.g. Gate closes at 10:30 pm. No loud music after 10. Guests allowed on weekends."
        />
      </Field>
      <Field label="What you're looking for in a flatmate" hint="Optional.">
        <textarea
          className={textareaClasses}
          rows={3}
          maxLength={2000}
          value={form.lookingFor}
          onChange={(e) => update({ lookingFor: e.target.value })}
          placeholder="e.g. Working professional or student, calm, keeps shared areas tidy"
        />
      </Field>
    </div>
  );
}

// ---------------------------------------------------------------- 5. Location

export function LocationStep({ form, update }: StepProps) {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="City *">
          <select className={selectClasses + ' w-full'} value={form.city} onChange={(e) => update({ city: e.target.value, locality: '' })}>
            {CITY_OPTIONS.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <Field label="Area *" hint="So people can find your listing when they search an area.">
          <select className={selectClasses + ' w-full'} value={form.locality} onChange={(e) => update({ locality: e.target.value })}>
            <option value="">Choose an area</option>
            {localitiesOf(form.city).map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </Field>
      </div>

      <Field label="Address" hint="Optional. Write it any way you like: house number, society, lane, symbols, anything.">
        <textarea
          className={textareaClasses}
          rows={2}
          maxLength={500}
          value={form.address}
          onChange={(e) => update({ address: e.target.value })}
          placeholder="e.g. A-12/3, Shreeji Park, opp. Iscon Mega Mall, near 2nd gate"
        />
      </Field>
      <input
        aria-label="Nearby landmark"
        className={inputClasses}
        value={form.landmark}
        onChange={(e) => update({ landmark: e.target.value })}
        placeholder="Nearby landmark (optional), e.g. Vastrapur Lake, Shivranjani metro"
      />
      <p className="text-xs text-muted">The card shows the area and city. The full address is shown on the listing page.</p>
    </div>
  );
}
