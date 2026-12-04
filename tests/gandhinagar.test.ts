import { describe, expect, it } from 'vitest';
import { CITY_DATA, areaIn, coordsFor, coordsForAddress, localitiesOf, localityGroups, normalizePlace } from '@/lib/cities';
import { areaMentioned, haversineKm, knownArea, placeRelativeTo } from '@/lib/geo';

const G = CITY_DATA.Gandhinagar;
const places = G.localities as Record<string, { lat: number; lng: number; group?: string }>;

describe('Gandhinagar is fully marked', () => {
  it('lists every sector from 1 to 30, once each', () => {
    const names = localitiesOf('Gandhinagar');
    for (let n = 1; n <= 30; n++) expect(names, `Sector ${n}`).toContain(`Sector ${n}`);
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((x) => /^Sector \d+$/.test(x))).toHaveLength(30);
  });

  it('includes the suburbs people rent in', () => {
    for (const a of ['Infocity', 'GIFT City', 'Kudasan', 'Sargasan', 'Raysan', 'Koba', 'Randesan', 'Pethapur', 'Palaj', 'Adalaj']) {
      expect(localitiesOf('Gandhinagar'), a).toContain(a);
    }
  });

  it('keeps every centre inside the Gandhinagar area, so none is mistyped', () => {
    for (const [name, p] of Object.entries(places)) {
      expect(p.lat, name).toBeGreaterThan(23.1);
      expect(p.lat, name).toBeLessThan(23.32);
      expect(p.lng, name).toBeGreaterThan(72.55);
      expect(p.lng, name).toBeLessThan(72.76);
    }
  });

  it('puts sectors in a plausible order on the map: neighbours are close, far sectors are far', () => {
    const km = (a: string, b: string) => haversineKm(places[a], places[b]);
    expect(km('Sector 21', 'Sector 22')).toBeLessThan(2);
    expect(km('Sector 21', 'Sector 20')).toBeLessThan(2);
    expect(km('Sector 1', 'Sector 26')).toBeGreaterThan(4);
  });

  it('groups the dropdown into Sectors and Areas, and Ahmedabad stays one plain list', () => {
    const groups = localityGroups('Gandhinagar');
    expect(groups.map((g) => g.label)).toEqual(['Sectors', 'Areas and nearby']);
    expect(groups[0].names).toHaveLength(30);
    expect(localityGroups('Ahmedabad')).toEqual([{ label: null, names: localitiesOf('Ahmedabad') }]);
  });

  it('points every landmark at a real area, close to where the landmark is', () => {
    for (const [name, l] of Object.entries(G.landmarks)) {
      expect(places[l.area], `${name} → ${l.area}`).toBeDefined();
      // Sectors are about 1 km across, so a landmark is never far from the centre of its area.
      expect(haversineKm(l, places[l.area]), name).toBeLessThan(3);
    }
  });
});

describe('reading Gandhinagar places out of addresses', () => {
  it('understands every way people write a sector', () => {
    for (const text of ['Sector 21', 'Sec-21', 'sec 21', 'Sect. 21', 'sector21', 'Plot 5, SECTOR-21, Gandhinagar']) {
      expect(areaMentioned('Gandhinagar', text), text).toBe('Sector 21');
    }
    expect(normalizePlace('Sec-7/A')).toBe('sector 7 a');
  });

  it('never mistakes one sector for another', () => {
    expect(areaMentioned('Gandhinagar', 'Sector 2')).toBe('Sector 2');
    expect(areaMentioned('Gandhinagar', 'Sector 21')).not.toBe('Sector 2');
    expect(areaMentioned('Gandhinagar', 'Sector 1, near the park')).toBe('Sector 1');
    expect(areaMentioned('Gandhinagar', 'House 12, Sector 11 market')).toBe('Sector 11');
    expect(areaMentioned('Gandhinagar', 'Sector 31')).toBeNull();
  });

  it('knows landmarks and puts them in their area', () => {
    expect(areaMentioned('Gandhinagar', 'Near Akshardham metro')).toBe('Sector 20');
    expect(areaMentioned('Gandhinagar', 'opp. Mahatma Mandir')).toBe('Sector 13');
    expect(areaMentioned('Gandhinagar', '5 min from IITGN')).toBe('Palaj');
    expect(areaMentioned('Gandhinagar', 'behind PDEU gate')).toBe('Raysan');
    expect(areaIn('Gandhinagar', 'Karnavati University road')).toBe('Uvarsad');
  });

  it('prefers a named area over a landmark when both appear', () => {
    expect(areaMentioned('Gandhinagar', 'Sector 21, near Akshardham')).toBe('Sector 21');
  });

  it('does not use Gandhinagar landmarks for Ahmedabad addresses', () => {
    expect(areaMentioned('Ahmedabad', 'Civil Hospital road')).toBeNull();
    expect(areaMentioned('Ahmedabad', 'Near Satellite Road')).toBe('Satellite');
  });

  it('accepts the area in the link in any spelling', () => {
    expect(knownArea('Gandhinagar', 'sec 7')).toBe('Sector 7');
    expect(knownArea('Gandhinagar', 'gift city')).toBe('GIFT City');
    expect(knownArea('Gandhinagar', 'Sector 99')).toBeNull();
  });

  it('finds coordinates for an address in either city', () => {
    expect(coordsForAddress('Flat 3, Sec-21')).toEqual(coordsFor('Gandhinagar', 'Sector 21'));
    expect(coordsForAddress('near Satellite')).toEqual(coordsFor('Ahmedabad', 'Satellite'));
    expect(coordsForAddress('nowhere in particular')).toBeUndefined();
  });
});

describe('area-first search in Gandhinagar', () => {
  it('ranks the chosen sector, then nearby, then the rest', () => {
    expect(placeRelativeTo('Gandhinagar', 'Sector 21', 'Plot 4, Sec 21').tier).toBe('here');
    expect(placeRelativeTo('Gandhinagar', 'Sector 21', 'Sector 22').tier).toBe('near');
    expect(placeRelativeTo('Gandhinagar', 'Sector 21', 'GIFT City').tier).toBe('elsewhere');
    expect(placeRelativeTo('Gandhinagar', 'Sector 21', 'Near Akshardham').tier).toBe('near');
  });
});

describe('Explore opens on an open city', () => {
  it('a coming-soon city (Ahmedabad) or an unknown one gives Gandhinagar', async () => {
    const { openCity } = await import('@/lib/cities');
    expect(openCity('Ahmedabad')).toBe('Gandhinagar');
    expect(openCity('Mumbai')).toBe('Gandhinagar');
    expect(openCity(undefined)).toBe('Gandhinagar');
    expect(openCity('Gandhinagar')).toBe('Gandhinagar');
  });

  it('a link with ?city=Ahmedabad still opens Gandhinagar, without carrying an Ahmedabad area over', async () => {
    const { exploreStart } = await import('@/features/marketplace/lib/query');
    const q = (o: Record<string, string>) => (k: string) => o[k];
    expect(exploreStart(q({ city: 'Ahmedabad', area: 'Satellite' }), { city: 'Gandhinagar', area: null })).toMatchObject({ city: 'Gandhinagar', area: '' });
    expect(exploreStart(q({}), { city: 'Gandhinagar', area: 'Sector 21' })).toMatchObject({ city: 'Gandhinagar', area: 'Sector 21' });
  });
});
