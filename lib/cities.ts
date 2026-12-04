// lib/cities.ts
// The ONLY place that lists where Relok operates. UI dropdowns, validators,
// the post wizard, onboarding and map helpers all read from here, and the
// database enforces the same list of cities (migrations 016 and 026). Pure
// data, safe to import from client and server code.
//
// Relok launches in Gandhinagar first, so it is the default city and comes first.
// Ahmedabad is listed but marked coming soon (COMING_SOON_CITIES below).
//
// To open a new city: add it here and add it to the CHECK constraints in a
// new migration (see 016_gujarat_cities.sql and 026_gandhinagar_first.sql).

export interface Locality {
  /** Approximate centre, good enough for sorting and a map pin. */
  lat: number;
  lng: number;
  /** Heading it is listed under in dropdowns. Localities without one are listed plainly. */
  group?: string;
}

/** A well-known place people write in an address ("near Akshardham"), resolved to the area it sits in. */
export interface Landmark {
  lat: number;
  lng: number;
  /** A key of the city's localities. */
  area: string;
}

export interface CityInfo {
  state: string;
  /** City centre. The map pin when no area is known. */
  centre: { lat: number; lng: number };
  /** Neighbourhoods people actually search by. */
  localities: Record<string, Locality>;
  /** Places people mention in addresses, mapped to the area they are in. Optional. */
  landmarks?: Record<string, Landmark>;
  /** Institutions around the city, to prefill "college / workplace" fields. */
  colleges: string[];
}

export const CITY_DATA = {
  // Gandhinagar: the launch city. Sector centres and area centres come from OpenStreetMap and are approximate.
  Gandhinagar: {
    state: 'Gujarat',
    centre: { lat: 23.2156, lng: 72.6369 },
    localities: {
      // Sectors 1 to 30: the planned city. Centres are approximate (taken from OpenStreetMap).
      'Sector 1': { lat: 23.203, lng: 72.6445, group: 'Sectors' },
      'Sector 2': { lat: 23.2022, lng: 72.6371, group: 'Sectors' },
      'Sector 3': { lat: 23.2043, lng: 72.6298, group: 'Sectors' },
      'Sector 4': { lat: 23.2095, lng: 72.6231, group: 'Sectors' },
      'Sector 5': { lat: 23.2182, lng: 72.6277, group: 'Sectors' },
      'Sector 6': { lat: 23.2152, lng: 72.6356, group: 'Sectors' },
      'Sector 7': { lat: 23.2107, lng: 72.6425, group: 'Sectors' },
      'Sector 8': { lat: 23.2061, lng: 72.6508, group: 'Sectors' },
      'Sector 9': { lat: 23.2138, lng: 72.6632, group: 'Sectors' },
      'Sector 10': { lat: 23.2156, lng: 72.655, group: 'Sectors' },
      'Sector 11': { lat: 23.2196, lng: 72.6479, group: 'Sectors' },
      'Sector 12': { lat: 23.2224, lng: 72.6411, group: 'Sectors' },
      'Sector 13': { lat: 23.2275, lng: 72.6333, group: 'Sectors' },
      'Sector 14': { lat: 23.2369, lng: 72.6328, group: 'Sectors' },
      'Sector 15': { lat: 23.2339, lng: 72.639, group: 'Sectors' },
      'Sector 16': { lat: 23.2304, lng: 72.6465, group: 'Sectors' },
      'Sector 17': { lat: 23.2276, lng: 72.6537, group: 'Sectors' },
      'Sector 18': { lat: 23.2168, lng: 72.6647, group: 'Sectors' },
      'Sector 19': { lat: 23.2223, lng: 72.6695, group: 'Sectors' },
      'Sector 20': { lat: 23.2283, lng: 72.6721, group: 'Sectors' },
      'Sector 21': { lat: 23.2316, lng: 72.6645, group: 'Sectors' },
      'Sector 22': { lat: 23.2358, lng: 72.6573, group: 'Sectors' },
      'Sector 23': { lat: 23.2377, lng: 72.6509, group: 'Sectors' },
      'Sector 24': { lat: 23.2421, lng: 72.6439, group: 'Sectors' },
      'Sector 25': { lat: 23.248, lng: 72.637, group: 'Sectors' },
      'Sector 26': { lat: 23.2543, lng: 72.6406, group: 'Sectors' },
      'Sector 27': { lat: 23.2514, lng: 72.6498, group: 'Sectors' },
      'Sector 28': { lat: 23.247, lng: 72.6563, group: 'Sectors' },
      'Sector 29': { lat: 23.2441, lng: 72.6629, group: 'Sectors' },
      'Sector 30': { lat: 23.2403, lng: 72.6712, group: 'Sectors' },
      // Suburbs and villages around the city where people rent.
      Infocity: { lat: 23.1933, lng: 72.6349, group: 'Areas and nearby' },
      'GIFT City': { lat: 23.162, lng: 72.687, group: 'Areas and nearby' },
      Kudasan: { lat: 23.1704, lng: 72.6234, group: 'Areas and nearby' },
      Sargasan: { lat: 23.19, lng: 72.6155, group: 'Areas and nearby' },
      Raysan: { lat: 23.167, lng: 72.658, group: 'Areas and nearby' },
      Randesan: { lat: 23.1791, lng: 72.6473, group: 'Areas and nearby' },
      Koba: { lat: 23.145, lng: 72.636, group: 'Areas and nearby' },
      Ambapur: { lat: 23.1505, lng: 72.6095, group: 'Areas and nearby' },
      Palaj: { lat: 23.2197, lng: 72.6946, group: 'Areas and nearby' },
      Pethapur: { lat: 23.2659, lng: 72.669, group: 'Areas and nearby' },
      Vavol: { lat: 23.2276, lng: 72.6221, group: 'Areas and nearby' },
      Lekawada: { lat: 23.2635, lng: 72.6942, group: 'Areas and nearby' },
      Chiloda: { lat: 23.2267, lng: 72.7305, group: 'Areas and nearby' },
      Adalaj: { lat: 23.1647, lng: 72.5821, group: 'Areas and nearby' },
      Uvarsad: { lat: 23.2091, lng: 72.5874, group: 'Areas and nearby' },
      Zundal: { lat: 23.1354, lng: 72.582, group: 'Areas and nearby' },
      Randheja: { lat: 23.2917, lng: 72.6381, group: 'Areas and nearby' },
    },
    // Where a landmark has a known official sector, that is used; otherwise the nearest area centre.
    landmarks: {
      Akshardham: { lat: 23.2237, lng: 72.6642, area: 'Sector 20' },
      'Mahatma Mandir': { lat: 23.2339, lng: 72.6333, area: 'Sector 13' },
      Sachivalaya: { lat: 23.2151, lng: 72.6588, area: 'Sector 10' },
      Secretariat: { lat: 23.2151, lng: 72.6588, area: 'Sector 10' },
      'Gandhinagar Railway Station': { lat: 23.2348, lng: 72.6303, area: 'Sector 14' },
      'Gandhinagar Capital Station': { lat: 23.2348, lng: 72.6303, area: 'Sector 14' },
      'Gandhinagar Bus Stand': { lat: 23.2167, lng: 72.6422, area: 'Sector 11' },
      'Sarita Udyan': { lat: 23.2026, lng: 72.6598, area: 'Sector 8' },
      'Swarnim Park': { lat: 23.2246, lng: 72.6457, area: 'Sector 12' },
      'Dandi Kutir': { lat: 23.2328, lng: 72.6312, area: 'Sector 13' },
      'Civil Hospital': { lat: 23.2197, lng: 72.6418, area: 'Sector 12' },
      'IIT Gandhinagar': { lat: 23.2148, lng: 72.6866, area: 'Palaj' },
      IITGN: { lat: 23.2148, lng: 72.6866, area: 'Palaj' },
      PDEU: { lat: 23.1564, lng: 72.6651, area: 'Raysan' },
      PDPU: { lat: 23.1564, lng: 72.6651, area: 'Raysan' },
      'Pandit Deendayal Energy University': { lat: 23.1564, lng: 72.6651, area: 'Raysan' },
      GNLU: { lat: 23.1518, lng: 72.6603, area: 'Koba' },
      'Gujarat National Law University': { lat: 23.1518, lng: 72.6603, area: 'Koba' },
      'DA-IICT': { lat: 23.1884, lng: 72.6282, area: 'Infocity' },
      DAIICT: { lat: 23.1884, lng: 72.6282, area: 'Infocity' },
      NFSU: { lat: 23.2096, lng: 72.6624, area: 'Sector 9' },
      'National Forensic Sciences University': { lat: 23.2096, lng: 72.6624, area: 'Sector 9' },
      'NID Gandhinagar': { lat: 23.1867, lng: 72.6315, area: 'Infocity' },
      NIFT: { lat: 23.1914, lng: 72.6292, area: 'Infocity' },
      'Central University of Gujarat': { lat: 23.2452, lng: 72.662, area: 'Sector 29' },
      'Karnavati University': { lat: 23.2023, lng: 72.5836, area: 'Uvarsad' },
      'Adalaj Stepwell': { lat: 23.1671, lng: 72.5802, area: 'Adalaj' },
      'Swagat Mall': { lat: 23.1603, lng: 72.5874, area: 'Adalaj' },
      'Swarnim Gujarat Sports University': { lat: 23.2318, lng: 72.6385, area: 'Sector 15' },
      'GMERS Hospital': { lat: 23.2183, lng: 72.6406, area: 'Sector 12' },
    },
    colleges: [
      'Indian Institute of Technology Gandhinagar (IITGN)',
      'Government Engineering College Gandhinagar (GEC)',
      'Pandit Deendayal Energy University (PDEU)',
      'Gujarat National Law University (GNLU)',
      'National Forensic Sciences University (NFSU)',
      'DA-IICT',
      'National Institute of Design (NID) Gandhinagar',
      'National Institute of Fashion Technology (NIFT) Gandhinagar',
      'Central University of Gujarat',
      'Swarnim Gujarat Sports University',
      'Karnavati University',
      'Indian Institute of Information Technology Vadodara (Gandhinagar campus)',
    ],
  },
  Ahmedabad: {
    state: 'Gujarat',
    centre: { lat: 23.0225, lng: 72.5714 },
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
} as const satisfies Record<string, CityInfo>;

export type CityName = keyof typeof CITY_DATA;

/** In display order. */
export const CITIES = Object.keys(CITY_DATA) as CityName[];

/**
 * Cities shown in the dropdowns but not open yet. Picking one opens a "coming soon" popup instead
 * of changing the city. Remove a city from this list to open it.
 */
export const COMING_SOON_CITIES: readonly CityName[] = ['Ahmedabad'];

export function isComingSoon(city: string): boolean {
  return (COMING_SOON_CITIES as readonly string[]).includes(city);
}

/** The launch city. New accounts, empty forms and unknown values all fall back to it. */
export const DEFAULT_CITY: CityName = 'Gandhinagar';

export const isCity = (value: unknown): value is CityName =>
  typeof value === 'string' && value in CITY_DATA;

/** Falls back to the default city for anything we don't operate in. */
export const asCity = (value: unknown): CityName => (isCity(value) ? value : DEFAULT_CITY);

/**
 * A city people can browse: a known city that is open. Anything else, including a "coming soon" city
 * (even when it is on the member's profile or in a link), gives the launch city.
 */
export const openCity = (value: unknown): CityName => {
  const c = asCity(value);
  return isComingSoon(c) ? DEFAULT_CITY : c;
};

export const localitiesOf = (city: string) => Object.keys(CITY_DATA[asCity(city)].localities);

/** Localities under their headings ("Sectors", "Areas and nearby"), for dropdowns. A city without headings is one plain list. */
export function localityGroups(city: string): { label: string | null; names: string[] }[] {
  const groups: { label: string | null; names: string[] }[] = [];
  for (const [name, info] of Object.entries(CITY_DATA[asCity(city)].localities as Record<string, Locality>)) {
    const label = info.group ?? null;
    const group = groups.find((g) => g.label === label);
    if (group) group.names.push(name);
    else groups.push({ label, names: [name] });
  }
  return groups;
}

/** A real area of the city to show as an example in search boxes. */
export const exampleArea = (city: string) => (asCity(city) === 'Gandhinagar' ? 'Sector 21' : 'Satellite');

export const collegesOf = (city: string): string[] => [...CITY_DATA[asCity(city)].colleges];

/** Pin for a locality; falls back to the city centre. */
export function coordsFor(city: string, locality?: string | null): { lat: number; lng: number } {
  const info = CITY_DATA[asCity(city)];
  const found = locality ? (info.localities as Record<string, Locality>)[locality] : undefined;
  return found ?? info.centre;
}

// ------------------------------------------------------------ reading places out of free text

/**
 * Lower-case words only, with every spelling of "sector" folded to one ("Sec-21", "sect 21",
 * "sector21" and "Sector 21" all become "sector 21"), so addresses people type match the list.
 */
export const normalizePlace = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\bsec(?:t|tor)?\s*(\d+)/g, 'sector $1')
    .trim();

/**
 * Which known area of a city a piece of free text mentions, matching whole words only
 * ("Sector 21" is not "Sector 2"). Area names win; failing that a landmark ("near Akshardham")
 * gives the area it is in. When several match, the longest name wins.
 */
export function areaIn(city: string, text: string | null | undefined): string | null {
  if (!text) return null;
  const padded = ` ${normalizePlace(text)} `;
  const info = CITY_DATA[asCity(city)] as CityInfo;
  const longest = (names: string[]) =>
    names.reduce<string | null>((best, n) => (padded.includes(` ${normalizePlace(n)} `) && (!best || n.length > best.length) ? n : best), null);
  const area = longest(Object.keys(info.localities));
  if (area) return area;
  const landmark = longest(Object.keys(info.landmarks ?? {}));
  return landmark ? info.landmarks![landmark].area : null;
}

/** "Satellite, Ahmedabad" strings for address autocomplete. */
export const addressSuggestions = (city: string) =>
  localitiesOf(city).map((l) => `${l}, ${asCity(city)}`);

/** Coordinates for an address that names a known area or landmark, in any launch city. */
export function coordsForAddress(address: string): { lat: number; lng: number } | undefined {
  for (const city of CITIES) {
    const area = areaIn(city, address);
    if (area) return coordsFor(city, area);
  }
  return undefined;
}
