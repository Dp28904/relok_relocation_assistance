import { describe, expect, it } from 'vitest';
import { computeMatch } from '@/lib/matching/score';
import { toRoomListing, toRoommateCard, one } from '@/lib/mappers';
import { CITIES, DEFAULT_CITY, asCity, coordsFor, isCity, localitiesOf } from '@/lib/cities';
import { key } from '@/lib/security/rate-limit';
import { parseAmount } from '@/features/post/lib/form';
import { rupees, relativeDay } from '@/lib/format';
import type { ListingCardRow, RoommateRow } from '@/lib/types/rows';

describe('cities', () => {
  it('launch cities only, with areas and a default', () => {
    expect(CITIES).toEqual(['Gandhinagar', 'Ahmedabad']);
    expect(DEFAULT_CITY).toBe('Gandhinagar');
    expect(isCity('Mumbai')).toBe(false);
    expect(asCity('Mumbai')).toBe(DEFAULT_CITY);
    expect(localitiesOf('Gandhinagar')).toContain('Infocity');
  });
  it('falls back to a pin inside the city for unknown areas', () => {
    const pin = coordsFor('Ahmedabad', 'Nowhere');
    expect(pin.lat).toBeGreaterThan(22.9);
    expect(pin.lat).toBeLessThan(23.3);
    const gn = coordsFor('Gandhinagar', 'Nowhere');
    expect(gn.lat).toBeGreaterThan(23.1);
    expect(gn.lat).toBeLessThan(23.3);
  });
});

describe('match score', () => {
  const me = { budget_min: 8000, budget_max: 18000, food_preference: 'Veg', smoking_preference: 'Not Allowed', cleanliness_level: 5, city: 'Ahmedabad' } as const;
  it('is 100 for identical preferences', () => {
    expect(computeMatch(me, me).score).toBe(100);
  });
  it('drops when budgets do not overlap and habits differ', () => {
    const them = { ...me, budget_min: 40000, budget_max: 60000, food_preference: 'Non-Veg', smoking_preference: 'Allowed', cleanliness_level: 1 } as const;
    expect(computeMatch(me, them).score).toBeLessThan(25);
  });
  it('says "no score" instead of inventing one', () => {
    expect(computeMatch(me, null).score).toBeNull();
    expect(computeMatch(me, { city: 'Ahmedabad' } as never).score).toBeNull();
  });
  it('explains itself with reasons', () => {
    expect(computeMatch(me, me).reasons).toContain('Both vegetarian');
  });
});

describe('mappers', () => {
  const listing: ListingCardRow = {
    id: 'l1', owner_id: 'o1', title: 'PG', description: 'd', monthly_rent: 8500, property_type: 'Hostel',
    locality: 'Maninagar', city: 'Ahmedabad', created_at: '2026-12-01T00:00:00Z', gender_preference: 'Male',
    details: { kind: 'hostel', occupancy: 'triple' },
    property_images: [{ url: 'b.jpg', display_order: 2 }, { url: 'a.jpg', display_order: 0 }],
    property_amenities: [{ amenities: { name: 'WiFi' } }, { amenities: [{ name: 'AC' }] }, { amenities: null }],
    owner: [{ full_name: 'Jignesh', avatar_url: null, created_at: null }],
  };
  it('builds a card: cover first, amenities flattened, hostel is shared, kind named', () => {
    const card = toRoomListing(listing);
    expect(card.images[0]).toBe('a.jpg');
    expect(card.amenities).toEqual(['WiFi', 'AC']);
    expect(card.sharingType).toBe('Shared Room');
    expect(card.kindName).toBe('Boys hostel');
    expect(card.postedBy.name).toBe('Jignesh');
  });
  it('never invents a stock photo or a fake match for people', () => {
    const person: RoommateRow = {
      id: 'p1', user_id: 'u1', full_name: 'Riya', bio: null, avatar_url: null, date_of_birth: null, gender: 'Female',
      occupation: null, city: 'Ahmedabad', locality: null, created_at: null as never, user_preferences: null,
    };
    const card = toRoommateCard(person);
    expect(card.photoUrl).toBe('');
    expect(card.match?.score).toBeNull();
    expect(card.budget).toBe('Not shared');
  });
  it('one() accepts objects and arrays', () => {
    expect(one([1, 2])).toBe(1);
    expect(one(3)).toBe(3);
    expect(one(null)).toBeNull();
  });
});

describe('rate-limit keys', () => {
  it('hash emails so counters never store them, and ignore case and spaces', () => {
    const a = key('login-fail', 'Riya@Example.com ');
    expect(a).toBe(key('login-fail', 'riya@example.com'));
    expect(a).not.toContain('riya');
    expect(a.startsWith('login-fail:')).toBe(true);
  });
});

describe('formatting', () => {
  it('formats rupees in the Indian style', () => {
    expect(rupees(1250000)).toBe('₹12,50,000');
    expect(rupees(null)).toBe('—');
  });
  it('describes recency', () => {
    expect(relativeDay(new Date().toISOString())).toBe('Today');
    expect(parseAmount('1,25,000')).toBe(125000);
  });
});

describe('featured listings (step 2.2)', () => {
  const base = {
    id: 'f1', owner_id: 'o1', title: 'Flat', description: 'd', monthly_rent: 9000, property_type: 'Apartment' as const,
    locality: 'Sector 21', city: 'Gandhinagar', created_at: '2026-12-01T00:00:00Z', gender_preference: 'Any' as const,
    details: null, property_images: [], property_amenities: [], owner: null,
  };
  it('a future end date means featured', () => {
    expect(toRoomListing({ ...base, featured_until: new Date(Date.now() + 86_400_000).toISOString() }).featured).toBe(true);
  });
  it('a past end date (not yet cleared by the daily job) does not', () => {
    expect(toRoomListing({ ...base, featured_until: new Date(Date.now() - 60_000).toISOString() }).featured).toBe(false);
  });
  it('no date does not', () => {
    expect(toRoomListing({ ...base, featured_until: null }).featured).toBe(false);
  });
});

describe('workplaces and stays (step 2.3)', async () => {
  const { estimateMinutes, minutesFromArea, areasWithin, workplaceByKey } = await import('@/lib/commute');
  const { stayLength } = await import('@/lib/stays');
  const gift = workplaceByKey('gift-city')!;
  it('rounds up to 5 minutes, at least 5', () => {
    expect(estimateMinutes(0)).toBe(5);
    expect(estimateMinutes(10)).toBe(35);
  });
  it('GIFT City is closer from GIFT City than from Sector 30', () => {
    expect(minutesFromArea('Gandhinagar', 'GIFT City', gift)).toBe(5);
    expect(minutesFromArea('Gandhinagar', 'Sector 30', gift)!).toBeGreaterThan(15);
  });
  it('an unknown area gives no estimate', () => expect(minutesFromArea('Gandhinagar', 'Atlantis', gift)).toBeNull());
  it('areas within 15 minutes of GIFT City are nearest first and include Raysan', () => {
    const near = areasWithin('Gandhinagar', gift, 15);
    expect(near[0].area).toBe('GIFT City');
    expect(near.map((a) => a.area)).toContain('Raysan');
    expect(near.every((a, i) => i === 0 || a.minutes >= near[i - 1].minutes)).toBe(true);
  });
  it('describes the stay length', () => {
    expect(stayLength({ min_months: 1, max_months: null })).toBe('1 month minimum');
    expect(stayLength({ min_months: 3, max_months: 6 })).toBe('3 to 6 months');
  });
});

describe('agreements (step 3.2)', async () => {
  const { endDate, stepIndex } = await import('@/lib/agreements');
  it('an 11-month agreement from 1 Jan ends on 30 Nov', () => expect(endDate('2027-01-01', 11)).toBe('2027-11-30'));
  it('a 1-month agreement from 15 Mar ends on 14 Apr', () => expect(endDate('2027-03-15', 1)).toBe('2027-04-14'));
  it('steps run draft → signed, cancelled maps to the first', () => {
    expect(stepIndex('draft')).toBe(0);
    expect(stepIndex('signed')).toBe(4);
    expect(stepIndex('cancelled')).toBe(0);
  });
});

describe('company invoice GST (step 4.4)', async () => {
  const { gstForBuyer } = await import('@/lib/orders');
  it('a Gujarat company (GSTIN 24…) pays CGST + SGST', () => expect(gstForBuyer(900001, '24AAACA1234A1Z5')).toEqual({ kind: 'intra', cgst: 450000, sgst: 450001, igst: 0 }));
  it('a Maharashtra company (27…) pays IGST', () => expect(gstForBuyer(900000, '27AAACB1234B1Z5')).toEqual({ kind: 'inter', cgst: 0, sgst: 0, igst: 900000 }));
  it('no GSTIN: treated as Gujarat', () => expect(gstForBuyer(100, null).kind).toBe('intra'));
});

describe('formatRupees', async () => {
  const { formatRupees } = await import('@/lib/billing');
  it('groups the Indian way and keeps paise only when there are any', () => {
    expect(formatRupees(4900)).toBe('₹49');
    expect(formatRupees(4950)).toBe('₹49.50');
    expect(formatRupees(6550000)).toBe('₹65,500');
    expect(formatRupees(15000000)).toBe('₹1,50,000');
  });
});
