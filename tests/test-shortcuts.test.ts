import { describe, expect, it } from 'vitest';
import { testShortcutsAllowed } from '@/lib/test-shortcuts';
import { checkEnv } from '@/lib/env';

// PHONE_TEST_MODE, ESIGN_PROVIDER=stub, KYC_PROVIDER=stub and SMS_PROVIDER=log must never work for real users.
const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;

describe('test shortcuts', () => {
  it('are allowed in development and tests', () => {
    expect(testShortcutsAllowed(env({ NODE_ENV: 'development' }))).toBe(true);
    expect(testShortcutsAllowed(env({ NODE_ENV: 'test' }))).toBe(true);
  });
  it('are allowed on a Vercel Preview (staging database)', () => {
    expect(testShortcutsAllowed(env({ NODE_ENV: 'production', VERCEL_ENV: 'preview' }))).toBe(true);
  });
  it('are allowed for a local production build on http://localhost (the e2e suite)', () => {
    expect(testShortcutsAllowed(env({ NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'http://localhost:3000' }))).toBe(true);
    expect(testShortcutsAllowed(env({ NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'http://127.0.0.1:3000/' }))).toBe(true);
    expect(testShortcutsAllowed(env({ NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'https://localhost:3000' }))).toBe(true);
  });
  it('are refused on the Vercel production deployment, whatever else is set', () => {
    expect(testShortcutsAllowed(env({ NODE_ENV: 'production', VERCEL_ENV: 'production' }))).toBe(false);
    expect(testShortcutsAllowed(env({ NODE_ENV: 'development', VERCEL_ENV: 'production' }))).toBe(false);
  });
  it('are refused on a self-hosted production server (Docker: no VERCEL_ENV)', () => {
    expect(testShortcutsAllowed(env({ NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'https://relok.co' }))).toBe(false);
    expect(testShortcutsAllowed(env({ NODE_ENV: 'production' }))).toBe(false);
    expect(testShortcutsAllowed(env({ NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'http://localhost.evil.com' }))).toBe(false);
  });
  it('the startup check says a shortcut is ignored on a self-hosted production server', () => {
    const r = checkEnv(env({ NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'https://relok.co', ESIGN_PROVIDER: 'stub', KYC_PROVIDER: 'stub', PHONE_TEST_MODE: 'on' }), true);
    expect(r.warnings.filter((w) => w.includes('IGNORED'))).toHaveLength(3);
  });
});
