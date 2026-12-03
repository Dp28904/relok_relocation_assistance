import { describe, expect, it } from 'vitest';
import { ListingDetailsSchema } from '@/lib/validators/listing-details';
import { EMPTY_FORM, buildDetails } from '@/features/post/lib/form';
import { navFor, tabsFor } from '@/components/layout/navConfig';
import { placeFacts } from '@/lib/listing-options';

describe('services and landlord note on a listing', () => {
  it('accepts known services and free-text notes', () => {
    const d = ListingDetailsSchema.parse({ services: ['tiffin', 'wifi'], servicesNote: 'Tiffin ₹3,000 / month!!', landlordNote: '  Friendly, fixes things fast  ' });
    expect(d.services).toEqual(['tiffin', 'wifi']);
    expect(d.servicesNote).toBe('Tiffin ₹3,000 / month!!');
    expect(d.landlordNote).toBe('Friendly, fixes things fast');
  });

  it('rejects a service we do not offer', () => {
    expect(ListingDetailsSchema.safeParse({ services: ['helicopter'] }).success).toBe(false);
  });

  it('caps the notes and strips NUL bytes', () => {
    const d = ListingDetailsSchema.parse({ servicesNote: 'a'.repeat(1000) + '\u0000', landlordNote: 'b'.repeat(2000) });
    expect(d.servicesNote!.length).toBe(300);
    expect(d.landlordNote!.length).toBe(500);
    expect(d.servicesNote).not.toContain('\u0000');
  });

  it('is saved from the form only when given, and the landlord note only for a tenant posting', () => {
    const owner = buildDetails({ ...EMPTY_FORM, postedBy: 'owner', services: ['laundry'], servicesNote: ' ₹200 a week ', landlordNote: 'ignored' });
    expect(owner.services).toEqual(['laundry']);
    expect(owner.servicesNote).toBe('₹200 a week');
    expect(owner.landlordNote).toBeUndefined();

    const tenant = buildDetails({ ...EMPTY_FORM, postedBy: 'tenant', landlordNote: 'Lives downstairs' });
    expect(tenant.landlordNote).toBe('Lives downstairs');
    expect(buildDetails(EMPTY_FORM).services).toBeUndefined();
  });

  it('shows services in the facts about the place', () => {
    expect(placeFacts({ services: ['tiffin', 'laundry'] }).find(([l]) => l === 'Services')?.[1]).toBe('Tiffin or meals on order, Laundry');
  });
});

describe('navigation by account type', () => {
  it('only owners get "My places"', () => {
    expect(navFor(false, 'owner').some((i) => i.label === 'My places')).toBe(true);
    expect(navFor(false, 'tenant').some((i) => i.label === 'My places')).toBe(false);
    expect(navFor(true, 'admin').some((i) => i.label === 'My places')).toBe(false);
  });

  it('keeps the phone tab bar at five items for tenants and admins, three for owners', () => {
    for (const role of ['tenant', 'admin'] as const) expect(tabsFor(role)).toHaveLength(5);
    expect(tabsFor('owner')).toHaveLength(3);
    expect(tabsFor('owner').map((i) => i.label)).toContain('My places');
    expect(tabsFor('owner').map((i) => i.label)).not.toContain('Matches');
    expect(tabsFor('tenant').map((i) => i.label)).toContain('Matches');
  });

  it('only admins get the Admin item', () => {
    expect(navFor(true, 'admin').some((i) => i.label === 'Admin')).toBe(true);
    expect(navFor(false, 'owner').some((i) => i.label === 'Admin')).toBe(false);
  });
});
