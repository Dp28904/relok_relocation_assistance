import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

// ---- the action guard talks to Supabase and the rate limiter: replace those
const getAuthUser = vi.fn();
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ __db: true }) }));
vi.mock('@/lib/auth', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth')>('@/lib/auth');
  return { ...actual, getAuthUser: (...a: unknown[]) => getAuthUser(...a) };
});
vi.mock('@/lib/security/rate-limit', () => ({ enforce: vi.fn() }));
vi.mock('@/lib/security/client-ip', () => ({ getClientIp: async () => '1.2.3.4' }));

import { defineAction } from '@/lib/server/action';
import { staffMfaRequired } from '@/lib/staff-mfa';
import { csvCell, toCsv } from '@/lib/utils/csv';
import { EXPIRE_DAYS, REMIND_DAYS, freshnessOf } from '@/lib/listing-freshness';
import { DRAFT_MAX_AGE_MS, draftKey, isMeaningful, parseDraft, serializeDraft } from '@/features/post/lib/draft';
import { EMPTY_FORM, type PostingForm } from '@/features/post/lib/form';
import { appealDecisionEmail, listingPausedEmail, listingReminderEmail, reportOutcomeEmail, residencyRequestEmail } from '@/lib/email';
import { navFor } from '@/components/layout/navConfig';

const input = z.object({});
const tenant = { id: 'u1', role: 'tenant', active: true, moderator: false, aal: 'aal1', amr: [], phone: '919876543210' };
const moderator = { ...tenant, id: 'u2', moderator: true };
const admin = { ...tenant, id: 'u3', role: 'admin' };

beforeEach(() => getAuthUser.mockReset());
afterEach(() => vi.unstubAllEnvs());

describe("access: 'staff' (moderators and admins)", () => {
  const staffAction = defineAction({ name: 't', input, access: 'staff' }, async () => 'ok');
  const adminAction = defineAction({ name: 't', input, access: 'admin' }, async () => 'ok');

  it('lets admins and moderators in, refuses everyone else', async () => {
    for (const [who, expected] of [[admin, true], [moderator, true], [tenant, false]] as const) {
      getAuthUser.mockResolvedValue(who);
      const res = await staffAction({});
      expect(res.success).toBe(expected);
      if (!expected) expect(res).toMatchObject({ code: 'FORBIDDEN' });
    }
  });

  it('keeps admin-only actions (analytics, export, staff management) away from moderators', async () => {
    getAuthUser.mockResolvedValue(moderator);
    expect(await adminAction({})).toMatchObject({ success: false, code: 'FORBIDDEN' });
    getAuthUser.mockResolvedValue(admin);
    expect((await adminAction({})).success).toBe(true);
  });

  it('a suspended moderator has no access', async () => {
    getAuthUser.mockResolvedValue({ ...moderator, active: false });
    expect(await staffAction({})).toMatchObject({ success: false, code: 'FORBIDDEN' });
  });

  describe('two-step verification', () => {
    it('refuses a password-only session when it is required', async () => {
      vi.stubEnv('REQUIRE_STAFF_MFA', 'on');
      for (const who of [admin, moderator]) {
        getAuthUser.mockResolvedValue({ ...who, aal: 'aal1' });
        expect(await staffAction({})).toMatchObject({ success: false, code: 'FORBIDDEN', error: expect.stringContaining('Two-step') });
        expect(await adminAction({})).toMatchObject({ success: false });
      }
    });

    it('opens once the session passed a TOTP code', async () => {
      vi.stubEnv('REQUIRE_STAFF_MFA', 'on');
      getAuthUser.mockResolvedValue({ ...admin, aal: 'aal2' });
      expect((await staffAction({})).success).toBe(true);
      getAuthUser.mockResolvedValue({ ...moderator, aal: 'aal2' });
      expect((await staffAction({})).success).toBe(true);
    });

    it('a missing aal claim counts as password-only', async () => {
      vi.stubEnv('REQUIRE_STAFF_MFA', 'on');
      getAuthUser.mockResolvedValue({ ...admin, aal: undefined });
      expect((await staffAction({})).success).toBe(false);
    });

    it('does not affect ordinary members', async () => {
      vi.stubEnv('REQUIRE_STAFF_MFA', 'on');
      getAuthUser.mockResolvedValue(tenant);
      expect((await defineAction({ name: 't', input }, async () => 'ok')({})).success).toBe(true);
    });
  });
});

describe('staffMfaRequired', () => {
  it('is required only when REQUIRE_STAFF_MFA=on (off by default for now, before launch)', () => {
    vi.stubEnv('REQUIRE_STAFF_MFA', 'on');
    expect(staffMfaRequired()).toBe(true);
    vi.stubEnv('REQUIRE_STAFF_MFA', 'OFF');
    expect(staffMfaRequired()).toBe(false);
    vi.stubEnv('REQUIRE_STAFF_MFA', '');
    vi.stubEnv('NODE_ENV', 'production');
    expect(staffMfaRequired()).toBe(false);
    vi.stubEnv('NODE_ENV', 'development');
    expect(staffMfaRequired()).toBe(false);
  });
});

describe('navigation', () => {
  it('shows the Admin entry to staff (admins and moderators) only', () => {
    expect(navFor(true, 'tenant').some((i) => i.label === 'Admin')).toBe(true);
    expect(navFor(false, 'tenant').some((i) => i.label === 'Admin')).toBe(false);
  });
});

describe('CSV export', () => {
  it('neutralises spreadsheet formulas', () => {
    for (const evil of ['=HYPERLINK("http://evil","x")', '+1+1', '-2+3', '@SUM(A1)', '\t=1', '\r=1']) {
      expect(csvCell(evil).replace(/^"/, '')).toMatch(/^'/);
    }
  });
  it('leaves normal text and real negative numbers alone', () => {
    expect(csvCell('Satellite, Ahmedabad')).toBe('"Satellite, Ahmedabad"');
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(12000)).toBe('12000');
    expect(csvCell('2 BHK')).toBe('2 BHK');
  });
  it('escapes quotes and newlines, and writes empty cells for null', () => {
    expect(csvCell('say "hi"\nthere')).toBe('"say ""hi""\nthere"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(true)).toBe('true');
  });
  it('writes dates as ISO text', () => {
    expect(csvCell(new Date('2026-12-03T10:00:00Z'))).toBe('2026-12-03T10:00:00.000Z');
  });
  it('builds rows with a byte-order mark so Gujarati and Hindi open correctly in Excel', () => {
    const csv = toCsv(['Name', 'Area'], [['પ્રિયા', 'સેટેલાઇટ'], ['Ravi', '=cmd']]);
    expect(csv.startsWith('﻿Name,Area\r\n')).toBe(true);
    expect(csv).toContain('પ્રિયા,સેટેલાઇટ');
    expect(csv).toContain("Ravi,'=cmd");
    expect(csv.endsWith('\r\n')).toBe(true);
  });
});

describe('listing freshness (mirrors the SQL job)', () => {
  const now = new Date('2026-12-03T12:00:00Z');
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();

  it('uses the same numbers as the database function', () => {
    expect(EXPIRE_DAYS).toBe(30);
    expect(REMIND_DAYS).toBe(7);
  });
  it('a fresh listing has 30 days left and is not expiring', () => {
    expect(freshnessOf({ status: 'active', lastConfirmedAt: ago(0) }, now)).toEqual({ state: 'live', daysLeft: 30, expiringSoon: false });
  });
  it('turns "expiring soon" at 23 days, the day the reminder is sent', () => {
    expect(freshnessOf({ status: 'active', lastConfirmedAt: ago(22) }, now)).toMatchObject({ daysLeft: 8, expiringSoon: false });
    expect(freshnessOf({ status: 'active', lastConfirmedAt: ago(23) }, now)).toMatchObject({ daysLeft: 7, expiringSoon: true });
    expect(freshnessOf({ status: 'active', lastConfirmedAt: ago(29) }, now)).toMatchObject({ daysLeft: 1, expiringSoon: true });
  });
  it('never shows negative days, and treats a missing date as just confirmed', () => {
    expect(freshnessOf({ status: 'active', lastConfirmedAt: ago(45) }, now)).toMatchObject({ daysLeft: 0 });
    expect(freshnessOf({ status: 'active' }, now)).toMatchObject({ daysLeft: 30 });
  });
  it('tells rented, expired and manually paused apart', () => {
    expect(freshnessOf({ status: 'paused', filledAt: ago(1) })).toEqual({ state: 'rented' });
    expect(freshnessOf({ status: 'paused', autoPausedAt: ago(1) })).toEqual({ state: 'expired' });
    expect(freshnessOf({ status: 'paused' })).toEqual({ state: 'paused' });
    // Rented wins if both are somehow set.
    expect(freshnessOf({ status: 'paused', filledAt: ago(1), autoPausedAt: ago(2) })).toEqual({ state: 'rented' });
  });
});

describe('post-a-room draft', () => {
  const started: PostingForm = { ...EMPTY_FORM, rent: '12,000', locality: 'Satellite', description: 'Sunny room', amenities: ['WiFi'], gender: 'Female' };
  const now = 1_800_000_000_000;

  it('is per member', () => {
    expect(draftKey('a')).not.toBe(draftKey('b'));
  });
  it('an untouched form is not worth saving', () => {
    expect(isMeaningful(EMPTY_FORM)).toBe(false);
    expect(isMeaningful(started)).toBe(true);
    expect(isMeaningful({ ...EMPTY_FORM, rent: '   ' })).toBe(false);
  });
  it('saves and restores text and choices, but never photos', () => {
    const withPhoto = { ...started, photos: [{ id: '1', file: new File(['x'], 'a.jpg'), preview: 'blob:x', category: 'Bedroom', status: 'done' as const }] };
    const raw = serializeDraft(withPhoto, 3, now);
    expect(raw).not.toContain('blob:x');
    expect(raw).not.toContain('a.jpg');
    const back = parseDraft(raw, now + 1000);
    expect(back?.step).toBe(3);
    expect(back?.form).toMatchObject({ rent: '12,000', locality: 'Satellite', amenities: ['WiFi'], gender: 'Female' });
    expect(back?.form).not.toHaveProperty('photos');
  });
  it('ignores a draft that is too old, from the future, or unreadable', () => {
    const raw = serializeDraft(started, 2, now);
    expect(parseDraft(raw, now + DRAFT_MAX_AGE_MS + 1)).toBeNull();
    expect(parseDraft(raw, now - 10 * 60_000)).toBeNull();
    for (const bad of [null, '', 'not json', '{}', '[]', '{"v":2}', 'null', '"x"']) expect(parseDraft(bad, now)).toBeNull();
  });
  it('drops fields of the wrong type and values outside the allowed choices', () => {
    const tampered = JSON.stringify({
      v: 1, savedAt: now, step: 99,
      form: { rent: 5000, locality: 'Vastrapur', gender: 'Robot', furnished: 'Full', smoking: 'yes', amenities: ['WiFi', 7], agreement: 'maybe', unknown: 'x', photos: [{ evil: true }] },
    });
    const back = parseDraft(tampered, now);
    expect(back?.step).toBe(1); // an invalid step falls back to the first
    expect(back?.form).toMatchObject({ locality: 'Vastrapur', furnished: 'Full' });
    expect(back?.form).not.toHaveProperty('rent'); // number, not text
    expect(back?.form).not.toHaveProperty('gender'); // not an allowed choice
    expect(back?.form).not.toHaveProperty('smoking');
    expect(back?.form).not.toHaveProperty('amenities'); // mixed array
    expect(back?.form).not.toHaveProperty('agreement');
    expect(back?.form).not.toHaveProperty('unknown');
    expect(back?.form).not.toHaveProperty('photos');
  });
  it('caps absurdly long saved text', () => {
    const raw = JSON.stringify({ v: 1, savedAt: now, step: 1, form: { description: 'x'.repeat(100_000) } });
    expect((parseDraft(raw, now)?.form.description ?? '').length).toBeLessThanOrEqual(5000);
  });
});

describe('notification emails', () => {
  it('escape everything a person typed', () => {
    const evil = '<img src=x onerror=alert(1)>';
    for (const mail of [
      residencyRequestEmail({ to: 'a@b.com', personName: evil, listingTitle: evil }),
      listingReminderEmail({ to: 'a@b.com', listingTitle: evil, listingId: 'abc 1', days: 7 }),
      listingPausedEmail({ to: 'a@b.com', listingTitle: evil, listingId: 'abc 1' }),
      appealDecisionEmail({ to: 'a@b.com', granted: false, note: evil }),
    ]) {
      expect(mail.html).not.toContain('<img');
      expect(mail.html).toContain('&lt;img');
    }
  });
  it('link to the right page, encoding the id', () => {
    const mail = listingReminderEmail({ to: 'a@b.com', listingTitle: 'Room', listingId: 'abc 1', days: 7 });
    expect(mail.html).toContain('/rooms/abc%201');
    expect(mail.text).toContain('/rooms/abc%201');
    expect(mail.subject).toContain('still available');
  });
  it('a report outcome never names the person reported and distinguishes acted from dismissed', () => {
    const acted = reportOutcomeEmail({ to: 'a@b.com', about: 'person', outcome: 'resolved' });
    const dismissed = reportOutcomeEmail({ to: 'a@b.com', about: 'listing', outcome: 'dismissed' });
    expect(acted.subject).toBe('We acted on your report');
    expect(dismissed.subject).toBe('We reviewed your report');
    expect(acted.text).toContain('cannot share what exactly was done');
    expect(dismissed.text).toContain('did not find enough to act on');
  });
  it('an appeal decision is sent whatever the notification settings, so it has no unsubscribe line', () => {
    const granted = appealDecisionEmail({ to: 'a@b.com', granted: true });
    const declined = appealDecisionEmail({ to: 'a@b.com', granted: false, note: 'Evidence stands' });
    expect(granted.subject).toContain('restored');
    expect(granted.text).not.toContain('Turn these emails off');
    expect(declined.text).toContain('Evidence stands');
    expect(declined.text).toContain('can appeal again');
  });
  it('ordinary update emails include the way to turn them off', () => {
    expect(residencyRequestEmail({ to: 'a@b.com', personName: 'Riya', listingTitle: 'Room' }).text).toContain('Turn these emails off');
  });
});
