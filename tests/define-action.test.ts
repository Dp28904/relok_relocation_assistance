import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

// The guard under test talks to Supabase, the JWT, and the rate limiter. Replace those.
const getAuthUser = vi.fn();
const enforce = vi.fn();
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ __db: true }) }));
vi.mock('@/lib/auth', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth')>('@/lib/auth');
  return { ...actual, getAuthUser: (...a: unknown[]) => getAuthUser(...a) };
});
vi.mock('@/lib/security/rate-limit', () => ({ enforce: (...a: unknown[]) => enforce(...a) }));
vi.mock('@/lib/security/client-ip', () => ({ getClientIp: async () => '1.2.3.4' }));

import { defineAction } from '@/lib/server/action';
import { RateLimitError, ConflictError } from '@/lib/errors';

const member = { id: 'u1', role: 'tenant', active: true, amr: [], phone: '919876543210' };
const input = z.object({ n: z.number().int().min(1) });

beforeEach(() => {
  getAuthUser.mockReset();
  enforce.mockReset();
});

describe('defineAction', () => {
  it('validates input before doing anything else', async () => {
    const handler = vi.fn();
    const action = defineAction({ name: 't', input }, handler);
    const res = await action({ n: 0 });
    expect(res).toMatchObject({ success: false, code: 'VALIDATION' });
    expect(handler).not.toHaveBeenCalled();
    expect(getAuthUser).not.toHaveBeenCalled();
  });

  it('refuses signed-out callers for user actions', async () => {
    getAuthUser.mockResolvedValue(null);
    const res = await defineAction({ name: 't', input }, async () => 'x')({ n: 1 });
    expect(res).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
  });

  it('lets signed-out callers use public actions', async () => {
    const res = await defineAction({ name: 't', input, access: 'public' }, async ({ n }) => n * 2)({ n: 2 });
    expect(res).toEqual({ success: true, data: 4 });
    expect(getAuthUser).not.toHaveBeenCalled();
  });

  it('blocks suspended accounts everywhere', async () => {
    getAuthUser.mockResolvedValue({ ...member, active: false });
    const res = await defineAction({ name: 't', input }, async () => 'x')({ n: 1 });
    expect(res).toMatchObject({ success: false, code: 'FORBIDDEN' });
  });

  it('a member without a verified mobile number is refused, unless the action allows it', async () => {
    getAuthUser.mockResolvedValue({ ...member, phone: undefined });
    const handler = vi.fn(async () => 'x');
    const res = await defineAction({ name: 't', input }, handler)({ n: 1 });
    expect(res).toMatchObject({ success: false, code: 'FORBIDDEN', error: 'Verify your mobile number to continue.' });
    expect(handler).not.toHaveBeenCalled();
    const allowed = await defineAction({ name: 't', input, phone: 'optional' }, handler)({ n: 1 });
    expect(allowed).toEqual({ success: true, data: 'x' });
  });

  it('admin actions need the admin role', async () => {
    const action = defineAction({ name: 't', input, access: 'admin' }, async () => 'secret');
    getAuthUser.mockResolvedValue(member);
    expect(await action({ n: 1 })).toMatchObject({ success: false, code: 'FORBIDDEN' });
    getAuthUser.mockResolvedValue({ ...member, role: 'admin' });
    expect(await action({ n: 1 })).toEqual({ success: true, data: 'secret' });
  });

  describe("rateLimitMode: 'alongside' (read-only endpoints)", () => {
    const rule = () => [{ key: 'read:x', max: 1, windowSeconds: 60 }];

    it('runs the handler and the limiter at the same time', async () => {
      getAuthUser.mockResolvedValue(member);
      const order: string[] = [];
      enforce.mockImplementation(async () => { order.push('limiter-start'); await Promise.resolve(); order.push('limiter-end'); });
      const action = defineAction(
        { name: 't', input, rateLimit: rule, rateLimitMode: 'alongside' },
        async () => { order.push('handler-start'); return 'ok'; }
      );
      expect(await action({ n: 1 })).toEqual({ success: true, data: 'ok' });
      // Both started before either finished: no waiting for the limiter first.
      expect(order.indexOf('handler-start')).toBeLessThan(order.indexOf('limiter-end'));
    });

    it('drops the data when the limit is exceeded', async () => {
      getAuthUser.mockResolvedValue(member);
      enforce.mockRejectedValue(new RateLimitError('Slow down'));
      const action = defineAction(
        { name: 't', input, rateLimit: rule, rateLimitMode: 'alongside' },
        async () => 'secret rows'
      );
      const res = await action({ n: 1 });
      expect(res).toMatchObject({ success: false, code: 'RATE_LIMITED' });
      expect(JSON.stringify(res)).not.toContain('secret rows');
    });

    it('the default mode still refuses before the handler runs (writes)', async () => {
      getAuthUser.mockResolvedValue(member);
      enforce.mockRejectedValue(new RateLimitError('Slow down'));
      const handler = vi.fn();
      await defineAction({ name: 't', input, rateLimit: rule }, handler)({ n: 1 });
      expect(handler).not.toHaveBeenCalled();
    });
  });

  it('applies rate limits after auth and before the handler', async () => {
    getAuthUser.mockResolvedValue(member);
    enforce.mockRejectedValue(new RateLimitError('Slow down'));
    const handler = vi.fn();
    const res = await defineAction({ name: 't', input, rateLimit: () => [{ key: 'k', max: 1, windowSeconds: 60 }] }, handler)({ n: 1 });
    expect(res).toMatchObject({ success: false, code: 'RATE_LIMITED', error: 'Slow down' });
    expect(handler).not.toHaveBeenCalled();
  });

  it('passes the caller IP and user to the rate-limit rules', async () => {
    getAuthUser.mockResolvedValue(member);
    const rules = vi.fn(() => []);
    await defineAction({ name: 't', input, rateLimit: rules }, async () => 1)({ n: 1 });
    expect(rules).toHaveBeenCalledWith({ n: 1 }, { user: member, ip: '1.2.3.4' });
  });
});

describe('error mapping never leaks internals', () => {
  const run = (thrown: unknown) => {
    getAuthUser.mockResolvedValue(member);
    return defineAction({ name: 't', input }, async () => {
      throw thrown;
    })({ n: 1 });
  };

  it('maps app errors to their code and message', async () => {
    expect(await run(new ConflictError('Already reported'))).toMatchObject({ code: 'CONFLICT', error: 'Already reported' });
  });
  it('maps Postgres unique violations to a friendly conflict', async () => {
    expect(await run({ code: '23505', message: 'duplicate key value violates constraint "idx_secret"' })).toMatchObject({
      code: 'CONFLICT',
      error: 'This already exists.',
    });
  });
  it('shows messages from our own SQL functions (P0001)', async () => {
    expect(await run({ code: 'P0001', message: 'You can post up to 10 listings per day.' })).toMatchObject({
      code: 'VALIDATION',
      error: 'You can post up to 10 listings per day.',
    });
  });
  it('turns unknown errors into a generic message, with no details', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await run(new Error('connection to db.internal:5432 refused, password=hunter2'));
    expect(res).toEqual({ success: false, code: 'INTERNAL', error: 'Something went wrong. Please try again.' });
    expect(JSON.stringify(res)).not.toContain('hunter2');
    spy.mockRestore();
  });
  it('reports auth rate limits clearly', async () => {
    expect(await run({ __isAuthError: true, status: 429, message: 'x' })).toMatchObject({ code: 'RATE_LIMITED' });
  });
  it('lets Next.js redirects pass through', async () => {
    await expect(run({ digest: 'NEXT_REDIRECT;replace;/login' })).rejects.toBeDefined();
  });
});
