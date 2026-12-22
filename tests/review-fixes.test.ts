// Regression tests for the architecture review fixes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PropertyUpdateSchema } from '@/lib/validators/schemas';
import { endDate } from '@/lib/agreements';
import { compactStatement, parseBankStatement } from '@/lib/billing';
import { fetchAll } from '@/lib/utils/fetch-all';
import { indiaDaysBetween, indiaSlot, indiaSlotToIso } from '@/lib/utils/dates';
import { shortDate } from '@/lib/format';

const { startCheckout, getOrderStatus } = vi.hoisted(() => ({ startCheckout: vi.fn(), getOrderStatus: vi.fn() }));
vi.mock('@/actions/checkout.actions', () => ({ startCheckout, getOrderStatus }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
import { payOnline } from '@/lib/payments/checkout-client';
import { mergeThreads } from '@/features/chats/hooks/useChat';
import type { ChatMessage, ChatThread } from '@/features/chats/types';

describe('editing a listing', () => {
  it('only changes the fields that were sent', () => {
    expect(PropertyUpdateSchema.parse({ title: 'Sunny room' })).toEqual({ title: 'Sunny room' });
    expect(PropertyUpdateSchema.parse({ parking: false })).toEqual({ parking: false });
  });
});

describe('agreement end date', () => {
  it.each([
    ['2026-01-31', 1, '2026-02-27'],
    ['2026-03-31', 11, '2027-02-27'],
    ['2026-01-15', 11, '2026-12-14'],
  ])('%s for %i months ends on %s, like the database', (start, months, end) => {
    expect(endDate(start, months)).toBe(end);
  });
});

describe('bank statement import', () => {
  it('sends the same payments, small enough for one request', () => {
    const rows = Array.from({ length: 5000 }, (_, i) => ({ utr: String(100000000000 + i), amountPaise: 4950 }));
    const csv = compactStatement(rows);
    expect(csv.length).toBeLessThan(180_000);
    expect(parseBankStatement(csv)).toEqual({ rows, skipped: 0 });
  });
});

describe('fetchAll', () => {
  const table = Array.from({ length: 2300 }, (_, i) => i);
  // Like Supabase: never more than 1,000 rows per answer.
  const page = (from: number, to: number) => Promise.resolve({ data: table.slice(from, Math.min(to + 1, from + 1000)), error: null });

  it('reads past the 1,000-row answer limit', async () => {
    expect(await fetchAll(5000, page)).toEqual(table);
  });
  it('stops at the maximum', async () => {
    expect(await fetchAll(1500, page)).toHaveLength(1500);
  });
  it('fails instead of returning part of the rows', async () => {
    await expect(fetchAll(5000, (from) => Promise.resolve(from ? { data: null, error: new Error('down') } : { data: table.slice(0, 1000), error: null }))).rejects.toThrow('down');
  });
});

describe('India time', () => {
  it('reads a chosen visit time as India time', () => {
    expect(indiaSlotToIso('2026-12-24T17:30')).toBe('2026-12-24T12:00:00.000Z');
  });
  it('suggests the next half hour on the India clock', () => {
    expect(indiaSlot(Date.parse('2026-12-23T20:10:00Z'))).toBe('2026-12-24T02:00');
  });
  it('counts days by the India calendar', () => {
    // 23:30 and 00:30 in India: one hour apart, but yesterday and today.
    expect(indiaDaysBetween(Date.parse('2026-12-23T18:00:00Z'), Date.parse('2026-12-23T19:00:00Z'))).toBe(1);
    expect(shortDate('2026-12-23T19:00:00Z')).toBe(shortDate('2026-12-24'));
  });
});

describe('chat refresh', () => {
  const msg = (id: string, state: ChatMessage['state'], createdAt: string): ChatMessage => ({ id, mine: true, text: id, createdAt, state, read: false });
  const thread = (messages: ChatMessage[]) => ({ id: 'c1', messages }) as unknown as ChatThread;

  it('keeps unsent messages and later arrivals, without repeating saved ones', () => {
    const saved = msg('a', 'sent', '2026-12-23T10:00:00+00:00');
    const shown = [msg('old', 'sent', '2026-12-23T09:00:00+00:00'), saved, msg('live', 'sent', '2026-12-23T10:05:00+00:00'), msg('tmp-1', 'failed', '2026-12-23T09:59:00.000Z')];
    expect(mergeThreads([thread([saved])], [thread(shown)])[0].messages.map((m) => m.id)).toEqual(['a', 'live', 'tmp-1']);
  });
  it('drops chats the server no longer returns', () => {
    expect(mergeThreads([], [thread([])])).toEqual([]);
  });
});

describe('paying online', () => {
  type Opts = { handler: () => void; modal: { ondismiss: () => void } };
  let act: (opts: Opts, fail: (r: unknown) => void) => void;

  beforeEach(() => {
    vi.useFakeTimers();
    startCheckout.mockReset().mockResolvedValue({ success: true, data: { orderId: 'o1' } });
    getOrderStatus.mockReset();
    vi.stubGlobal('window', {
      Razorpay: class {
        fail: (r: unknown) => void = () => {};
        constructor(private opts: Opts) {}
        on(_e: string, cb: (r: unknown) => void) { this.fail = cb; }
        open() { act(this.opts, this.fail); }
      },
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const pay = async () => {
    const result = payOnline('listing_30d', 'p1');
    await vi.runAllTimersAsync();
    return result;
  };

  it('counts a retry that works after a failed attempt', async () => {
    getOrderStatus.mockResolvedValue({ success: true, data: { status: 'paid', invoice_no: 'R1' } });
    act = (o, fail) => { fail({ error: { description: 'Card declined' } }); o.handler(); };
    expect(await pay()).toEqual({ status: 'paid', invoiceNo: 'R1' });
  });
  it('reports the failure once the window is closed', async () => {
    act = (o, fail) => { fail({ error: { description: 'Card declined' } }); o.modal.ondismiss(); };
    expect(await pay()).toEqual({ status: 'failed', error: 'Card declined' });
  });
  it('does not call a paid order failed when the connection drops', async () => {
    getOrderStatus.mockRejectedValue(new TypeError('fetch failed'));
    act = (o) => o.handler();
    expect(await pay()).toEqual({ status: 'pending' });
  });
  it('returns an error instead of throwing when checkout cannot start', async () => {
    startCheckout.mockRejectedValue(new TypeError('fetch failed'));
    expect(await pay()).toMatchObject({ status: 'failed' });
  });
});
