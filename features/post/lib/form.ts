// features/post/lib/form.ts
// The "Post a room" form. Every field is kept exactly as the person typed it
// (plain strings). Nothing is validated while typing, and no character is
// rejected: commas, digits, symbols and any language are all fine. Only two
// things are required to publish: a monthly rent and an area. Everything else
// is optional and gets a sensible default.

import { CITIES, DEFAULT_CITY, coordsFor } from '@/lib/cities';
import { todayInIndia } from '@/lib/utils/dates';
import { KINDS, LAYOUTS, kindName, type KindKey, type ListingDetails } from '@/lib/listing-options';

export { KINDS };

/** Names must match the amenities table (supabase seed). */
export const AMENITIES = [
  'WiFi', 'AC', 'Washing Machine', 'Fridge', 'Microwave', 'Geyser', 'TV', 'Sofa', 'Dining Table', 'Wardrobe',
  'Study Table', 'Gym', 'Swimming Pool', 'Parking', 'Balcony', 'Power Backup', 'Security', 'CCTV',
  'Housekeeping', 'Laundry Service',
];

/** Suggested photo sections. People can add their own, e.g. "Terrace" or "Society gate". */
export const PHOTO_SECTIONS = ['Bedroom', 'Living room', 'Kitchen', 'Bathroom', 'Balcony', 'Building and surroundings'];

export type PhotoStatus = 'pending' | 'uploading' | 'done' | 'failed';

export interface PhotoDraft {
  id: string;
  file: File;
  /** Local preview URL (object URL); revoked when the photo is removed. */
  preview: string;
  /** Section the photo belongs to (any text). */
  category: string;
  status: PhotoStatus;
  /** Public URL once uploaded. */
  url?: string;
  /** True once the photo is recorded on the listing. */
  registered?: boolean;
  error?: string;
}

export interface PostingForm {
  // What it is
  kind: KindKey;
  layout: string;
  postedBy: string;
  // Money and dates
  title: string;
  rent: string;
  deposit: string;
  maintenance: string;
  availableFrom: string;
  minStay: string;
  // The place
  occupancy: string;
  residentsCount: string;
  residentsWho: string[];
  bathroom: string;
  kitchen: string;
  meals: string[];
  services: string[];
  servicesNote: string;
  landlordNote: string;
  building: string;
  floor: string;
  lift: boolean;
  bills: string;
  suitableFor: string[];
  nearby: string[];
  brokerage: string;
  agreement: '' | 'yes' | 'no';
  // Details
  bedrooms: string;
  bathrooms: string;
  sizeSqft: string;
  furnished: 'Full' | 'Semi' | 'Unfurnished';
  description: string;
  amenities: string[];
  amenitiesOther: string;
  // Rules
  houseRules: string;
  smoking: boolean;
  pets: boolean;
  gender: 'Any' | 'Male' | 'Female';
  food: 'Both' | 'Veg';
  lookingFor: string;
  // Location
  city: string;
  locality: string;
  address: string;
  landmark: string;
  photos: PhotoDraft[];
}

export const EMPTY_FORM: PostingForm = {
  kind: 'private_room',
  layout: '',
  postedBy: '',
  title: '',
  rent: '',
  deposit: '',
  maintenance: '',
  availableFrom: '',
  minStay: 'Flexible',
  occupancy: '',
  residentsCount: '',
  residentsWho: [],
  bathroom: '',
  kitchen: '',
  meals: [],
  services: [],
  servicesNote: '',
  landlordNote: '',
  building: '',
  floor: '',
  lift: false,
  bills: '',
  suitableFor: [],
  nearby: [],
  brokerage: '',
  agreement: '',
  bedrooms: '',
  bathrooms: '',
  sizeSqft: '',
  furnished: 'Semi',
  description: '',
  amenities: [],
  amenitiesOther: '',
  houseRules: '',
  smoking: false,
  pets: false,
  gender: 'Any',
  food: 'Both',
  lookingFor: '',
  city: DEFAULT_CITY,
  locality: '',
  address: '',
  landmark: '',
  photos: [],
};

// ----------------------------------------------------------------- numbers

/**
 * Reads an amount however it was typed: "15000", "15,000", "₹ 15,000/-",
 * "15k", "1.5k", "Rs. 12000 per month". Returns null if there is no number.
 */
export function parseAmount(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  // "-500" is a typo, not 500: refuse it instead of quietly dropping the sign.
  if (/^[-−–—]\s*[\d.]/.test(t)) return null;
  const k = t.match(/(\d[\d,]*(?:\.\d+)?)\s*k\b/);
  if (k) return Math.round(Number(k[1].replace(/,/g, '')) * 1000);
  const m = t.match(/\d[\d,]*(?:\.\d+)?/);
  if (!m) return null;
  const n = Math.round(Number(m[0].replace(/,/g, '')));
  return Number.isFinite(n) ? n : null;
}

/** Whole number from free text, or a fallback when blank/unreadable. */
export function parseCount(text: string, fallback: number): number {
  const n = parseAmount(text);
  return n == null ? fallback : Math.min(50, Math.max(0, n));
}

export const MAX_RENT = 10_000_000;

// -------------------------------------------------------------- what is required

export interface Problem {
  step: 1 | 5;
  message: string;
}

/** The only two things needed to publish. */
export function problems(form: PostingForm): Problem[] {
  const out: Problem[] = [];
  const rent = parseAmount(form.rent);
  if (!rent || rent < 1) out.push({ step: 1, message: 'Enter the monthly rent (for example 12000).' });
  else if (rent > MAX_RENT) out.push({ step: 1, message: 'That rent is too large. Check the number.' });
  if (!form.city || !form.locality) out.push({ step: 5, message: 'Choose the city and the area.' });
  return out;
}

// ---------------------------------------------------------- structured details

/** Only the answers that were actually given, in the saved shape. */
export function buildDetails(form: PostingForm): ListingDetails {
  const d: ListingDetails = { kind: form.kind };
  const set = <K extends keyof ListingDetails>(key: K, value: ListingDetails[K] | '' | undefined) => {
    if (value === '' || value === undefined || (Array.isArray(value) && value.length === 0)) return;
    d[key] = value as ListingDetails[K];
  };
  set('layout', form.layout as ListingDetails['layout']);
  set('postedBy', form.postedBy);
  set('occupancy', form.occupancy);
  const count = form.residentsCount.trim() ? parseCount(form.residentsCount, 0) : undefined;
  if (count !== undefined || form.residentsWho.length) d.residents = { count, who: form.residentsWho };
  set('bathroom', form.bathroom);
  set('kitchen', form.kitchen);
  set('meals', form.meals);
  set('services', form.services);
  set('servicesNote', form.servicesNote.trim());
  if (form.postedBy === 'tenant') set('landlordNote', form.landlordNote.trim());
  set('building', form.building);
  set('floor', form.floor.trim());
  if (form.lift) d.lift = true;
  set('bills', form.bills);
  set('suitableFor', form.suitableFor);
  set('nearby', form.nearby);
  set('brokerage', form.brokerage);
  if (form.agreement) d.agreement = form.agreement === 'yes';
  return d;
}

/** "2 BHK flat", "Girls PG", "Triple sharing"… for titles and the review. */
export const formKindName = (form: PostingForm) =>
  kindName(buildDetails(form), form.gender) || KINDS.find((k) => k.key === form.kind)!.label;

// --------------------------------------------------------- generated defaults

export function effectiveTitle(form: PostingForm): string {
  const own = form.title.trim();
  if (own) return own;
  return `${formKindName(form)} in ${form.locality || form.city}`;
}

export function effectiveDescription(form: PostingForm): string {
  const parts: string[] = [];
  const own = form.description.trim();
  parts.push(
    own ||
      `${formKindName(form)} available${form.availableFrom ? ` from ${form.availableFrom}` : ' now'} in ${
        form.locality || form.city
      }.`
  );
  const extras: [string, string][] = [
    ['Also available', form.amenitiesOther],
    ['House rules', form.houseRules],
    ['Minimum stay', form.minStay === 'Flexible' ? '' : form.minStay],
    ['Looking for', form.lookingFor],
  ];
  for (const [label, value] of extras) if (value.trim()) parts.push(`${label}: ${value.trim()}`);
  return parts.join('\n\n').slice(0, 5000);
}

export function effectiveAddress(form: PostingForm): string {
  const parts = [form.address.trim(), form.landmark.trim() && `Near ${form.landmark.trim()}`].filter(Boolean);
  return (parts.join(', ') || `${form.locality}, ${form.city}`).slice(0, 500);
}

function bedroomsFor(form: PostingForm): number {
  const layout = LAYOUTS.find((l) => l.key === form.layout);
  if ((form.kind === 'flat' || form.kind === 'house') && layout) return layout.bedrooms;
  return parseCount(form.bedrooms, 1);
}

/** What the createProperty action expects. */
export function buildPayload(form: PostingForm) {
  const pin = coordsFor(form.city, form.locality);
  return {
    title: effectiveTitle(form).slice(0, 200),
    description: effectiveDescription(form),
    monthly_rent: parseAmount(form.rent) ?? 0,
    security_deposit: parseAmount(form.deposit) ?? 0,
    maintenance_fee: parseAmount(form.maintenance) ?? undefined,
    property_type: KINDS.find((k) => k.key === form.kind)!.dbType,
    address: effectiveAddress(form),
    locality: form.locality,
    city: form.city,
    latitude: pin.lat,
    longitude: pin.lng,
    bedrooms: bedroomsFor(form),
    bathrooms: parseCount(form.bathrooms, 1),
    balcony: form.amenities.includes('Balcony'),
    parking: form.amenities.includes('Parking'),
    furnished: form.furnished,
    size_sqft: parseAmount(form.sizeSqft) || undefined,
    available_from: form.availableFrom || todayInIndia(),
    gender_preference: form.gender,
    smoking_allowed: form.smoking,
    pets_allowed: form.pets,
    food_preference: form.food,
    details: buildDetails(form),
    amenities: form.amenities,
  };
}

export const CITY_OPTIONS = CITIES;
