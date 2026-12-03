import { describe, expect, it } from 'vitest';
import { EMPTY_FORM, buildDetails, buildPayload, effectiveTitle, parseAmount, parseCount, problems, type PostingForm } from '@/features/post/lib/form';
import { PropertySchema } from '@/lib/validators/schemas';
import { cardTags, kindName, placeFacts } from '@/lib/listing-options';

const form = (over: Partial<PostingForm>): PostingForm => ({ ...EMPTY_FORM, ...over });

describe('parseAmount reads money however it is typed', () => {
  it.each([
    ['15000', 15000], ['15,000', 15000], ['₹ 15,000/-', 15000], ['Rs. 12000 per month', 12000],
    ['12k', 12000], ['1.5k', 1500], ['8,500 per bed', 8500], ['  9000 ', 9000],
  ])('%s → %i', (text, n) => expect(parseAmount(text)).toBe(n));
  it('returns null when there is no number', () => {
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('negotiable')).toBeNull();
  });
  it('refuses a negative amount instead of quietly dropping the sign', () => {
    expect(parseAmount('-500')).toBeNull();
    expect(parseAmount('- 12k')).toBeNull();
    expect(parseAmount('−800')).toBeNull();
    expect(parseAmount('5000-6000')).toBe(5000); // a range still reads its first number
  });
  it('parseCount falls back and clamps', () => {
    expect(parseCount('', 1)).toBe(1);
    expect(parseCount('abc', 2)).toBe(2);
    expect(parseCount('999', 1)).toBe(50);
  });
});

describe('only rent and area are required', () => {
  it('flags both when empty', () => {
    expect(problems(form({})).map((p) => p.step)).toEqual([1, 5]);
  });
  it('is satisfied by a messy rent and an area, with everything else blank', () => {
    expect(problems(form({ rent: '₹ 13,500/-', locality: 'Satellite' }))).toEqual([]);
  });
  it('rejects an absurd rent', () => {
    expect(problems(form({ rent: '99999999999', locality: 'Satellite' })).length).toBe(1);
  });
});

describe('the payload the server receives', () => {
  const messy = form({
    rent: '12k', city: 'Ahmedabad', locality: 'Vastrapur', title: '', description: '', address: '', kind: 'flat', layout: '2bhk',
    amenities: ['Balcony', 'Parking'], gender: 'Female',
  });
  it('addresses a Gandhinagar listing by sector', () => {
    const p = buildPayload(form({ rent: '9000', locality: 'Sector 21', title: '', address: '' }));
    expect(p.address).toBe('Sector 21, Gandhinagar');
    expect(p.city).toBe('Gandhinagar');
  });
  it('fills sensible defaults for blank optional fields', () => {
    const p = buildPayload(messy);
    expect(p.monthly_rent).toBe(12000);
    expect(p.security_deposit).toBe(0);
    expect(p.title).toBe('2 BHK flat in Vastrapur');
    expect(p.address).toBe('Vastrapur, Ahmedabad');
    expect(p.bedrooms).toBe(2);
    expect(p.balcony && p.parking).toBe(true);
    expect(p.description.length).toBeGreaterThan(0);
  });
  it('passes the server schema even when the person typed almost nothing', () => {
    const listing: Record<string, unknown> = { ...buildPayload(messy) };
    delete listing.amenities; // sent separately to the server action
    expect(PropertySchema.safeParse(listing).success).toBe(true);
  });
  it('maps each kind to a database type', () => {
    expect(buildPayload(form({ rent: '5000', locality: 'Satellite', kind: 'pg' })).property_type).toBe('PG');
    expect(buildPayload(form({ rent: '5000', locality: 'Satellite', kind: 'private_room' })).property_type).toBe('Independent Room');
  });
});

describe('listing details', () => {
  const pg = form({ kind: 'pg', occupancy: 'double', meals: ['breakfast', 'dinner'], bathroom: 'attached', bills: 'included', brokerage: 'none', gender: 'Female' });
  it('only saves answers that were given', () => {
    expect(buildDetails(form({}))).toEqual({ kind: 'private_room' });
    expect(buildDetails(pg)).toMatchObject({ kind: 'pg', occupancy: 'double', bathroom: 'attached' });
  });
  it('names kinds for titles and cards', () => {
    expect(kindName(buildDetails(pg), 'Female')).toBe('Girls PG');
    expect(kindName({ kind: 'flat', layout: '1rk' })).toBe('1 RK flat');
    expect(effectiveTitle(form({ kind: 'hostel', locality: 'Maninagar', gender: 'Male' }))).toBe('Boys hostel in Maninagar');
  });
  it('shows at most three highlights, most useful first', () => {
    expect(cardTags(buildDetails(pg))).toEqual(['Double sharing', 'Attached bathroom', 'Meals included']);
  });
  it('describes the place without empty rows', () => {
    const rows = placeFacts(buildDetails(pg), 'Female').map(([l]) => l);
    expect(rows).toContain('Meals included');
    expect(rows).not.toContain('Who lives there');
  });
});
