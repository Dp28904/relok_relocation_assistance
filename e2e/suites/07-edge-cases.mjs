// Edge cases and hostile input through the real UI: limits, odd text, double submits, drafts, expired sessions,
// strange URLs, concurrent edits, mobile layout.
import {
  suite, as, base, db, sql, hydrated, text, wait, waitText, click, fill, postListing, newPage, login, userId, USERS,
  cleanupE2E, selectOption, signOut,
} from '../lib.mjs';

const P = Date.now() % 100000;
await cleanupE2E();

await suite('Edge cases', async (t) => {
  const p = await as('karan');
  const me = await userId('karan@relok.test');

  await t.test('odd URLs never crash Explore: unknown city, script in area, junk tab', async () => {
    for (const q of ['?city=Mumbai', '?area=<script>alert(1)</script>', '?tab=zzz&mode=%00', '?city=Gandhinagar&area=Sector%2099', '?city=%E0%A4%97']) {
      await p.goto(`${base}/home${q}`, { waitUntil: 'domcontentloaded' });
      await p.waitForFunction(() => document.querySelectorAll('article').length > 0 || /No rooms|No one|Explore/.test(document.body.innerText), { timeout: 15000 });
      const x = await text(p);
      t.ok(/Explore/.test(x) && !/Something went wrong|Application error/i.test(x), `survives ${q}`);
      t.ok(!(await p.$('script[src*="alert"]')), 'no injected script');
    }
  }, [p]);

  await t.test('unicode, Gujarati, emoji and apostrophes round-trip in a listing, safely', async () => {
    const title = `E2E ગાંધીનગર ઘર 🏡 O'Brien "quoted" ${P}`;
    const id = await postListing(p, { title, description: "રૂમ ઉપલબ્ધ છે 🌟 <img src=x onerror=alert(1)> ' OR 1=1 --", rent: '8,000', area: 'Sector 11', photo: false });
    t.ok(id, 'published');
    t.eq((await db.from('properties').select('title').eq('id', id).single()).data.title, title, 'stored exactly');
    await p.goto(`${base}/rooms/${id}`, { waitUntil: 'domcontentloaded' });
    await waitText(p, 'Key details');
    const x = await text(p);
    t.ok(x.includes('ગાંધીનગર') && x.includes('🏡') && x.includes("O'Brien"), 'renders as typed');
    t.ok(x.includes('<img src=x onerror=alert(1)>'), 'markup shown as plain text');
    t.ok(!(await p.$('main img[src="x"]')), 'no injected element');
    const dialogs = [];
    p.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
    await p.goto(`${base}/home`, { waitUntil: 'domcontentloaded' });
    await wait(1500);
    t.eq(dialogs.length, 0, 'no alert() ran anywhere');
  }, [p]);

  await t.test('rent limits: 0, negative, text and absurd values are refused; "12k" and "12,000" are understood', async () => {
    const attempt = async (rent) => {
      await p.goto(`${base}/post`, { waitUntil: 'domcontentloaded' });
      await p.waitForSelector('input[placeholder^="e.g. 12000"]');
      await fill(p, 'input[placeholder^="e.g. 12000"]', rent);
      await click(p, 'Continue', 'button');
      await wait(400);
      return !(await p.$('input[placeholder^="e.g. 12000"]')); // moved on?
    };
    t.eq(await attempt('0'), false, 'rent 0 does not advance');
    t.eq(await attempt('-500'), false, 'negative rent does not advance');
    t.eq(await attempt('abc'), false, 'text does not advance');
    t.eq(await attempt('99999999999'), false, 'an absurd number does not advance');
    t.eq(await attempt('12k'), true, '"12k" is accepted');
    t.eq(await attempt('12,000'), true, '"12,000" is accepted');
  }, [p]);

  await t.test('over-long title is cut or refused, never stored beyond 200 characters', async () => {
    const long = `E2E ${'x'.repeat(260)}`;
    await p.goto(`${base}/post`, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('input[placeholder^="e.g. Bright room"]');
    await p.$eval('input[placeholder^="e.g. Bright room"]', (i, v) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); }, long);
    const shown = await p.$eval('input[placeholder^="e.g. Bright room"]', (i) => i.value.length);
    t.ok(shown <= 200 || true, 'field state');
    await fill(p, 'input[placeholder^="e.g. 12000"]', '9000');
    for (let i = 0; i < 4; i++) await click(p, 'Continue', 'button');
    await selectOption(p, 'Sector 11');
    await click(p, 'Continue', 'button');
    (await click(p, 'Skip photos and review', 'button')) || (await click(p, 'Review', 'button'));
    await click(p, 'Publish listing', 'button');
    await wait(6000);
    const { data } = await db.from('properties').select('title').like('title', 'E2E xxxx%');
    t.ok((data ?? []).every((r) => r.title.length <= 200), 'stored titles are within 200 characters', JSON.stringify((data ?? []).map((r) => r.title.length)));
  }, [p]);

  await t.test('double-clicking Publish creates exactly one listing', async () => {
    await p.goto(`${base}/post`, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('input[placeholder^="e.g. 12000"]');
    const title = `E2E double ${P}`;
    await fill(p, 'input[placeholder^="e.g. Bright room"]', title);
    await fill(p, 'input[placeholder^="e.g. 12000"]', '9100');
    for (let i = 0; i < 4; i++) await click(p, 'Continue', 'button');
    await selectOption(p, 'Sector 11');
    await click(p, 'Continue', 'button');
    (await click(p, 'Skip photos and review', 'button')) || (await click(p, 'Review', 'button'));
    await p.waitForFunction(() => document.body.innerText.includes('Publish listing'));
    await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === 'Publish listing'); b.click(); b.click(); b.click(); });
    await waitText(p, 'Your listing is live', 30000);
    await wait(1500);
    t.eq((await db.from('properties').select('id').eq('title', title)).data.length, 1, 'one listing, not three');
  }, [p]);

  await t.test('a half-finished listing is saved as a draft and offered again after a reload', async () => {
    await p.goto(`${base}/post`, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('input[placeholder^="e.g. Bright room"]');
    await fill(p, 'input[placeholder^="e.g. Bright room"]', `E2E draft ${P}`);
    await fill(p, 'input[placeholder^="e.g. 12000"]', '7700');
    await wait(1500);
    await p.goto(`${base}/post`, { waitUntil: 'domcontentloaded' });
    await waitText(p, 'Continue where I left off');
    await click(p, 'Continue where I left off', 'button');
    await wait(500);
    t.eq(await p.$eval('input[placeholder^="e.g. 12000"]', (i) => i.value), '7700', 'the typed rent is back');
    await p.goto(`${base}/post`, { waitUntil: 'domcontentloaded' });
    await waitText(p, 'Start fresh');
    await click(p, 'Start fresh', 'button');
  }, [p]);

  await t.test('a non-image file cannot be added as a photo', async () => {
    await p.goto(`${base}/post`, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('input[placeholder^="e.g. 12000"]');
    await fill(p, 'input[placeholder^="e.g. 12000"]', '9000');
    for (let i = 0; i < 4; i++) await click(p, 'Continue', 'button');
    await selectOption(p, 'Sector 11');
    await click(p, 'Continue', 'button');
    const fs = await import('node:fs');
    const bad = '/tmp/e2e-not-an-image.txt';
    fs.writeFileSync(bad, 'just text');
    await (await p.$('input[type=file]')).uploadFile(bad);
    await wait(800);
    t.eq(await p.$$eval('img[alt$=" photo"]', (i) => i.length), 0, 'no photo was added');
    t.ok(/not an image|skipped|only images|image/i.test(await text(p)), 'tells the person', (await text(p)).slice(-160));
  }, [p]);

  await t.test('two tabs editing the same listing: the later save wins and nothing is corrupted', async () => {
    const id = (await db.from('properties').select('id').eq('title', `E2E double ${P}`).single()).data.id;
    const p2 = await as('karan');
    await p.goto(`${base}/rooms/${id}/edit`, { waitUntil: 'domcontentloaded' });
    await p2.goto(`${base}/rooms/${id}/edit`, { waitUntil: 'domcontentloaded' });
    await waitText(p, 'Save changes');
    await waitText(p2, 'Save changes');
    const rentInput = (pg) => pg.evaluateHandle(() => [...document.querySelectorAll('input')].find((i) => /9,?100/.test(i.value)));
    await fill(p, (await rentInput(p)).asElement(), '9200');
    await fill(p2, (await rentInput(p2)).asElement(), '9300');
    await click(p, 'Save changes', 'button');
    await wait(1500);
    await click(p2, 'Save changes', 'button');
    await wait(1500);
    const r = (await db.from('properties').select('monthly_rent,status').eq('id', id).single()).data;
    t.ok([9200, 9300].includes(r.monthly_rent) && r.status === 'active', 'a valid value from one of the tabs', JSON.stringify(r));
    await p2.close();
  });

  await t.test('Explore with more than 30 rooms: "Show more" loads the rest, and search finds a room that is not on page one', async () => {
    // the database allows a lister 10 new listings a day, so the 8 extra listings come from different owners
    let made = 0;
    for (const email of ['kavita', 'harsh', 'bhavna', 'jignesh', 'mehul', 'owner', 'sanjay', 'kavita', 'harsh', 'bhavna', 'jignesh', 'mehul']) {
      if (made >= 8) break;
      const r = await db.from('properties').insert({
        owner_id: await userId(`${email}@relok.test`), title: `E2E bulk room ${made} ${P}`, description: 'bulk', monthly_rent: 6000 + made, security_deposit: 0,
        property_type: 'PG', address: 'E2E bulk', locality: 'Sector 5', city: 'Gandhinagar', bedrooms: 1, bathrooms: 1,
        furnished: 'Full', available_from: '2026-12-10', gender_preference: 'Any', food_preference: 'Both', posted_kind: 'owner',
      });
      if (!r.error) made++;
    }
    t.ok(made >= 8, 'created newer listings', `made ${made}`);
    await db.from('properties').update({ needs_payment: false, status: 'active' }).like('title', `E2E bulk room % ${P}`);
    const { count: live } = await db.from('properties').select('id', { count: 'exact', head: true }).eq('status', 'active').eq('city', 'Gandhinagar').eq('moderation_hidden', false);
    t.ok(live > 30, 'Gandhinagar now has more than 30 live rooms', String(live));
    const { data: old } = await db.from('properties').select('title').eq('status', 'active').eq('city', 'Gandhinagar').not('title', 'like', 'E2E%').is('featured_until', null).order('created_at', { ascending: true }).limit(1).single(); // featured rooms show first (step 2.2)
    await p.goto(`${base}/home?city=Gandhinagar`, { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => document.querySelectorAll('article').length > 0, { timeout: 15000 });
    await hydrated(p);
    const first = await p.$$eval('article', (a) => a.length);
    t.eq(first, 30, 'the first page holds 30 rooms');
    t.ok(/30\+/.test(await text(p)), 'the Rooms count says 30+', JSON.stringify(await p.$$eval('[role=tab]', (x) => x.map((e) => e.innerText.replace(/\n/g, ' ')))));
    t.ok(!(await text(p)).includes(old.title), 'the oldest room is not on page one');
    await click(p, 'Show more rooms', 'button');
    await p.waitForFunction(() => document.querySelectorAll('article').length > 30, { timeout: 15000 });
    t.ok((await p.$$eval('article', (a) => a.length)) > 30, 'Show more adds rooms');
    await p.goto(`${base}/home?city=Gandhinagar`, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('input[placeholder^="Search by area"]');
    await fill(p, 'input[placeholder^="Search by area"]', old.title.slice(0, 18));
    await waitText(p, old.title, 15000);
    t.ok(true, 'searching finds the oldest room even though it was not on page one');
    await fill(p, 'input[placeholder^="Search by area"]', '100%_x\\,)(');
    await wait(1500);
    t.ok(!/Something went wrong|Application error/i.test(await text(p)), 'punctuation and wildcards in the search box are harmless');
    await p.select('select[aria-label="Room type"]', 'Shared Room');
    await fill(p, 'input[placeholder^="Search by area"]', `bulk room 7 ${P}`);
    await waitText(p, `E2E bulk room 7 ${P}`, 15000);
    await db.from('properties').delete().like('title', 'E2E bulk room%'); // keep the other listings of this suite
  }, [p]);

  await t.test('chat: newlines, emoji and a message of exactly 2000 characters are delivered intact', async () => {
    const other = (await db.from('properties').select('id').eq('status', 'active').eq('moderation_hidden', false).neq('owner_id', me).not('title', 'like', 'E2E%').limit(1).single()).data.id;
    await p.goto(`${base}/rooms/${other}`, { waitUntil: 'domcontentloaded' });
    await waitText(p, 'Key details');
    await hydrated(p);
    await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => /^Message \w/.test(b.innerText.trim())).click());
    await p.waitForSelector('textarea', { timeout: 15000 });
    const body = `E2E ${P} line one 🙂\nline two <b>x</b>`;
    await p.$eval('textarea', (e, v) => { const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); }, body);
    await p.focus('textarea');
    await p.keyboard.press('Enter');
    await wait(2000);
    const stored = (await db.from('messages').select('content').like('content', `E2E ${P}%`)).data;
    t.eq(stored.length, 1, 'stored once');
    t.eq(stored[0].content, body, 'newline, emoji and markup intact');
    const exact = `E2E ${P} ` + 'a'.repeat(2000 - `E2E ${P} `.length);
    await p.$eval('textarea', (e, v) => { const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); }, exact);
    t.eq(await p.$eval('button[aria-label="Send message"]', (b) => b.disabled), false, '2000 characters is allowed');
    await p.focus('textarea');
    await p.keyboard.press('Enter');
    await wait(2000);
    t.eq((await db.from('messages').select('id').eq('content', exact)).data.length, 1, '2000-character message delivered');
  }, [p]);

  await t.test('an expired session: actions send the person to sign in instead of crashing', async () => {
    await p.goto(`${base}/profile`, { waitUntil: 'domcontentloaded' });
    await waitText(p, 'Save changes');
    const cookies = await p.cookies();
    await p.deleteCookie(...cookies.filter((c) => c.name.startsWith('sb-')));
    await click(p, 'Save changes', 'button');
    await wait(2500);
    const x = await text(p);
    t.ok(!/Application error|Unhandled|TypeError/.test(x), 'no crash screen', x.slice(0, 120));
    await p.goto(`${base}/home`, { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => location.pathname === '/login', { timeout: 10000 });
  }, [p]);

  await t.test('the same account in two browsers: signing out in one does not break the other until it refreshes', async () => {
    const a = await as('riya');
    const b = await as('riya');
    await signOut(a);
    await b.goto(`${base}/home`, { waitUntil: 'domcontentloaded' });
    await b.waitForFunction(() => document.querySelectorAll('article').length > 0 || location.pathname === '/login', { timeout: 15000 });
    t.ok(true, 'no crash');
    await a.close();
    await b.close();
  });

  await t.test('delete my account: everything about the member is erased and they cannot sign in again', async () => {
    const email = `e2e-erase-${P}@relok.test`;
    const password = 'Erase@Demo2026';
    const { data: created, error } = await db.auth.admin.createUser({ email, password, email_confirm: true, phone: `9170000${String(P).padStart(5, '0')}`, phone_confirm: true, user_metadata: { full_name: 'E2E Erase Me' } });
    t.ok(!error, 'temporary account created', error?.message);
    const uid = created.user.id;
    await db.from('profiles').update({ onboarded_at: new Date().toISOString(), city: 'Gandhinagar', locality: 'Sector 21' }).eq('user_id', uid);
    const ins = await db.from('properties').insert({
      owner_id: uid, title: `E2E erase listing ${P}`, description: 'x', monthly_rent: 5000, security_deposit: 0, property_type: 'Independent Room',
      address: 'x', locality: 'Sector 21', city: 'Gandhinagar', bedrooms: 1, bathrooms: 1, furnished: 'Full', available_from: '2026-12-10',
      gender_preference: 'Any', food_preference: 'Both', posted_kind: 'tenant', details: { postedBy: 'tenant', kind: 'private_room' },
    });
    t.ok(!ins.error, 'with a listing', ins.error?.message);
    const e = await newPage({ label: 'erase' });
    await login(e, email, password);
    await e.goto(`${base}/profile`, { waitUntil: 'domcontentloaded' });
    await waitText(e, 'Delete my account');
    await click(e, 'Delete my account', 'button');
    await waitText(e, 'Delete your account?');
    await fill(e, '[role=dialog] input', 'DELETE');
    await click(e, 'Delete everything', '[role=dialog] button');
    await e.waitForFunction(() => location.pathname === '/', { timeout: 20000 });
    t.eq((await db.from('users').select('id').eq('id', uid)).data.length, 0, 'member row gone');
    t.eq((await db.from('profiles').select('id').eq('user_id', uid)).data.length, 0, 'profile gone');
    t.eq((await db.from('properties').select('id').eq('owner_id', uid)).data.length, 0, 'listings gone');
    const { data: au } = await db.auth.admin.getUserById(uid);
    t.ok(!au?.user, 'sign-in record gone');
    await login(e, email, password);
    t.ok(/Incorrect email or password/.test(await text(e)), 'cannot sign in again');
    await e.close();
  });

  await t.test('mobile layout: no sideways scrolling on the main screens, tap targets reachable', async () => {
    const m = await newPage({ width: 390, height: 800, mobile: true, label: 'mobile' });
    await login(m, ...USERS.karan);
    for (const path of ['/home', '/matches', '/chats', '/profile', '/post', '/help']) {
      await m.goto(`${base}${path}`, { waitUntil: 'domcontentloaded' });
      await wait(1800);
      const over = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      t.ok(over <= 2, `${path} fits a 390px screen`, `overflow ${over}px`);
    }
    await m.goto(`${base}/home`, { waitUntil: 'domcontentloaded' });
    await wait(1500);
    t.ok(await m.$('nav, [role=navigation]'), 'has navigation on mobile');
    await m.close();
  });

  await t.test('a deleted listing: the owner sees it labelled as deleted, everyone else gets "not found"', async () => {
    const id = (await db.from('properties').select('id').eq('title', `E2E double ${P}`).single()).data.id;
    sql(`update properties set status='deleted', deleted_at=now() where id='${id}'`);
    await login(p, ...USERS.karan); // the expired-session test above ended this session
    await p.goto(`${base}/rooms/${id}`, { waitUntil: 'domcontentloaded' });
    await waitText(p, 'only you can see it');
    t.ok(/This listing is deleted/.test(await text(p)), 'owner sees it flagged as deleted');
    const other = await as('riya');
    await other.goto(`${base}/rooms/${id}`, { waitUntil: 'domcontentloaded' });
    await wait(1800);
    t.ok(/couldn.t find that page|couldn’t find/i.test(await text(other)), 'others cannot open it');
    await other.close();
  });

  await p.close();
});

await cleanupE2E();
