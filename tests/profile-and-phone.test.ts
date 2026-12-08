import { describe, expect, it } from 'vitest';
import { formatPhone, isOtp, maskPhone, normalizeIndianMobile } from '@/lib/phone';
import { profileCompletion } from '@/lib/profile-completion';
import { computeMatch } from '@/lib/matching/score';
import { toRoommateCard } from '@/lib/mappers';
import type { RoommateRow } from '@/lib/types/rows';

describe('normalizeIndianMobile', () => {
  it.each([
    ['9876543210', '919876543210'],
    ['98765 43210', '919876543210'],
    ['+91 98765-43210', '919876543210'],
    ['09876543210', '919876543210'],
    ['919876543210', '919876543210'],
    ['(+91) 6000000001', '916000000001'],
  ])('%s → %s', (input, out) => expect(normalizeIndianMobile(input)).toBe(out));

  it.each(['', '12345', '5876543210', '98765432101', '+1 415 555 0100', '98765abcde', '0000000000'])('refuses %s', (input) =>
    expect(normalizeIndianMobile(input)).toBeNull()
  );

  it('formats and masks for display', () => {
    expect(formatPhone('919876543210')).toBe('+91 98765 43210');
    expect(maskPhone('919876543210')).toBe('+91 ••••• ••210');
    expect(isOtp('123456')).toBe(true);
    expect(isOtp('12345')).toBe(false);
    expect(isOtp('12a456')).toBe(false);
  });
});

describe('profileCompletion', () => {
  it('an empty profile is 0% and the next step is the required mobile number', () => {
    const c = profileCompletion({ phoneVerified: false });
    expect(c.percent).toBe(0);
    expect(c.next?.key).toBe('phone');
    expect(c.next?.required).toBe(true);
  });

  it('a verified number alone is 20%, and every answer adds to it', () => {
    expect(profileCompletion({ phoneVerified: true }).percent).toBe(20);
    expect(profileCompletion({ phoneVerified: true, avatarUrl: 'x' }).percent).toBe(30);
  });

  it('a full profile is 100% with no next step', () => {
    const c = profileCompletion({
      phoneVerified: true, avatarUrl: 'x', fullName: 'A', occupation: 'B', bio: 'C', gender: 'Male', dateOfBirth: '2000-01-01',
      locality: 'Sector 21', budgetMin: 5000, budgetMax: 9000, food: 'Veg', smoking: 'Not Allowed', tidiness: 4,
      moveIn: '2027-01-01', workplace: 'GIFT City', routine: 'early', noise: 2, guests: 'rarely', pets: false,
    });
    expect(c.percent).toBe(100);
    expect(c.next).toBeNull();
  });

  it('owners are scored only on what applies to them', () => {
    const c = profileCompletion({ kind: 'owner', phoneVerified: true, avatarUrl: 'x', fullName: 'A', occupation: 'B', bio: 'C', gender: 'Male', dateOfBirth: '1980-01-01' });
    expect(c.percent).toBe(100);
    expect(c.steps.map((s) => s.key)).not.toContain('budget');
  });

  it('"pets: false" counts as answered; blank strings do not', () => {
    const base = { phoneVerified: true, noise: 3, guests: 'often' };
    expect(profileCompletion({ ...base, pets: false }).steps.find((s) => s.key === 'home')?.done).toBe(true);
    expect(profileCompletion({ ...base, pets: null }).steps.find((s) => s.key === 'home')?.done).toBe(false);
    expect(profileCompletion({ phoneVerified: true, workplace: '   ' }).steps.find((s) => s.key === 'workplace')?.done).toBe(false);
  });
});

describe('profileCompletion with ID checks (launch cleanup)', () => {
  it('Aadhaar for everyone, PAN for owners and brokers only, while ID checks are open', () => {
    const tenant = profileCompletion({ phoneVerified: true, idChecks: true }).steps.map((s) => s.key);
    expect(tenant).toContain('aadhaar');
    expect(tenant).not.toContain('pan');
    const owner = profileCompletion({ kind: 'owner', phoneVerified: true, idChecks: true }).steps.map((s) => s.key);
    expect(owner.slice(0, 3)).toEqual(['phone', 'aadhaar', 'pan']);
  });
  it('the next step after the phone is the Aadhaar check', () => {
    expect(profileCompletion({ phoneVerified: true, idChecks: true }).next?.key).toBe('aadhaar');
    expect(profileCompletion({ kind: 'owner', phoneVerified: true, idChecks: true, aadhaarVerified: true }).next?.key).toBe('pan');
  });
  it('only approved checks count, and they raise the percentage', () => {
    const before = profileCompletion({ kind: 'owner', phoneVerified: true, idChecks: true }).percent;
    const after = profileCompletion({ kind: 'owner', phoneVerified: true, idChecks: true, aadhaarVerified: true, panVerified: true }).percent;
    expect(after).toBeGreaterThan(before);
    expect(profileCompletion({ kind: 'owner', phoneVerified: true, idChecks: true, aadhaarVerified: true, panVerified: true, avatarUrl: 'x', fullName: 'A', occupation: 'B', bio: 'C', gender: 'Male', dateOfBirth: '1980-01-01' }).percent).toBe(100);
  });
  it('with ID checks switched off the steps are not counted', () => {
    const keys = profileCompletion({ kind: 'owner', phoneVerified: true }).steps.map((s) => s.key);
    expect(keys).not.toContain('aadhaar');
    expect(keys).not.toContain('pan');
  });
});

describe('match score with the new answers', () => {
  const base = { food_preference: 'Veg' as const, smoking_preference: 'Not Allowed' as const };

  it('the same routine, noise, guests and move-in month raise the score; opposite ones lower it', () => {
    const close = computeMatch(
      { ...base, daily_routine: 'early', noise_tolerance: 2, guest_policy: 'rarely', move_in_date: '2027-01-01' },
      { ...base, daily_routine: 'early', noise_tolerance: 2, guest_policy: 'rarely', move_in_date: '2027-01-20' }
    );
    const far = computeMatch(
      { ...base, daily_routine: 'early', noise_tolerance: 1, guest_policy: 'rarely', move_in_date: '2027-01-01' },
      { ...base, daily_routine: 'night', noise_tolerance: 5, guest_policy: 'often', move_in_date: '2027-06-01' }
    );
    expect(close.score).toBe(100);
    expect(far.score!).toBeLessThan(60);
    expect(close.reasons).toContain('Moving in around the same time');
  });

  it('a shared workplace is a bonus and a reason; a different one costs nothing', () => {
    const same = computeMatch({ ...base, workplace: 'GIFT City' }, { ...base, workplace: 'gift city' });
    const diff = computeMatch({ ...base, workplace: 'GIFT City' }, { ...base, workplace: 'Infocity' });
    expect(same.reasons).toContain('Both at gift city');
    expect(diff.score).toBe(100);
  });

  it('only questions both people answered are compared', () => {
    const r = computeMatch({ ...base, daily_routine: 'night' }, { ...base });
    expect(r.factors.map((f) => f.label)).not.toContain('Routine');
  });
});

describe('roommate cards never invent answers', () => {
  const row = (prefs: Record<string, unknown> | null): RoommateRow =>
    ({
      id: 'p', user_id: 'u', full_name: 'Test Person', bio: null, avatar_url: null, date_of_birth: null, gender: null,
      occupation: null, city: 'Gandhinagar', locality: null, created_at: '2026-01-01', user_preferences: prefs,
    }) as unknown as RoommateRow;

  it('someone who answered nothing has no food, smoking, tidiness or job', () => {
    const card = toRoommateCard(row(null));
    expect(card.food).toBeNull();
    expect(card.smoking).toBeNull();
    expect(card.tidiness).toBeNull();
    expect(card.occupation).toBe('');
  });

  it('"Occasional" stays "Occasional" (it used to show as non-smoker)', () => {
    expect(toRoommateCard(row({ smoking_preference: 'Occasional' })).smoking).toBe('Occasional');
  });
});
