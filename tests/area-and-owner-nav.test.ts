import { describe, expect, it } from 'vitest';
import { NEAR_KM, areaMentioned, haversineKm, knownArea, placeRelativeTo, rankByArea } from '@/lib/geo';
import { CITY_DATA } from '@/lib/cities';
import { homeFor } from '@/lib/home';
import { isActivePath, navFor, tabsFor } from '@/components/layout/navConfig';

const at = (city: 'Ahmedabad' | 'Gandhinagar', name: string) => (CITY_DATA[city].localities as Record<string, { lat: number; lng: number }>)[name];

describe('distance', () => {
  it('measures straight-line kilometres between neighbourhoods', () => {
    expect(haversineKm(at('Ahmedabad', 'Satellite'), at('Ahmedabad', 'Satellite'))).toBe(0);
    expect(haversineKm(at('Ahmedabad', 'Satellite'), at('Ahmedabad', 'Bodakdev'))).toBeLessThan(2);
    expect(haversineKm(at('Ahmedabad', 'Satellite'), at('Ahmedabad', 'Maninagar'))).toBeGreaterThan(NEAR_KM);
  });
});

describe('reading an area from what people type', () => {
  it('matches the exact name in any capitalisation', () => {
    expect(knownArea('Ahmedabad', 'satellite')).toBe('Satellite');
    expect(knownArea('Ahmedabad', '  SG   highway ')).toBe('SG Highway');
    expect(knownArea('Ahmedabad', 'Atlantis')).toBeNull();
    expect(knownArea('Ahmedabad', '')).toBeNull();
    expect(knownArea('Ahmedabad', null)).toBeNull();
  });
  it('finds the neighbourhood inside free text', () => {
    expect(areaMentioned('Ahmedabad', 'Near Iscon Cross Road, Satellite')).toBe('Satellite');
    expect(areaMentioned('Ahmedabad', 'prahlad-nagar, near the garden')).toBe('Prahlad Nagar');
    expect(areaMentioned('Ahmedabad', '12 Some Society, Ahmedabad')).toBeNull();
    expect(areaMentioned('Ahmedabad', null)).toBeNull();
  });
  it('matches whole words only', () => {
    expect(areaMentioned('Gandhinagar', 'Sector 21, Gandhinagar')).toBe('Sector 21');
    expect(areaMentioned('Gandhinagar', 'Sector 211')).toBeNull();
    expect(areaMentioned('Ahmedabad', 'Satellites of nothing')).toBeNull();
  });
});

describe('placing something relative to the chosen area', () => {
  it('here, near, elsewhere, and unknown', () => {
    expect(placeRelativeTo('Ahmedabad', 'Satellite', 'Satellite')).toEqual({ tier: 'here', km: 0 });
    expect(placeRelativeTo('Ahmedabad', 'Satellite', 'Near Iscon, Satellite').tier).toBe('here');
    expect(placeRelativeTo('Ahmedabad', 'Satellite', 'Bodakdev').tier).toBe('near');
    expect(placeRelativeTo('Ahmedabad', 'Satellite', 'Maninagar').tier).toBe('elsewhere');
    expect(placeRelativeTo('Ahmedabad', 'Satellite', 'somewhere unlisted')).toEqual({ tier: 'elsewhere', km: Infinity });
    expect(placeRelativeTo('Ahmedabad', 'Satellite', null).tier).toBe('elsewhere');
  });
});

describe('ranking by area', () => {
  const place = (id: string, locality: string | null) => ({ id, locality });
  const rooms = [place('far', 'Maninagar'), place('sat', 'Satellite'), place('vast', 'Vastrapur'), place('unknown', null), place('bod', 'Bodakdev'), place('sat2', 'Satellite, near Iscon'), place('chand', 'Chandkheda')];
  const area = { city: 'Ahmedabad', name: 'Satellite' };

  it('puts the chosen area first, then nearby areas nearest first, then everything else in its original order', () => {
    const ranked = rankByArea(rooms, area, (r) => r.locality);
    expect(ranked.map((r) => r.id)).toEqual(['sat', 'sat2', 'bod', 'vast', 'far', 'unknown', 'chand']);
    expect(ranked.map((r) => r.areaTier)).toEqual(['here', 'here', 'near', 'near', 'elsewhere', 'elsewhere', 'elsewhere']);
  });
  it('reports the distance for places it can place, and none for the rest', () => {
    const ranked = rankByArea(rooms, area, (r) => r.locality);
    expect(ranked.find((r) => r.id === 'bod')?.areaKm).toBeGreaterThan(0);
    expect(ranked.find((r) => r.id === 'sat')?.areaKm).toBe(0);
    expect(ranked.find((r) => r.id === 'unknown')?.areaKm).toBeUndefined();
  });
  it('keeps the original order inside a group (newest first stays newest first)', () => {
    const two = [place('b', 'Satellite'), place('a', 'Satellite')];
    expect(rankByArea(two, area, (r) => r.locality).map((r) => r.id)).toEqual(['b', 'a']);
  });
  it('uses the tie-breaker inside a group (best match first for people)', () => {
    const people = [{ id: 'low', locality: 'Satellite', score: 40 }, { id: 'high', locality: 'Satellite', score: 90 }, { id: 'nearHigh', locality: 'Bodakdev', score: 99 }];
    const ranked = rankByArea(people, area, (p) => p.locality, (a, b) => b.score - a.score);
    // The area still beats a better score from a neighbouring area.
    expect(ranked.map((p) => p.id)).toEqual(['high', 'low', 'nearHigh']);
  });
  it('without an area the list is returned untouched', () => {
    expect(rankByArea(rooms, null, (r) => r.locality)).toBe(rooms);
  });
  it('works in Gandhinagar too', () => {
    const items = [place('gift', 'GIFT City'), place('s21', 'Sector 21'), place('infocity', 'Infocity'), place('s7', 'Sector 7')];
    const ranked = rankByArea(items, { city: 'Gandhinagar', name: 'Sector 21' }, (r) => r.locality);
    expect(ranked[0].id).toBe('s21');
    expect(ranked[1].areaTier).toBe('near');
  });
});

describe('owner navigation', () => {
  it('an owner sees My places, Messages, Services and Profile, and nothing for searching', () => {
    expect(navFor(false, 'owner').map((i) => i.label)).toEqual(['My places', 'Messages', 'Profile', 'Services']);
    for (const hidden of ['Explore', 'Matches', 'Post a room']) expect(navFor(false, 'owner').map((i) => i.label)).not.toContain(hidden);
  });
  it('the phone bar for an owner has three tabs', () => {
    expect(tabsFor('owner').map((i) => i.label)).toEqual(['My places', 'Messages', 'Profile']);
  });
  it('tenants keep everything', () => {
    expect(navFor(false, 'tenant').map((i) => i.label)).toEqual(['Explore', 'Matches', 'Post a room', 'Messages', 'Profile', 'Services']);
  });
  it('admins keep Explore and the rest, plus Admin', () => {
    expect(navFor(true, 'admin').map((i) => i.label)).toContain('Explore');
    expect(navFor(true, 'admin').map((i) => i.label)).toContain('Admin');
  });
  it('an owner who is also a moderator still has no Explore, but has Admin', () => {
    const labels = navFor(true, 'owner').map((i) => i.label);
    expect(labels).toContain('Admin');
    expect(labels).not.toContain('Explore');
  });
  it('where each kind of member lands', () => {
    expect(homeFor('owner')).toBe('/places');
    expect(homeFor('admin')).toBe('/admin');
    expect(homeFor('tenant')).toBe('/home');
    expect(homeFor(undefined)).toBe('/home');
    expect(homeFor(null)).toBe('/home');
  });
});

describe('broker navigation (step 1.1)', () => {
  it('brokers land on My places, like owners', () => {
    expect(homeFor('broker')).toBe('/places');
  });
  it('brokers get the lister menu: My places, and no Explore, Matches or Post a room', () => {
    const labels = navFor(false, 'broker').map((i) => i.label);
    expect(labels).toContain('My places');
    expect(labels).not.toContain('Explore');
    expect(labels).not.toContain('Matches');
    expect(labels).not.toContain('Post a room');
    expect(labels).not.toContain('Admin');
  });
  it('the broker phone bar matches the owner one', () => {
    expect(tabsFor('broker').map((i) => i.href)).toEqual(tabsFor('owner').map((i) => i.href));
  });
});

describe('launch menu (launch cleanup)', () => {
  const LAUNCH = ['relocate', 'visits', 'agreements', 'verification', 'brokers'];
  const ALL = ['brokers', 'relocate', 'billing_gateway', 'featured', 'stays', 'visits', 'agreements', 'business', 'cases', 'movein', 'verification', 'subscriptions'];
  it('tenants: Explore, Matches, Post a room, Request a place, Visits & agreements, Messages, Profile, Services', () => {
    expect(navFor(false, 'tenant', LAUNCH).map((i) => i.label)).toEqual(
      ['Explore', 'Matches', 'Post a room', 'Request a place', 'Visits & agreements', 'Messages', 'Profile', 'Services']);
  });
  it('owners and brokers: My places, Visits & agreements, Messages, Broker partner, Profile, Services', () => {
    for (const role of ['owner', 'broker'] as const) {
      expect(navFor(false, role, LAUNCH).map((i) => i.label)).toEqual(['My places', 'Visits & agreements', 'Messages', 'Broker partner', 'Profile', 'Services']);
    }
  });
  it('visits and agreements are one entry, and Get verified lives in Profile', () => {
    const labels = navFor(false, 'tenant', ALL).map((i) => i.label);
    expect(labels).not.toContain('Visits');
    expect(labels).not.toContain('Agreements');
    expect(labels).not.toContain('Get verified');
    expect(isActivePath('/agreements/abc', '/visits')).toBe(true);
    expect(isActivePath('/agreements', '/visits')).toBe(true);
  });
  it('parked areas (Moves, Company, Move-in services, Plans) stay hidden while their switches are off', () => {
    const labels = navFor(true, 'owner', LAUNCH).map((i) => i.label);
    for (const parked of ['Moves', 'Company', 'Move-in services', 'Plans']) expect(labels).not.toContain(parked);
  });
});
