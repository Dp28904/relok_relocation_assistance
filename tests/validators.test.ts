import { describe, expect, it } from 'vitest';
import { FreeText, SafePath, StorageUrl, Id, City } from '@/lib/validators/common';
import { NewPasswordSchema, SignUpSchema, SignInSchema, PropertySchema, EmailSchema } from '@/lib/validators/schemas';
import { ListingDetailsSchema } from '@/lib/validators/listing-details';

describe('FreeText: any characters, only NUL removed', () => {
  const t = FreeText(200);
  it('keeps symbols, digits, emoji and Gujarati exactly', () => {
    const text = '#A-12/3, "Shreeji" (opp. Mall) — 2BHK!! ₹₹ ✨ સરસ રૂમ';
    expect(t.parse(text)).toBe(text);
  });
  it('trims outer spaces and strips NUL bytes (Postgres cannot store them)', () => {
    expect(t.parse('  hello\u0000 world  ')).toBe('hello world');
  });
  it('rejects empty text and over-long text', () => {
    expect(t.safeParse('   ').success).toBe(false);
    expect(t.safeParse('x'.repeat(201)).success).toBe(false);
  });
});

describe('SafePath blocks open redirects', () => {
  it.each(['/home', '/reset-password', '/rooms/abc?x=1'])('allows %s', (p) => {
    expect(SafePath.safeParse(p).success).toBe(true);
  });
  it.each(['//evil.com', 'https://evil.com', '/\\evil.com', 'javascript:alert(1)', ''])('blocks %s', (p) => {
    expect(SafePath.safeParse(p).success).toBe(false);
  });
});

describe('ids, cities and storage URLs', () => {
  it('Id requires a uuid', () => {
    expect(Id.safeParse('not-a-uuid').success).toBe(false);
    expect(Id.safeParse('123e4567-e89b-42d3-a456-426614174000').success).toBe(true);
  });
  it('City only accepts launch cities', () => {
    expect(City.safeParse('Ahmedabad').success).toBe(true);
    expect(City.safeParse('Mumbai').success).toBe(false);
  });
  it('StorageUrl only accepts our own bucket', () => {
    const ok = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/property-images/abc/1.jpg`;
    expect(StorageUrl('property-images').safeParse(ok).success).toBe(true);
    expect(StorageUrl('property-images').safeParse('https://evil.example/pixel.gif').success).toBe(false);
    expect(StorageUrl('avatars').safeParse(ok).success).toBe(false);
  });
});

describe('auth input', () => {
  it('normalises email', () => {
    expect(EmailSchema.parse('  A@B.COM ')).toBe('a@b.com');
  });
  it.each([
    ['short1', false],
    ['onlyletters', false],
    ['12345678', false],
    ['abcdefg1', true],
    ['a'.repeat(72) + '1', false], // 73 chars: bcrypt would silently ignore the tail
  ])('password %s → %s', (pw, ok) => {
    expect(NewPasswordSchema.safeParse(pw).success).toBe(ok);
  });
  it('sign-up rejects a password containing the email name and bad names', () => {
    const base = { email: 'riya.shah@example.com', password: 'Passw0rd!', full_name: 'Riya' };
    expect(SignUpSchema.safeParse(base).success).toBe(true);
    expect(SignUpSchema.safeParse({ ...base, password: 'riya.shah123' }).success).toBe(false);
    expect(SignUpSchema.safeParse({ ...base, full_name: '<script>' }).success).toBe(false);
    expect(SignUpSchema.safeParse({ ...base, city: 'Mumbai' }).success).toBe(false);
  });
  it('sign-in does not apply the new-password policy', () => {
    expect(SignInSchema.safeParse({ email: 'a@b.com', password: 'old' }).success).toBe(true);
  });
});

describe('listing input is free-form but bounded', () => {
  const base = {
    title: '2bhk!!', description: 'ok', monthly_rent: 9000, security_deposit: 1_000_000, property_type: 'Apartment',
    address: '#12/B (near "Shiv Mandir")', city: 'Ahmedabad', bedrooms: 2, bathrooms: 1, furnished: 'Semi',
    available_from: '2020-01-01', gender_preference: 'Any', food_preference: 'Both',
  };
  it('accepts short text, symbols, past dates and a large deposit', () => {
    expect(PropertySchema.safeParse(base).success).toBe(true);
  });
  it('still rejects impossible numbers and unknown cities', () => {
    expect(PropertySchema.safeParse({ ...base, monthly_rent: 0 }).success).toBe(false);
    expect(PropertySchema.safeParse({ ...base, monthly_rent: 99_000_000 }).success).toBe(false);
    expect(PropertySchema.safeParse({ ...base, city: 'Pune' }).success).toBe(false);
  });
  it('validates and strips listing details', () => {
    const parsed = ListingDetailsSchema.parse({ kind: 'pg', bathroom: 'attached', junk: 'x', meals: ['dinner'] });
    expect(parsed).toEqual({ kind: 'pg', bathroom: 'attached', meals: ['dinner'] });
    expect(ListingDetailsSchema.safeParse({ kind: 'castle' }).success).toBe(false);
  });
});
