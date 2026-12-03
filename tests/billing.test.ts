import { describe, expect, it } from 'vitest';
import { cleanUtr, formatRupees, isValidUpiId, isValidUtr, parseBankStatement, toPaise, upiLink } from '@/lib/billing';
import { parseCsv, toCsv } from '@/lib/utils/csv';
import { freshnessOf } from '@/lib/listing-freshness';
import { paymentApprovedEmail, paymentReceivedEmail, paymentRejectedEmail, listingReminderEmail, listingPausedEmail } from '@/lib/email';

describe('money', () => {
  it('formats rupees from paise', () => {
    expect(formatRupees(4900)).toBe('₹49');
    expect(formatRupees(4950)).toBe('₹49.50');
    expect(formatRupees(0)).toBe('₹0');
  });
  it('reads amounts the way banks write them', () => {
    expect(toPaise('49')).toBe(4900);
    expect(toPaise('49.00')).toBe(4900);
    expect(toPaise('1,249.50')).toBe(124950);
    expect(toPaise('₹ 49.00')).toBe(4900);
    expect(toPaise('Rs. 49')).toBe(4900);
    for (const bad of ['', 'abc', '49.999', '-49', '49,00,0x']) expect(toPaise(bad)).toBeNull();
  });
});

describe('UTR (the reference a UPI app shows)', () => {
  it('is exactly 12 digits, ignoring spaces', () => {
    expect(isValidUtr('123456789012')).toBe(true);
    expect(isValidUtr(' 1234 5678 9012 ')).toBe(true);
    expect(cleanUtr(' 1234 5678 9012 ')).toBe('123456789012');
    for (const bad of ['', '12345', '12345678901A', '1234567890123', "123456789012'; drop table x;--", '１２３４５６７８９０１２']) expect(isValidUtr(bad)).toBe(false);
  });
});

describe('UPI id and link', () => {
  it('accepts normal UPI ids and refuses nonsense', () => {
    for (const ok of ['relok@okaxis', 'a.b-c_d@ybl', '9876543210@paytm']) expect(isValidUpiId(ok)).toBe(true);
    for (const bad of ['', 'noatsign', '@bank', 'a@', 'a b@bank', 'a@b@c']) expect(isValidUpiId(bad)).toBe(false);
  });
  it('builds a link with the amount and the reference, spaces encoded as %20', () => {
    const link = upiLink({ upiId: 'relok@okaxis', payeeName: 'Relok Services', amountPaise: 4900, reference: 'RLK-3F9A12BC' });
    expect(link.startsWith('upi://pay?')).toBe(true);
    expect(link).toContain('pa=relok%40okaxis');
    expect(link).toContain('pn=Relok%20Services');
    expect(link).toContain('am=49.00');
    expect(link).toContain('cu=INR');
    expect(link).toContain('tn=RLK-3F9A12BC');
    expect(link).not.toContain('+');
    expect(link).not.toContain('tr=');
  });
  it('cannot be hijacked by a payee name with extra parameters', () => {
    const link = upiLink({ upiId: 'relok@okaxis', payeeName: 'X&pa=evil@bank', amountPaise: 4900, reference: 'R' });
    expect(new URL(link.replace('upi://', 'https://x/')).searchParams.get('pa')).toBe('relok@okaxis');
  });
});

describe('CSV reading', () => {
  it('handles quotes, commas and line breaks inside cells, CRLF and a byte-order mark', () => {
    const text = '﻿Name,Note\r\n"Rao, Sam","said ""hi""\nthere"\r\nRiya,ok\r\n';
    expect(parseCsv(text)).toEqual([['Name', 'Note'], ['Rao, Sam', 'said "hi"\nthere'], ['Riya', 'ok']]);
  });
  it('skips blank lines and copes with a missing final newline', () => {
    expect(parseCsv('a,b\n\n1,2')).toEqual([['a', 'b'], ['1', '2']]);
  });
  it('reads back what toCsv writes', () => {
    const rows = [['Title', 'Rent'], ['Room, "big"', '9000'], ['=cmd', '1']];
    const back = parseCsv(toCsv(rows[0], rows.slice(1)));
    expect(back[1]).toEqual(['Room, "big"', '9000']);
    expect(back[2][0]).toBe("'=cmd");
  });
});

describe('bank statement import', () => {
  const statement = [
    'Account statement',
    'Date,Narration,Debit,Credit,Balance',
    '01/12/2026,UPI/123456789012/Dhruv/relok@testbank,,49.00,"10,049.00"',
    '02/12/2026,UPI/222222222222/Esha/relok@testbank,,"1,000.00","11,049.00"',
    '03/12/2026,ATM withdrawal,500.00,,"10,549.00"',
    '04/12/2026,NEFT no reference here,,49.00,"10,598.00"',
  ].join('\n');

  it('finds the money column and the 12-digit reference inside the narration', () => {
    const r = parseBankStatement(statement);
    expect(r.error).toBeUndefined();
    expect(r.rows).toEqual([
      { utr: '123456789012', amountPaise: 4900 },
      { utr: '222222222222', amountPaise: 100000 },
    ]);
  });
  it('counts what it could not use, so nothing is silently guessed', () => {
    expect(parseBankStatement(statement).skipped).toBe(2); // the ATM debit and the credit with no reference
  });
  it('does not take a 13-digit number or a longer reference as a UTR', () => {
    const r = parseBankStatement('Narration,Credit\nUPI/1234567890123/x,49.00\nRef 99123456789012,49.00');
    expect(r.rows).toEqual([]);
    expect(r.skipped).toBe(2);
  });
  it('asks for the right column when it cannot find one', () => {
    const r = parseBankStatement('Date,Narration\n01/12/2026,UPI/123456789012');
    expect(r.error).toMatch(/Credit/);
    expect(r.rows).toEqual([]);
  });
  it('accepts a plain two-column file too', () => {
    expect(parseBankStatement('UTR,Amount\n123456789012,49\n').rows).toEqual([{ utr: '123456789012', amountPaise: 4900 }]);
  });
  it('ignores a debit column that is not money received', () => {
    expect(parseBankStatement('Narration,Debit,Credit\nUPI/123456789012,49.00,\n').rows).toEqual([]);
  });
});

describe('a listing waiting for payment', () => {
  it('is its own state, ahead of rented / expired / paused', () => {
    expect(freshnessOf({ status: 'paused', needsPayment: true })).toEqual({ state: 'unpaid' });
    expect(freshnessOf({ status: 'paused', needsPayment: true, autoPausedAt: '2026-12-01' })).toEqual({ state: 'unpaid' });
    expect(freshnessOf({ status: 'paused', autoPausedAt: '2026-12-01' })).toEqual({ state: 'expired' });
  });
  it('an active listing is never "unpaid"', () => {
    expect(freshnessOf({ status: 'active', needsPayment: true, lastConfirmedAt: new Date().toISOString() }).state).toBe('live');
  });
});

describe('payment and billing emails', () => {
  it('escape the listing title', () => {
    const evil = '<img src=x onerror=alert(1)>';
    for (const m of [
      paymentReceivedEmail({ to: 'a@b.com', listingTitle: evil, reference: 'RLK-1', amountPaise: 4900 }),
      paymentApprovedEmail({ to: 'a@b.com', listingTitle: evil, listingId: 'abc 1', reference: 'RLK-1', amountPaise: 4900, validUntil: '2027-01-02T00:00:00Z' }),
      paymentRejectedEmail({ to: 'a@b.com', listingTitle: evil, reference: 'RLK-1', note: evil }),
    ]) {
      expect(m.html).not.toContain('<img');
      expect(m.html).toContain('&lt;img');
    }
  });
  it('are sent whatever the notification settings (they confirm money), so carry no unsubscribe line', () => {
    expect(paymentApprovedEmail({ to: 'a@b.com', listingTitle: 'R', listingId: 'x', reference: 'RLK-1', amountPaise: 4900, validUntil: '2027-01-02T00:00:00Z' }).text).not.toContain('Turn these emails off');
  });
  it('the approval says how much and until when', () => {
    const m = paymentApprovedEmail({ to: 'a@b.com', listingTitle: 'Room', listingId: 'x', reference: 'RLK-AB12', amountPaise: 4900, validUntil: '2027-01-02T10:00:00Z' });
    expect(m.text).toContain('₹49');
    expect(m.text).toContain('RLK-AB12');
    expect(m.text).toMatch(/2 January 2027/);
    expect(m.text).toContain('not'.length ? 'payment record' : '');
  });
  it('reminders and pauses ask for the fee only when billing applies', () => {
    const free = listingReminderEmail({ to: 'a@b.com', listingTitle: 'Room', listingId: 'x', days: 7 });
    const paid = listingReminderEmail({ to: 'a@b.com', listingTitle: 'Room', listingId: 'x', days: 7, pricePaise: 4900 });
    expect(free.text).toContain('still available');
    expect(paid.text).toContain('₹49');
    expect(paid.html).toContain('/places');
    const paused = listingPausedEmail({ to: 'a@b.com', listingTitle: 'Room', listingId: 'x', pricePaise: 4900 });
    expect(paused.text).toContain('₹49');
    expect(listingPausedEmail({ to: 'a@b.com', listingTitle: 'Room', listingId: 'x' }).text).not.toContain('₹');
  });
});
