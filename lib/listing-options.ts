// lib/listing-options.ts
// Everything that describes WHAT a place is and HOW it is lived in. One
// definition feeds the Post form, the server validators, the listing card and
// the listing page, so a new option is added in exactly one place.
//
// Saved in properties.details (jsonb, migration 018), so adding an option
// never needs a database change. Every field is optional.

export interface Option<K extends string = string> {
  key: K;
  label: string;
  hint?: string;
}

const opts = <K extends string>(list: readonly Option<K>[]) => list;

/** What is being offered. dbType maps onto the property_type enum used for search. */
export const KINDS = [
  { key: 'private_room', label: 'Private room', hint: 'Your own room in a home shared with others', dbType: 'Independent Room' },
  { key: 'shared_room', label: 'Shared room', hint: 'A bed in a room shared with others', dbType: 'Co-Living' },
  { key: 'flat', label: 'Entire flat', hint: 'Studio, 1RK or BHK, for one person or to share', dbType: 'Apartment' },
  { key: 'house', label: 'Independent house', hint: 'A whole house, bungalow or row house', dbType: 'Apartment' },
  { key: 'pg', label: 'PG', hint: 'Paying guest, often with meals and housekeeping', dbType: 'PG' },
  { key: 'hostel', label: 'Hostel', hint: 'A hostel bed, usually for students', dbType: 'Hostel' },
  { key: 'coliving', label: 'Co-living space', hint: 'Managed shared living with common areas', dbType: 'Co-Living' },
] as const;
export type KindKey = (typeof KINDS)[number]['key'];

export const POSTED_BY = opts([
  { key: 'owner', label: 'I own it' },
  { key: 'tenant', label: 'I live here', hint: 'Looking for a flatmate, or handing over my room' },
  { key: 'manager', label: 'I manage it for the owner', hint: 'Property manager or broker' },
]);

/** Layout of a whole flat or house. bedrooms is what gets saved for search. */
export const LAYOUTS = [
  { key: 'studio', label: 'Studio', bedrooms: 1 },
  { key: '1rk', label: '1 RK', bedrooms: 1 },
  { key: '1bhk', label: '1 BHK', bedrooms: 1 },
  { key: '2bhk', label: '2 BHK', bedrooms: 2 },
  { key: '3bhk', label: '3 BHK', bedrooms: 3 },
  { key: '4bhk_plus', label: '4+ BHK', bedrooms: 4 },
] as const;
export type LayoutKey = (typeof LAYOUTS)[number]['key'];

export const OCCUPANCY = opts([
  { key: 'single', label: 'Single', hint: 'One person per room' },
  { key: 'double', label: 'Double sharing' },
  { key: 'triple', label: 'Triple sharing' },
  { key: 'quad_plus', label: '4 or more sharing' },
]);

/** Who already lives there (for rooms in a shared home, and flatmate-wanted posts). */
export const RESIDENTS = opts([
  { key: 'working_men', label: 'Working men' },
  { key: 'working_women', label: 'Working women' },
  { key: 'students_boys', label: 'Male students' },
  { key: 'students_girls', label: 'Female students' },
  { key: 'family', label: 'A family' },
  { key: 'owner_lives_here', label: 'The owner lives here' },
  { key: 'nobody', label: 'Nobody right now' },
]);

export const SUITABLE_FOR = opts([
  { key: 'students', label: 'Students' },
  { key: 'professionals', label: 'Working professionals' },
  { key: 'families', label: 'Families' },
  { key: 'couples', label: 'Couples' },
]);

export const BATHROOM = opts([
  { key: 'attached', label: 'Attached bathroom' },
  { key: 'shared_one', label: 'Shared with one other person' },
  { key: 'common', label: 'Common bathroom' },
]);

export const KITCHEN = opts([
  { key: 'own', label: 'Own kitchen' },
  { key: 'shared', label: 'Shared kitchen, cooking allowed' },
  { key: 'no_cooking', label: 'No cooking allowed' },
  { key: 'meals_only', label: 'No kitchen, meals provided' },
]);

export const MEALS = opts([
  { key: 'breakfast', label: 'Breakfast' },
  { key: 'lunch', label: 'Lunch' },
  { key: 'dinner', label: 'Dinner' },
]);

/** Things the owner or the household provides to whoever stays. Shown on the listing. */
export const SERVICES = opts([
  { key: 'tiffin', label: 'Tiffin or meals on order' },
  { key: 'cook', label: 'Cook available' },
  { key: 'laundry', label: 'Laundry' },
  { key: 'housekeeping', label: 'Room cleaning' },
  { key: 'wifi', label: 'Wi-Fi' },
  { key: 'ro_water', label: 'Drinking water (RO)' },
  { key: 'power_backup', label: 'Power backup' },
  { key: 'security', label: 'Security or watchman' },
  { key: 'maintenance', label: 'Repairs handled by the owner' },
]);

export const BUILDING = opts([
  { key: 'society', label: 'Gated society or complex' },
  { key: 'apartment', label: 'Apartment building' },
  { key: 'house', label: 'Independent house' },
  { key: 'row_house', label: 'Row house or bungalow' },
]);

export const BILLS = opts([
  { key: 'included', label: 'Included in rent' },
  { key: 'extra_actual', label: 'Extra, as per actual use' },
  { key: 'extra_fixed', label: 'Extra, fixed amount' },
]);

export const BROKERAGE = opts([
  { key: 'none', label: 'No brokerage' },
  { key: 'applies', label: 'Brokerage applies' },
]);

/** What is within walking distance or a short ride. Useful for students and commuters. */
export const NEARBY = opts([
  { key: 'bus_stop', label: 'Bus stop' },
  { key: 'brts', label: 'BRTS stop' },
  { key: 'metro', label: 'Metro station' },
  { key: 'railway', label: 'Railway station' },
  { key: 'market', label: 'Market or groceries' },
  { key: 'college', label: 'College or university' },
  { key: 'office_hub', label: 'IT park or office area' },
  { key: 'hospital', label: 'Hospital or clinic' },
  { key: 'mall', label: 'Mall or cinema' },
  { key: 'park_gym', label: 'Park or gym' },
]);

// ----------------------------------------------------------------- the shape

export interface ListingDetails {
  kind?: KindKey;
  layout?: LayoutKey;
  postedBy?: string;
  occupancy?: string;
  residents?: { count?: number; who: string[] };
  suitableFor?: string[];
  bathroom?: string;
  kitchen?: string;
  meals?: string[];
  building?: string;
  floor?: string;
  lift?: boolean;
  bills?: string;
  nearby?: string[];
  brokerage?: string;
  agreement?: boolean;
  /** Keys of SERVICES. */
  services?: string[];
  /** Free text: prices and terms for the services, e.g. "Tiffin ₹3000 a month". */
  servicesNote?: string;
  /** Free text, for places posted by a tenant: who the owner is and what they are like. */
  landlordNote?: string;
}

/** Which questions make sense for each kind of place. */
export const FIELDS_BY_KIND: Record<
  KindKey,
  { layout?: boolean; occupancy?: boolean; residents?: boolean; bathroom?: boolean; kitchen?: boolean; meals?: boolean; building?: boolean }
> = {
  private_room: { residents: true, bathroom: true, kitchen: true, building: true },
  shared_room: { occupancy: true, residents: true, bathroom: true, kitchen: true, building: true },
  flat: { layout: true, building: true },
  house: { layout: true, building: true },
  pg: { occupancy: true, meals: true, bathroom: true, kitchen: true, building: true },
  hostel: { occupancy: true, meals: true, bathroom: true, kitchen: true },
  coliving: { occupancy: true, meals: true, bathroom: true, kitchen: true, building: true },
};

// ------------------------------------------------------------------ labelling

const label = <K extends string>(list: readonly Option<K>[], key?: string) => list.find((o) => o.key === key)?.label;
const labels = (list: readonly Option[], keys?: string[]) =>
  (keys ?? []).map((k) => label(list, k)).filter(Boolean) as string[];

export const kindOf = (key?: string) => KINDS.find((k) => k.key === key);
export const layoutOf = (key?: string) => LAYOUTS.find((l) => l.key === key);

/**
 * Short name for the card and title, e.g. "2 BHK flat", "Girls PG",
 * "Triple sharing", "Private room".
 */
export function kindName(details: ListingDetails | null | undefined, genderPref?: string): string {
  const kind = details?.kind;
  const layout = layoutOf(details?.layout)?.label;
  const audience = genderPref === 'Female' ? 'Girls' : genderPref === 'Male' ? 'Boys' : '';
  switch (kind) {
    case 'flat':
      return layout ? (details?.layout === 'studio' ? 'Studio flat' : `${layout} flat`) : 'Entire flat';
    case 'house':
      return layout ? `${layout} house` : 'Independent house';
    case 'pg':
      return audience ? `${audience} PG` : 'PG';
    case 'hostel':
      return audience ? `${audience} hostel` : 'Hostel';
    case 'shared_room':
      return label(OCCUPANCY, details?.occupancy) ?? 'Shared room';
    case 'coliving':
      return 'Co-living';
    case 'private_room':
      return 'Private room';
    default:
      return '';
  }
}

/** Up to three highlights for a listing card, most useful first. */
export function cardTags(details: ListingDetails | null | undefined): string[] {
  if (!details) return [];
  const tags: string[] = [];
  if ((details.kind === 'pg' || details.kind === 'hostel' || details.kind === 'coliving') && details.occupancy) {
    tags.push(label(OCCUPANCY, details.occupancy)!);
  }
  if (details.bathroom === 'attached') tags.push('Attached bathroom');
  if (details.meals?.length) tags.push('Meals included');
  if (details.bills === 'included') tags.push('Bills included');
  if (details.brokerage === 'none') tags.push('No brokerage');
  if (details.lift) tags.push('Lift');
  return tags.slice(0, 3);
}

/** Rows for the "About the place" section of the listing page. Empty rows are left out. */
export function placeFacts(details: ListingDetails | null | undefined, genderPref?: string): [string, string][] {
  const d = details;
  if (!d) return [];
  const rows: [string, string | undefined][] = [
    ['Type', kindName(d, genderPref) || undefined],
    ['Posted by', label(POSTED_BY, d.postedBy)],
    ['Sharing', d.kind === 'private_room' || d.kind === 'flat' || d.kind === 'house' ? undefined : label(OCCUPANCY, d.occupancy)],
    [
      'Who lives there',
      d.residents?.who?.length || d.residents?.count != null
        ? [d.residents?.count != null ? `${d.residents.count} ${d.residents.count === 1 ? 'person' : 'people'}` : '', ...labels(RESIDENTS, d.residents?.who)]
            .filter(Boolean)
            .join(' · ')
        : undefined,
    ],
    ['Bathroom', label(BATHROOM, d.bathroom)],
    ['Kitchen', label(KITCHEN, d.kitchen)],
    ['Meals included', d.meals?.length ? labels(MEALS, d.meals).join(', ') : undefined],
    ['Services', d.services?.length ? labels(SERVICES, d.services).join(', ') : undefined],
    [
      'Building',
      [label(BUILDING, d.building), d.floor && `Floor: ${d.floor}`, d.lift ? 'Lift' : undefined].filter(Boolean).join(' · ') || undefined,
    ],
    ['Electricity and water', label(BILLS, d.bills)],
    ['Best for', d.suitableFor?.length ? labels(SUITABLE_FOR, d.suitableFor).join(', ') : undefined],
    ['Close to', d.nearby?.length ? labels(NEARBY, d.nearby).join(', ') : undefined],
    ['Brokerage', label(BROKERAGE, d.brokerage)],
    ['Rent agreement', d.agreement === true ? 'Provided' : d.agreement === false ? 'Not provided' : undefined],
  ];
  return rows.filter((r): r is [string, string] => !!r[1]);
}
