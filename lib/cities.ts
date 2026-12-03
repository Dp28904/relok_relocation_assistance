// lib/cities.ts
// The ONLY place that lists where Relok operates. UI dropdowns, validators,
// the post wizard, onboarding and map helpers all read from here, and the
// database enforces the same list (migration 016). Pure data, safe to import
// from client and server code.
//
// To open a new city: add it here and add it to the CHECK constraints in a
// new migration (see 016_gujarat_cities.sql).

export interface Locality {
  /** Approximate centre, good enough for sorting and a map pin. */
  lat: number;
  lng: number;
}

export interface CityInfo {
  state: string;
  /** Neighbourhoods people actually search by. */
  localities: Record<string, Locality>;
  /** Institutions around the city, to prefill "college / workplace" fields. */
  colleges: string[];
}

export const CITY_DATA = {
  Ahmedabad: {
    state: 'Gujarat',
    localities: {
      Satellite: { lat: 23.03, lng: 72.517 },
      Bodakdev: { lat: 23.0396, lng: 72.51 },
      Vastrapur: { lat: 23.0372, lng: 72.529 },
      Navrangpura: { lat: 23.0395, lng: 72.56 },
      'Prahlad Nagar': { lat: 23.012, lng: 72.509 },
      Thaltej: { lat: 23.0510, lng: 72.506 },
      'SG Highway': { lat: 23.078, lng: 72.507 },
      Bopal: { lat: 23.03, lng: 72.466 },
      Gota: { lat: 23.098, lng: 72.541 },
      Chandkheda: { lat: 23.107, lng: 72.585 },
      Maninagar: { lat: 22.996, lng: 72.603 },
      Paldi: { lat: 23.0105, lng: 72.56 },
      Ellisbridge: { lat: 23.0225, lng: 72.5714 },
    },
    colleges: [
      'Indian Institute of Management Ahmedabad (IIMA)',
      'Nirma University',
      'CEPT University',
      'Gujarat University',
      'LD College of Engineering',
      'Ahmedabad University',
      'National Institute of Design (NID)',
      'Gujarat Technological University (GTU)',
      'GLS University',
      'Indus University',
    ],
  },
  Gandhinagar: {
    state: 'Gujarat',
    localities: {
      'Sector 7': { lat: 23.226, lng: 72.656 },
      'Sector 11': { lat: 23.23, lng: 72.65 },
      'Sector 21': { lat: 23.209, lng: 72.654 },
      'Sector 28': { lat: 23.2, lng: 72.66 },
      Infocity: { lat: 23.2038, lng: 72.6338 },
      Kudasan: { lat: 23.189, lng: 72.611 },
      Sargasan: { lat: 23.193, lng: 72.59 },
      Raysan: { lat: 23.1573, lng: 72.6643 },
      Koba: { lat: 23.148, lng: 72.605 },
      'GIFT City': { lat: 23.161, lng: 72.685 },
    },
    colleges: [
      'Indian Institute of Technology Gandhinagar (IITGN)',
      'Government Engineering College Gandhinagar (GEC)',
      'Pandit Deendayal Energy University (PDEU)',
      'Gujarat National Law University (GNLU)',
      'National Forensic Sciences University (NFSU)',
      'DA-IICT',
      'Indian Institute of Information Technology Vadodara (Gandhinagar campus)',
    ],
  },
} as const satisfies Record<string, CityInfo>;

export type CityName = keyof typeof CITY_DATA;

/** In display order. */
export const CITIES = Object.keys(CITY_DATA) as CityName[];

export const DEFAULT_CITY: CityName = 'Ahmedabad';

export const isCity = (value: unknown): value is CityName =>
  typeof value === 'string' && value in CITY_DATA;

/** Falls back to the default city for anything we don't operate in. */
export const asCity = (value: unknown): CityName => (isCity(value) ? value : DEFAULT_CITY);

export const localitiesOf = (city: string) => Object.keys(CITY_DATA[asCity(city)].localities);

export const collegesOf = (city: string): string[] => [...CITY_DATA[asCity(city)].colleges];

/** Pin for a locality; falls back to the city's first locality. */
export function coordsFor(city: string, locality?: string | null): Locality {
  const info = CITY_DATA[asCity(city)].localities as Record<string, Locality>;
  return (locality && info[locality]) || Object.values(info)[0];
}

/** "Satellite, Ahmedabad" strings for address autocomplete. */
export const addressSuggestions = (city: string) =>
  localitiesOf(city).map((l) => `${l}, ${asCity(city)}`);

/** Reverse of addressSuggestions: coordinates for "Satellite, Ahmedabad". */
export function coordsForAddress(address: string): Locality | undefined {
  for (const city of CITIES) {
    for (const [name, pos] of Object.entries(CITY_DATA[city].localities)) {
      if (address.toLowerCase().includes(name.toLowerCase())) return pos as Locality;
    }
  }
  return undefined;
}
