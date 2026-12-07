import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { hmacMatches, parseRazorpayEvent } = await import('@/lib/payments/razorpay');

const secret = 'whsec_test_123';
const sign = (body: string, s = secret) => createHmac('sha256', s).update(body).digest('hex');

describe('Razorpay webhook signature (step 2.1)', () => {
  const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', amount: 4900 } } } });
  it('accepts the right signature', () => expect(hmacMatches(body, sign(body), secret)).toBe(true));
  it('refuses a signature made with another secret', () => expect(hmacMatches(body, sign(body, 'other'), secret)).toBe(false));
  it('refuses a body changed after signing (for example a bigger amount)', () =>
    expect(hmacMatches(body.replace('4900', '1'), sign(body), secret)).toBe(false));
  it('refuses a missing signature or a missing secret', () => {
    expect(hmacMatches(body, null, secret)).toBe(false);
    expect(hmacMatches(body, sign(body), undefined)).toBe(false);
  });
  it('refuses a signature of the wrong length without throwing', () => expect(hmacMatches(body, 'abc', secret)).toBe(false));
});

describe('Razorpay events', () => {
  it('reads a captured payment', () => {
    const e = parseRazorpayEvent(JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', amount: 4900 } } } }), 'evt_9');
    expect(e).toEqual({ kind: 'paid', eventId: 'evt_9', type: 'payment.captured', orderId: 'order_1', paymentId: 'pay_1', amountPaise: 4900 });
  });
  it('reads a failed payment with its reason', () => {
    const e = parseRazorpayEvent(JSON.stringify({ event: 'payment.failed', payload: { payment: { entity: { id: 'pay_2', order_id: 'order_2', error_description: 'Card declined' } } } }), null);
    expect(e).toMatchObject({ kind: 'failed', orderId: 'order_2', reason: 'Card declined', eventId: 'payment.failed:pay_2' });
  });
  it('ignores events it does not use', () => {
    expect(parseRazorpayEvent(JSON.stringify({ event: 'refund.created', payload: {} }), 'evt_1').kind).toBe('ignored');
  });
  it('ignores a "paid" event without an amount', () => {
    expect(parseRazorpayEvent(JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'p', order_id: 'o' } } } }), 'e').kind).toBe('ignored');
  });
});
