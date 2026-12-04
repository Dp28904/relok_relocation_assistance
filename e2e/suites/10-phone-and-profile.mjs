// Mandatory mobile verification, the profile completion bar, the new optional "how you live" answers, and cards
// that show only what people actually answered. The server must run with PHONE_TEST_MODE=on (code 123456).
import { createClient } from '@supabase/supabase-js';
import WebSocket from 'ws';
import {
  suite, as, base, db, sql, text, where, wait, waitText, click, fill, fillLabel, newPage, login, verifyPhone, hydrated,
} from '../lib.mjs';

const P = Date.now() % 100000;
const email = `e2e-phone-${P}@relok.test`;
const password = 'Phone@Demo2026';
const number = `70000${String(P).padStart(5, '0')}`; // 10 digits, starts with 7

await suite('Mobile verification and profile', async (t) => {
  const { data: created, error } = await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: 'E2E Phone Person' } });
  if (error) throw new Error(error.message);
  const uid = created.user.id;
  await db.from('profiles').update({ onboarded_at: new Date().toISOString(), city: 'Gandhinagar', locality: 'Sector 21' }).eq('user_id', uid);
  const p = await newPage({ label: 'phone' });

  await t.test('without a verified number, every page of the app leads to "Verify your mobile number"', async () => {
    await login(p, email, password);
    await p.waitForFunction(() => location.pathname.startsWith('/verify-phone'), { timeout: 15000 });
    for (const path of ['/home', '/matches', '/profile', '/post', '/chats', '/places']) {
      await p.goto(base + path, { waitUntil: 'domcontentloaded' });
      await p.waitForFunction(() => location.pathname.startsWith('/verify-phone'), { timeout: 10000 });
    }
    t.ok((await text(p)).includes('Verify your mobile number'), 'explains the step');
    t.ok(/never shown to other members/i.test(await text(p)), 'says the number stays private');
  }, [p]);

  await t.test('the number must be a valid Indian mobile; the button stays off until it is', async () => {
    await hydrated(p);
    await fill(p, 'input[type=tel]', '12345');
    t.ok(await p.$eval('button[type=submit]', (b) => b.disabled), 'disabled for 5 digits');
    await fill(p, 'input[type=tel]', '5123456789');
    t.ok(/does not look like an Indian mobile/i.test(await text(p)), 'explains a number that cannot be Indian');
    t.ok(await p.$eval('button[type=submit]', (b) => b.disabled), 'disabled for a number starting with 5');
  }, [p]);

  await t.test('a number already on another account is refused', async () => {
    const taken = sql(`select substr(phone, 3) from public.users where email = 'karan@relok.test'`);
    await fill(p, 'input[type=tel]', taken);
    await click(p, 'Send code', 'button');
    await waitText(p, 'already linked to another Relok account');
  }, [p]);

  await t.test('a wrong code is refused; the right code verifies the number and opens the app', async () => {
    await fill(p, 'input[type=tel]', `+91 ${number.slice(0, 5)} ${number.slice(5)}`);
    await click(p, 'Send code', 'button');
    await p.waitForSelector('input[autocomplete=one-time-code]', { visible: true });
    t.ok(/Test mode/.test(await text(p)), 'test mode is announced (no SMS is sent)');
    t.ok(/Send again in \d+s/.test(await text(p)), 'resend waits a moment');
    await p.type('input[autocomplete=one-time-code]', '654321');
    await click(p, 'Verify and continue', 'button');
    await waitText(p, 'wrong or has expired');
    t.ok(where(p).startsWith('/verify-phone'), 'still on the step');
    await fill(p, 'input[autocomplete=one-time-code]', '123456');
    await click(p, 'Verify and continue', 'button');
    await p.waitForFunction(() => location.pathname === '/home', { timeout: 20000 });
    const row = (await db.from('users').select('phone, phone_verified_at').eq('id', uid).single()).data;
    t.eq(row.phone, `91${number}`, 'stored with the country code');
    t.ok(!!row.phone_verified_at, 'with the time it was verified');
    await p.goto(base + '/verify-phone', { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => location.pathname === '/home', { timeout: 10000 });
    t.ok(true, 'the step is skipped once done');
  }, [p]);

  await t.test('the number is private: other members cannot read it, and nobody can type one in without a code', async () => {
    const other = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false }, realtime: { transport: WebSocket } });
    await other.auth.signInWithPassword({ email: 'riya@relok.test', password: 'Riya@Demo2026' });
    t.eq(((await other.from('users').select('phone').eq('id', uid)).data ?? []).length, 0, 'another member reads nothing');
    const self = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false }, realtime: { transport: WebSocket } });
    await self.auth.signInWithPassword({ email, password });
    const r = await self.from('users').update({ phone: '919999999999' }).eq('id', uid);
    t.ok(r.error, 'typing a different number into your own row is refused', r.error?.message);
    t.eq((await db.from('users').select('phone').eq('id', uid).single()).data.phone, `91${number}`, 'number unchanged');
  });

  await t.test('profile: completion bar, verified number, and it rises as answers are added', async () => {
    await p.goto(base + '/profile', { waitUntil: 'domcontentloaded' });
    await waitText(p, 'complete');
    const pct = async () => Number(((await text(p)).match(/Your profile is (\d+)% complete/) || [])[1]);
    const before = await pct();
    t.ok(before >= 20 && before < 100, 'starts above 0 (number verified) and below 100', String(before));
    t.ok(/Verified/.test(await text(p)), 'shows the number as verified');
    t.ok((await text(p)).includes(`+91 ${number.slice(0, 5)} ${number.slice(5)}`), 'shows the number to its owner');
    await fillLabel(p, 'Occupation', 'E2E Analyst');
    await p.type('textarea', 'E2E bio: quiet, tidy, works in GIFT City.');
    await fillLabel(p, 'Where do you work or study?', 'GIFT City');
    await click(p, 'Early riser', 'button');
    await click(p, '2 Mostly quiet', 'button');
    await p.select('select:has(option[value="rarely"])', 'rarely');
    await p.select('select:has(option[value="yes"])', 'no');
    const after = await pct();
    t.ok(after > before, 'the bar moves while filling in, before saving', `${before} → ${after}`);
    await click(p, 'Save changes', 'button');
    await waitText(p, 'Saved. Match scores');
    const { data: pr } = await db.from('profiles').select('id').eq('user_id', uid).single();
    const { data: prefs } = await db.from('user_preferences').select('workplace, daily_routine, noise_tolerance, guest_policy, pets_allowed').eq('profile_id', pr.id).single();
    t.eq(prefs, { workplace: 'GIFT City', daily_routine: 'early', noise_tolerance: 2, guest_policy: 'rarely', pets_allowed: false }, 'every new answer is stored');
    await p.reload({ waitUntil: 'domcontentloaded' });
    await waitText(p, 'complete');
    t.eq(await pct(), after, 'the same percentage after a reload');
  }, [p]);

  await t.test('Explore shows the completion banner until the profile is complete', async () => {
    await p.goto(base + '/home', { waitUntil: 'domcontentloaded' });
    await waitText(p, 'complete');
    t.ok(/Your profile is \d+% complete · Next:/.test(await text(p)), 'banner with the next step');
    const karan = await as('karan');
    await karan.goto(base + '/home', { waitUntil: 'domcontentloaded' });
    await karan.waitForFunction(() => document.querySelectorAll('article').length > 0);
    t.ok(!/% complete · Next: verify your mobile/i.test(await text(karan)), 'a verified member is never asked to verify again');
    await karan.close();
  }, [p]);

  await t.test('another member sees the new answers on the person page, and "not shared" for the rest', async () => {
    const { data: pr } = await db.from('profiles').select('id').eq('user_id', uid).single();
    const k = await as('karan');
    await k.goto(`${base}/roommates/${pr.id}`, { waitUntil: 'domcontentloaded' });
    await waitText(k, 'Living preferences');
    const x = await text(k);
    t.ok(x.includes('GIFT City') && x.includes('Early riser') && x.includes('Mostly quiet') && x.includes('Guests rarely') && x.includes('Prefers no pets'), 'new answers shown');
    t.ok(/Smoking\s+Not shared/.test(x), 'unanswered questions say "Not shared"');
    t.ok(!x.includes(number), 'the mobile number is never shown');
    await k.close();
  });

  await t.test('person cards never invent habits for people who did not answer', async () => {
    const k = await as('karan');
    await k.goto(`${base}/home?tab=people&city=Gandhinagar`, { waitUntil: 'domcontentloaded' });
    await k.waitForFunction(() => document.querySelectorAll('a[href^="/roommates/"]').length > 0);
    await fill(k, 'input[placeholder^="Search by name"]', 'E2E Phone Person');
    await waitText(k, 'E2E Phone Person');
    const card = await k.$$eval('a[href^="/roommates/"]', (as) => as.find((a) => a.innerText.includes('E2E Phone Person'))?.innerText ?? '');
    t.ok(!/Non-smoker|Smoker|Vegetarian|tidy/i.test(card), 'no food, smoking or tidiness chips that were never answered', card.replace(/\n/g, ' | '));
    await k.close();
  });

  await t.test('match score uses the new answers: same workplace is a reason', async () => {
    const k = await as('aman'); // works at GIFT City, early riser, mostly quiet
    const { data: pr } = await db.from('profiles').select('id').eq('user_id', uid).single();
    await k.goto(`${base}/roommates/${pr.id}`, { waitUntil: 'domcontentloaded' });
    await waitText(k, 'Living preferences');
    const x = await text(k);
    t.ok(/Work or study\s+100%/.test(x), 'working at the same place counts', x.match(/How well you match[\s\S]{0,400}/)?.[0]);
    t.ok(/Routine\s+100%/.test(x) && /Noise\s+100%/.test(x), 'routine and noise are compared');
    await k.close();
  });

  await t.test('change number: the old one stays until the new one is verified', async () => {
    await p.goto(base + '/profile', { waitUntil: 'domcontentloaded' });
    await waitText(p, 'Change number');
    await click(p, 'Change number', 'a');
    await p.waitForFunction(() => location.pathname.startsWith('/verify-phone'), { timeout: 10000 });
    await waitText(p, 'Change your mobile number');
    const newer = `71000${String(P).padStart(5, '0')}`;
    await verifyPhone(p, newer);
    await p.waitForFunction(() => location.pathname === '/profile', { timeout: 15000 });
    t.eq((await db.from('users').select('phone').eq('id', uid).single()).data.phone, `91${newer}`, 'new number stored');
  }, [p]);

  await p.close();
  await db.auth.admin.deleteUser(uid);
});

// A demo account seeded with a number goes straight in.
await suite('Mobile verification: seeded members', async (t) => {
  await t.test('a member with a verified number is never stopped', async () => {
    const k = await as('karan');
    await wait(500);
    t.ok(!where(k).startsWith('/verify-phone'), 'lands in the app', where(k));
    await k.close();
  });
});
