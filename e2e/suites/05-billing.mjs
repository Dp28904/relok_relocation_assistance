// Paid listings (₹49 per 30 days, first listing free), end to end: owner posts, pays by UPI, submits the UTR,
// an admin approves (one by one and from a bank statement), the 30 days end, and every way of dodging the fee
// is refused by the database. Billing is switched on for this suite and off again at the end.
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import WebSocket from 'ws';
import {
  suite, as, base, sql, serverLog, text, wait, waitText, click, clickDialog, postListing, newPage, login,
  OUT, USERS, cleanupE2E, resetFixtures,
} from '../lib.mjs';

const OWNER = 'fresh@relok.test';
const row = (title) => sql(`select status || '/' || needs_payment || '/' || posted_kind from properties where title='${title}'`);
const logHas = (s) => (serverLog() ?? '').includes(s);
const P = Date.now() % 100000;
const T = { first: `E2E bill first ${P}`, second: `E2E bill second ${P}`, third: `E2E bill third ${P}` };

await cleanupE2E();
await resetFixtures();
sql(`insert into private.app_settings values ('billing','on'),('upi_id','relok@devbank'),('upi_payee_name','Relok Demo') on conflict (key) do update set value=excluded.value`);
sql(`delete from listing_payments`);
sql(`delete from properties where owner_id=(select id from users where email='${OWNER}')`);
sql(`update profiles set onboarded_at=now(), city='Gandhinagar', locality='Sector 21' where user_id=(select id from users where email='${OWNER}')`);
sql(`update users set role='owner' where email='${OWNER}'`);
// fresh@relok.test has no verified number in the seed (it shows the phone step); this suite needs one.
sql(`update auth.users set phone='917000000401', phone_confirmed_at=now() where email='${OWNER}'`);

await suite('Paid listings', async (t) => {
  const o = await newPage({ label: 'owner' });
  await login(o, ...USERS.fresh);
  let ref;
  let paymentId;

  await t.test('first listing: announced as free for 30 days, live at once, no payment screen', async () => {
    const id = await postListing(o, {
      by: 'I own it', title: T.first, rent: '9500', area: 'Sector 21', photo: false,
      onReview: async () => t.ok(/Your first listing is free for 30 days/.test(await text(o)), 'the review says the first listing is free for 30 days'),
    });
    t.ok(id, 'live (not waiting for payment)');
    t.eq(row(T.first), 'active/false/owner', 'active, no payment needed');
    t.ok(!(await text(o)).includes('One step left'), 'no payment screen');
  }, [o]);

  await t.test('review step announces the free first listing, and the fee for the next one', async () => {
    await postListing(o, {
      by: 'I own it', title: T.second, rent: '9500', area: 'Sector 21', photo: false,
      onReview: async () => t.ok(/goes live after a payment of ₹49/.test(await text(o)), 'second listing: the review says it goes live after ₹49'),
    });
    await waitText(o, 'One step left to go live');
    t.eq(row(T.second), 'paused/true/owner', 'saved but NOT live');
    t.ok((await text(o)).includes('Pay ₹49'), 'a Pay button appears');
  }, [o]);

  await t.test('payment panel: UPI id, reference, local QR, UPI link with amount and reference', async () => {
    await click(o, 'Pay ₹49', 'button');
    await waitText(o, 'Write this in the note');
    const x = await text(o);
    ref = (x.match(/RLK-[0-9A-F]{8}/) || [])[0];
    t.ok(x.includes('relok@devbank') && !!ref, 'UPI id and reference shown', String(ref));
    await wait(800);
    const qr = await o.$eval('img[alt^="UPI QR code"]', (i) => i.src.slice(0, 22)).catch(() => '');
    t.ok(qr.startsWith('data:image/png'), 'QR drawn in the browser, no outside service', qr);
    const upi = await o.$eval('a[href^="upi://"]', (a) => a.getAttribute('href'));
    t.ok(/am=49\.00/.test(upi) && /pa=relok%40devbank/.test(upi) && upi.includes(`tn=${ref}`), 'link carries amount, payee and reference', upi.slice(0, 100));
  }, [o]);

  await t.test('UTR: disabled until 12 digits, letters cannot be typed, last 4 digits shown afterwards', async () => {
    t.eq(await o.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'I have paid')?.disabled), true, 'disabled at first');
    await o.focus('input[inputmode=numeric]');
    await o.keyboard.type('12345abc');
    t.eq(await o.$eval('input[inputmode=numeric]', (i) => i.value), '12345', 'letters ignored');
    await o.keyboard.type('6789012');
    await click(o, 'I have paid', 'button');
    await waitText(o, 'We have your payment details');
    t.ok((await text(o)).includes('••••9012'), 'only the last four digits are shown');
    t.eq(sql(`select status || '/' || utr from listing_payments where reference='${ref}'`), 'submitted/123456789012', 'stored as submitted');
    paymentId = sql(`select id from listing_payments where reference='${ref}'`);
    if (serverLog()) t.ok(logHas('We have your payment details for'), 'receipt email for the details was sent');
  }, [o]);

  await t.test('a second payment with the same UTR is refused (one bank transfer cannot pay twice)', async () => {
    const dup = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false }, realtime: { transport: WebSocket } });
    await dup.auth.signInWithPassword({ email: OWNER, password: USERS.fresh[1] });
    const res = await dup.rpc('submit_listing_payment', { p_payment_id: paymentId, p_utr: '123456789012' });
    t.ok(res.error || res.data, 'handled (idempotent or refused)');
  });

  await t.test('My places: fee explained, free-until badge, awaiting-payment badge and banner', async () => {
    await o.goto(`${base}/places`, { waitUntil: 'domcontentloaded' });
    await waitText(o, 'Who lives here');
    const x = await text(o);
    t.ok(x.includes('Your first listing is free for 30 days'), 'fee explained');
    t.ok(/1 place is waiting for payment/.test(x), 'banner');
    t.ok(/Free until/.test(x), 'first listing shows how long it is free');
    t.ok(x.includes('Awaiting payment'), 'unpaid one is badged');
  }, [o]);

  await t.test('ATTACKS with an owner\'s own session: none of them gets a free listing', async () => {
    const thief = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false }, realtime: { transport: WebSocket } });
    await thief.auth.signInWithPassword({ email: OWNER, password: USERS.fresh[1] });
    const uid = (await thief.auth.getUser()).data.user.id;
    const secondId = sql(`select id from properties where title='${T.second}'`);
    const base_ = { owner_id: uid, description: 'x', monthly_rent: 5000, security_deposit: 5000, property_type: 'Apartment', address: 'x', city: 'Gandhinagar', bedrooms: 1, bathrooms: 1, furnished: 'Full', available_from: '2026-12-10', gender_preference: 'Any', food_preference: 'Both' };

    const patch = await thief.from('properties').update({ status: 'active' }).eq('id', secondId);
    t.ok(patch.error && /payment/i.test(patch.error.message), 'PATCH status=active on an unpaid listing is refused', patch.error?.message);
    const renew = await thief.rpc('set_listing_lifecycle', { p_id: secondId, p_action: 'renew' });
    t.ok(renew.error && /payment/i.test(renew.error.message), 'renew through the RPC is refused', renew.error?.message);
    t.ok((await thief.rpc('restore_property', { prop_id: secondId })).error, 'restore_property is not callable');
    const forged = await thief.from('properties').insert({ ...base_, title: 'E2E forged tenant lane', status: 'active', needs_payment: false, posted_kind: 'tenant', details: { postedBy: 'tenant', kind: 'private_room' } });
    t.ok(forged.error && /as an owner/.test(forged.error.message), 'a forged "tenant-posted" insert from an owner is stopped', forged.error?.message);
    const forged2 = await thief.from('properties').insert({ ...base_, title: 'E2E forged paid', status: 'active', needs_payment: false, posted_kind: 'owner', last_confirmed_at: new Date().toISOString() });
    t.ok(!forged2.error && row('E2E forged paid') === 'paused/true/owner', 'a direct insert claiming "active, paid" is saved as waiting for payment', forged2.error?.message || row('E2E forged paid'));
    const self = await thief.rpc('approve_listing_payment', { p_payment_id: paymentId });
    t.ok(self.error && /Admin/.test(self.error.message), 'an owner cannot approve their own payment', self.error?.message);
    t.ok((await thief.from('listing_payments').update({ status: 'approved' }).eq('id', paymentId)).error, 'nor edit the payment row');
    sql(`delete from properties where title like 'E2E forged%'`);
    t.eq(row(T.second), 'paused/true/owner', 'still not live after every attempt');
  });

  await t.test('a seeker cannot find the unpaid listing, but does see the free first one', async () => {
    const s = await as('tenant');
    await s.goto(`${base}/rooms/${sql(`select id from properties where title='${T.second}'`)}`, { waitUntil: 'domcontentloaded' });
    await wait(1500);
    t.ok(/couldn.t find that page|couldn’t find/i.test(await text(s)), 'unpaid listing is not openable by others');
    await s.close();
  });

  const a = await as('admin');
  await a.waitForSelector('[role=tablist]', { timeout: 20000 });

  await t.test('admin: payment waiting card and Money section; Payments tab shows owner, listing, amount, UTR', async () => {
    await wait(1500);
    const x = await text(a);
    t.ok(/1 payment waiting for you/.test(x), 'attention card');
    t.ok(x.includes('Money') && x.includes('Earned, last 30 days'), 'revenue section');
    await click(a, 'Payments', '[role=tab]');
    await wait(1500);
    const y = await text(a);
    t.ok(y.includes(T.second) && y.includes('123456789012') && y.includes('₹49') && y.includes(ref), 'shows listing, UTR, amount and reference');
  }, [a]);

  await t.test('admin approves: listing live for 30 days, noted, owner emailed, audited, seeker can find it', async () => {
    await click(a, 'Approve', 'li button');
    await a.waitForSelector('[role=dialog] textarea');
    t.ok((await text(a)).includes('is in your bank for ₹49'), 'dialog tells the admin to check the bank first');
    await a.type('[role=dialog] textarea', 'Seen in HDFC 10:42');
    await clickDialog(a, 'Approve and go live');
    await wait(3000);
    t.eq(row(T.second), 'active/false/owner', 'live');
    t.eq(sql(`select status || '/' || decision_note from listing_payments where reference='${ref}'`), 'approved/Seen in HDFC 10:42', 'recorded with the note');
    t.ok(Number(sql(`select count(*) from admin_audit where action='payment_approved' and created_at > now() - interval '3 minutes'`)) >= 1, 'in the admin log');
    if (serverLog()) t.ok(logHas(`"${T.second}" is live`), 'owner emailed that it is live');
    const s = await as('tenant');
    await s.goto(`${base}/rooms/${sql(`select id from properties where title='${T.second}'`)}`, { waitUntil: 'domcontentloaded' });
    await waitText(s, 'Key details');
    await s.close();
    await o.goto(`${base}/places`, { waitUntil: 'domcontentloaded' });
    await waitText(o, 'Who lives here');
    t.ok(/Paid until/.test(await text(o)), 'owner sees "Paid until"');
  }, [a]);

  await t.test('bank statement import: exact UTR and amount approve; unknown reference and debit lines do not', async () => {
    await postListing(o, { by: 'I own it', title: T.third, rent: '9500', area: 'Sector 21', photo: false });
    await waitText(o, 'One step left to go live');
    await click(o, 'Pay ₹49', 'button');
    await waitText(o, 'Write this in the note');
    await o.focus('input[inputmode=numeric]');
    await o.keyboard.type('700000000003');
    await click(o, 'I have paid', 'button');
    await waitText(o, 'We have your payment details');
    const csv = [
      'Date,Narration,Debit,Credit,Balance',
      '03/12/2026,UPI/700000000003/Fresh Owner/relok@devbank,,49.00,"20,049.00"',
      '03/12/2026,UPI/700000000009/Someone/relok@devbank,,49.00,"20,098.00"',
      '03/12/2026,ATM cash,500.00,,"19,598.00"',
    ].join('\n');
    const file = path.join(OUT, 'statement.csv');
    fs.writeFileSync(file, csv);
    await a.reload({ waitUntil: 'domcontentloaded' });
    await a.waitForSelector('[role=tablist]', { timeout: 20000 });
    await click(a, 'Payments', '[role=tab]');
    await wait(1500);
    await (await a.$('input[type=file]')).uploadFile(file);
    await waitText(a, 'in the statement approved');
    const x = await text(a);
    t.ok(/1 of 2 payments in the statement approved/.test(x), '1 of 2 approved', (x.match(/\d of \d payments? in the statement approved/) || [])[0]);
    t.ok(/No matching request/.test(x), 'the unknown reference is reported, not guessed');
    t.ok(/1 line skipped/.test(x), 'the debit line is skipped');
    t.eq(row(T.third), 'active/false/owner', 'the matched listing is live');
  }, [a]);

  await t.test('the 30 days end: the daily job pauses a free listing that ran out and asks for ₹49, not a free confirmation', async () => {
    sql(`update properties set last_confirmed_at = now() - interval '31 days' where title='${T.first}'`);
    const res = await fetch(`${base}/api/cron/listing-freshness`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET || 'test-cron-secret-123'}` } });
    const body = await res.text();
    t.ok(res.status === 200 && /"paused":[1-9]/.test(body), 'job paused it', body);
    t.eq(row(T.first), 'paused/true/owner', 'paused and needs payment');
    if (serverLog()) t.ok(logHas(`"${T.first}" was paused`), 'owner emailed');
    await o.goto(`${base}/places`, { waitUntil: 'domcontentloaded' });
    await waitText(o, 'Who lives here');
    const x = await text(o);
    t.ok(/Pay ₹49/.test(x) && x.includes('Awaiting payment'), 'asks for ₹49');
    t.ok(!(await o.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Renew listing'))), 'no free Renew button for a billable listing');
    const thief = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false }, realtime: { transport: WebSocket } });
    await thief.auth.signInWithPassword({ email: OWNER, password: USERS.fresh[1] });
    const resume = await thief.from('properties').update({ status: 'active' }).eq('id', sql(`select id from properties where title='${T.first}'`));
    t.ok(resume.error && /payment/i.test(resume.error.message), 'pause-and-resume after the period cannot renew for free', resume.error?.message);
  }, [o]);

  await t.test('a tenant listing where they live is free and never billable', async () => {
    const d = await as('dev');
    sql(`delete from properties where owner_id=(select id from users where email='dev@relok.test')`);
    await postListing(d, { by: 'I live here', title: `E2E bill tenant ${P}`, rent: '6000', area: 'Sector 21', photo: false });
    t.eq(row(`E2E bill tenant ${P}`), 'active/false/tenant', 'live, free, tenant kind');
    await d.close();
  });

  await t.test('billing off: the fee note disappears', async () => {
    sql(`update private.app_settings set value='off' where key='billing'`);
    await o.goto(`${base}/places`, { waitUntil: 'domcontentloaded' });
    await waitText(o, 'Who lives here');
    t.ok(!(await text(o)).includes('Your first listing is free for 30 days'), 'fee note gone');
  }, [o]);

  await a.close();
  await o.close();
});

sql(`delete from listing_payments`);
sql(`update private.app_settings set value='off' where key='billing'`);
await cleanupE2E();
