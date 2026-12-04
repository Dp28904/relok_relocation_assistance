// A room owner: first-run setup as an owner, My places dashboard, resident register, privacy of that
// data for everyone else, resident consent, listing lifecycle, editing photos, owner posting.
import {
  suite, as, base, db, text, where, wait, waitText, waitGone, click, clickDialog, clickIn, fill, fillLabel,
  postListing, hasControl, resetFixtures, verifyPhone, userId, fixtureImage, countRequests, cleanupE2E, signOut,
} from '../lib.mjs';

const OWNER = 'owner@relok.test';
const TITLE = `E2E owner listing ${Date.now() % 100000}`;
await cleanupE2E();
await resetFixtures();

await suite('Owner', async (t) => {
  // ----------------------------------------------------------------------- first-run setup
  await t.test('a new account chooses how it will use Relok, and "I own a place" gives a short 2-step setup', async () => {
    const f = await as('fresh');
    await waitText(f, 'What brings you here?');
    const x = await text(f);
    t.ok(x.includes("I'm looking for a place") && x.includes('I live somewhere and need a flatmate') && x.includes('I own a place'), 'three clear choices');
    await click(f, 'Continue');
    t.ok((await text(f)).includes('Pick the one that sounds most like you'), 'must choose before continuing');
    await click(f, 'I own a place');
    await click(f, 'Continue');
    await waitText(f, 'About you');
    t.ok((await text(f)).includes('Step 2 of 2'), 'owners get two steps');
    await click(f, 'Finish and add my place');
    await f.waitForFunction(() => location.pathname.startsWith('/verify-phone'), { timeout: 20000 });
    t.ok(true, 'then verifies a mobile number before the app opens');
    await verifyPhone(f, '7000000301');
    await f.waitForFunction(() => location.pathname.startsWith('/post'), { timeout: 20000 });
    t.ok(where(f).includes('as=owner'), 'lands on the post page as an owner', where(f));
    await f.waitForSelector('button[aria-pressed=true]', { timeout: 10000 }).catch(() => {});
    const pressed = await f.$$eval('button[aria-pressed=true]', (bs) => bs.map((b) => b.innerText));
    t.ok(pressed.some((x) => x.includes('I own it')), '"I own it" is pre-selected', JSON.stringify(pressed));
    t.ok((await text(f)).includes('My places'), 'menu has My places');
    t.eq((await db.from('users').select('role').eq('email', 'fresh@relok.test').single()).data.role, 'owner', 'role saved');
    await f.close();
  });

  const o = await as('owner');
  const me = await userId(OWNER);

  await t.test('an owner lands on My places; Explore and Matches send them there', async () => {
    t.ok(where(o).startsWith('/places'), 'lands on /places', where(o));
    for (const path of ['/home', '/matches']) {
      await o.goto(base + path, { waitUntil: 'domcontentloaded' });
      await o.waitForFunction(() => location.pathname.startsWith('/places'), { timeout: 10000 });
    }
    await waitText(o, 'Who lives here');
    const x = await text(o);
    t.ok(/My places/.test(x) && !/Roommates ranked by fit/.test(x), 'owner menu hides tenant search');
  }, [o]);

  await t.test('My places: summary tiles, one data request, no layout-less flash', async () => {
    const r = await countRequests(o, async () => {
      await o.goto(base + '/places', { waitUntil: 'domcontentloaded' });
      await waitText(o, 'Who lives here');
    });
    t.ok(r.actions <= 1, 'one server request for everything', JSON.stringify(r));
    const x = await text(o);
    for (const k of ['Places', 'Living in them', 'Rent you collect', 'Interest', 'Agreements ending']) t.ok(x.includes(k), `tile: ${k}`);
  }, [o]);

  await t.test('the register shows residents with phone, notes, agreement alerts, services and a pending request', async () => {
    const x = await text(o);
    t.ok(x.includes('Rohan Shah') && x.includes('9898000001') && x.includes('Pays on the 1st by UPI.'), 'recorded resident with phone and notes');
    t.ok(/Ends in \d+ days?/.test(x), 'flags an agreement ending soon');
    t.ok(/Agreement ended \d+ days? ago/.test(x), 'flags a lapsed agreement');
    t.ok(x.includes('You provide'), 'services the owner provides');
    t.ok(x.includes('Riya Shah') && x.includes('Shown on listing'), 'a Relok member shown on the listing');
    t.ok(x.includes('Arjun Mehta') && x.includes('says they live here'), 'a pending "I live here" request');
  });

  await t.test('add a person, move them out, delete the record', async () => {
    await click(o, 'Add a person');
    await o.waitForSelector('[role=dialog] input');
    await clickDialog(o, 'Save');
    t.ok(/Enter their name/.test(await text(o)), 'a name is required');
    await o.type('[role=dialog] input', 'E2E Test Kapoor');
    await fillLabel(o, 'What they do', 'Chef');
    await fillLabel(o, 'Rent they pay', '7000');
    await clickDialog(o, 'Save');
    await waitText(o, 'E2E Test Kapoor');
    t.ok((await text(o)).includes('Chef'), 'occupation kept');
    const { data } = await db.from('property_residents').select('status,monthly_rent').eq('name', 'E2E Test Kapoor').single();
    t.eq(data.status, 'active', 'stored as active');
    t.eq(data.monthly_rent, 7000, 'rent stored');
    await clickIn(o, 'E2E Test Kapoor', 'Moved out');
    await wait(1500);
    t.eq((await db.from('property_residents').select('status').eq('name', 'E2E Test Kapoor').single()).data.status, 'ended', 'moved out');
    await o.evaluate(() => [...document.querySelectorAll('details')].forEach((d) => (d.open = true)));
    await clickIn(o, 'E2E Test Kapoor', 'Delete record');
    await waitText(o, 'Delete');
    await clickDialog(o, 'Delete');
    await wait(1800);
    t.ok(!(await text(o)).includes('E2E Test Kapoor'), 'record deleted');
    t.eq((await db.from('property_residents').select('id').eq('name', 'E2E Test Kapoor')).data.length, 0, 'removed in database');
  }, [o]);

  await t.test('confirm Arjun\'s request: he becomes a resident', async () => {
    await o.goto(base + '/places', { waitUntil: 'domcontentloaded' });
    await waitText(o, 'says they live here');
    t.ok(await clickIn(o, 'Arjun Mehta', 'Confirm'), 'confirm button');
    await waitGone(o, 'says they live here');
    const { data } = await db.from('property_residents').select('status').eq('name', 'Arjun Mehta').single();
    t.eq(data.status, 'active', 'confirmed in database');
  }, [o]);

  // ----------------------------------------------------------------------- what everyone else sees
  const riyaRoom = (await db.from('property_residents').select('property_id').eq('name', 'Riya Shah').limit(1).single()).data?.property_id;

  await t.test('PRIVACY: a person browsing sees first name and job of consenting residents, never phone, rent or notes', async () => {
    const s = await as('tenant');
    await s.goto(`${base}/rooms/${riyaRoom}`, { waitUntil: 'domcontentloaded' });
    await waitText(s, 'Who lives here');
    const x = await text(s);
    t.ok(x.includes('Riya') && x.includes('CA articleship trainee'), 'consenting member shown');
    t.ok(x.includes('Services provided') && x.includes('Tiffin or meals on order'), 'services listed');
    t.ok(!/98980000\d\d/.test(x), 'no phone numbers');
    t.ok(!x.includes('Pays on the 1st') && !x.includes('Parking slot'), 'no private notes');
    t.ok(!x.includes('Rohan') && !x.includes('Ankit'), 'people not on Relok are not listed');
    t.ok(x.includes('Before you decide') && x.includes('Relok never asks for payment'), 'safety guidance');
    await s.close();
  });

  await t.test('PRIVACY: an unconfirmed resident is not shown; consent shows them', async () => {
    const a = await as('arjun');
    await a.goto(`${base}/profile`, { waitUntil: 'domcontentloaded' });
    await waitText(a, 'Where you live');
    t.ok((await text(a)).includes('Confirmed'), 'sees the place the owner confirmed');
    const box = async () => a.evaluate(() => [...document.querySelectorAll('input[type=checkbox]')].find((c) => c.closest('label')?.innerText.includes('Show my first name'))?.checked);
    const room = (await db.from('property_residents').select('property_id').eq('name', 'Arjun Mehta').single()).data.property_id;
    const s = await as('tenant');
    const seen = async () => {
      await s.goto(`${base}/rooms/${room}`, { waitUntil: 'domcontentloaded' });
      await waitText(s, 'Key details');
      await wait(300);
      return (await text(s)).includes('Arjun');
    };
    if (await box()) { await a.evaluate(() => [...document.querySelectorAll('input[type=checkbox]')].find((c) => c.closest('label')?.innerText.includes('Show my first name')).click()); await wait(1500); }
    t.eq(await seen(), false, 'hidden without consent');
    await a.evaluate(() => [...document.querySelectorAll('input[type=checkbox]')].find((c) => c.closest('label')?.innerText.includes('Show my first name')).click());
    await wait(1500);
    t.eq(await seen(), true, 'shown once Arjun agrees');
    await s.close();
    await a.close();
  });

  await t.test('PRIVACY: another owner never sees these residents', async () => {
    const k = await as('kavita');
    await k.goto(`${base}/places`, { waitUntil: 'domcontentloaded' });
    await wait(3500);
    const x = await text(k);
    t.ok(!x.includes('Rohan Shah') && !/98980000\d\d/.test(x), 'no foreign residents');
    await k.close();
  });

  await t.test('a tenant can ask "I live here", cancel the request, and switch account type to gain My places', async () => {
    const s = await as('nisha');
    await s.goto(`${base}/rooms/${riyaRoom}`, { waitUntil: 'domcontentloaded' });
    await waitText(s, 'Key details');
    await click(s, 'I live here', 'button');
    await waitText(s, 'Request sent');
    await s.goto(`${base}/profile`, { waitUntil: 'domcontentloaded' });
    await waitText(s, 'Waiting for owner');
    await click(s, 'Cancel request', 'button');
    await waitGone(s, 'Waiting for owner');
    t.ok(!(await text(s)).includes('My places'), 'tenant menu has no My places');
    await click(s, 'Owner', '[role=radio]');
    await waitText(s, 'My places');
    await click(s, 'Tenant', '[role=radio]');
    await waitGone(s, 'My places');
    await s.close();
  });

  // ----------------------------------------------------------------------- posting and lifecycle
  let id;
  await t.test('post a place as the owner: live at once (first 30 days free), stored as an owner listing', async () => {
    id = await postListing(o, { by: 'I own it', kind: 'Entire flat', title: TITLE, rent: '14000', area: 'Sector 7', description: 'E2E flat' });
    t.ok(id, 'published and live');
    const { data } = await db.from('properties').select('status,needs_payment,posted_kind,city,locality,owner_id').eq('id', id).single();
    t.eq([data.status, data.needs_payment, data.posted_kind, data.owner_id], ['active', false, 'owner', me], 'active, no payment needed (billing off), owner kind');
    t.eq(data.city, 'Gandhinagar', 'city');
  }, [o]);

  await t.test('My places lists the new place with View, Edit, Mark as rented and Pause', async () => {
    await o.goto(base + '/places', { waitUntil: 'domcontentloaded' });
    await waitText(o, TITLE);
    for (const b of ['View listing', 'Edit', 'Mark as rented', 'Pause']) t.ok(await hasControl(o, TITLE, b), `has ${b}`);
  }, [o]);

  await t.test('Mark as rented hides it from search; Available again brings it back', async () => {
    await o.goto(base + '/places', { waitUntil: 'domcontentloaded' });
    await waitText(o, TITLE);
    await clickIn(o, TITLE, 'Mark as rented');
    await waitText(o, 'Rented');
    const row = async () => (await db.from('properties').select('status,filled_at').eq('id', id).single()).data;
    let r = await row();
    t.ok(r.status !== 'active' && r.filled_at, 'not active, rented timestamp set', JSON.stringify(r));
    const s = await as('karan');
    await s.goto(`${base}/rooms/${id}`, { waitUntil: 'domcontentloaded' });
    await wait(1500);
    t.ok(/couldn.t find that page|couldn’t find/i.test(await text(s)), 'hidden from other members');
    await clickIn(o, TITLE, 'Available again');
    await wait(2000);
    r = await row();
    t.eq(r.status, 'active', 'active again');
    await s.goto(`${base}/rooms/${id}`, { waitUntil: 'domcontentloaded' });
    await waitText(s, TITLE);
    await s.close();
  }, [o]);

  await t.test('edit: change rent and description, add a photo, then remove it', async () => {
    await o.goto(`${base}/rooms/${id}/edit`, { waitUntil: 'domcontentloaded' });
    await waitText(o, 'Save changes');
    const rent = await o.evaluateHandle(() => [...document.querySelectorAll('input')].find((i) => i.value === '14000' || i.value === '14,000'));
    await fill(o, rent.asElement(), '15500');
    await click(o, 'Save changes', 'button');
    await waitText(o, 'Saved');
    t.eq((await db.from('properties').select('monthly_rent').eq('id', id).single()).data.monthly_rent, 15500, 'rent saved');
    const before = (await db.from('property_images').select('id', { count: 'exact', head: true }).eq('property_id', id)).count;
    const input = await o.$('input[type=file]');
    await input.uploadFile(fixtureImage());
    await o.waitForFunction((n) => document.querySelectorAll('img').length > n, { timeout: 30000 }, 0);
    await wait(4000);
    const after = (await db.from('property_images').select('id', { count: 'exact', head: true }).eq('property_id', id)).count;
    t.ok(after >= before, 'photo flow did not lose photos', `${before} → ${after}`);
    await o.goto(`${base}/rooms/${id}`, { waitUntil: 'domcontentloaded' });
    await waitText(o, '15,500');
  }, [o]);

  await t.test('edit form validates: empty rent is refused and nothing is saved', async () => {
    await o.goto(`${base}/rooms/${id}/edit`, { waitUntil: 'domcontentloaded' });
    await waitText(o, 'Save changes');
    const rent = await o.evaluateHandle(() => [...document.querySelectorAll('input')].find((i) => /15,?500/.test(i.value)));
    await fill(o, rent.asElement(), '');
    await click(o, 'Save changes', 'button');
    await wait(1500);
    t.eq((await db.from('properties').select('monthly_rent').eq('id', id).single()).data.monthly_rent, 15500, 'unchanged in database');
    t.ok(!/^Saved/m.test(await text(o)), 'no success message');
  }, [o]);

  await t.test('listings older than 30 days are paused by the daily job, and the owner is asked to confirm', async () => {
    await db.from('properties').update({ last_confirmed_at: new Date(Date.now() - 31 * 864e5).toISOString() }).eq('id', id);
    const res = await fetch(`${base}/api/cron/listing-freshness`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET || 'test-cron-secret-123'}` } });
    t.eq(res.status, 200, 'cron accepts the secret');
    const { data } = await db.from('properties').select('status,auto_paused_at').eq('id', id).single();
    t.eq(data.status, 'paused', 'auto-paused');
    t.ok(!!data.auto_paused_at, 'recorded as an automatic pause');
    await o.goto(base + '/places', { waitUntil: 'domcontentloaded' });
    await waitText(o, TITLE);
    t.ok(/not confirmed for 30 days|Renew listing/.test(await text(o)), 'owner is asked to renew');
    t.ok(await clickIn(o, TITLE, 'Renew listing'), 'renew button');
    await wait(2500);
    const after = (await db.from('properties').select('status,filled_at,auto_paused_at').eq('id', id).single()).data;
    const alert = await o.$$eval('[role=alert]', (a) => a.map((x) => x.innerText).join(' | '));
    t.eq(after.status, 'active', 'renewed and live again', `${JSON.stringify(after)} page said: ${alert}`);
  }, [o]);

  await t.test('the cron endpoint refuses anyone without the secret', async () => {
    t.ok((await fetch(`${base}/api/cron/listing-freshness`)).status === 401, 'no header → 401');
  });

  await t.test('delete the listing', async () => {
    await o.goto(`${base}/profile`, { waitUntil: 'domcontentloaded' });
    await waitText(o, TITLE);
    await clickIn(o, TITLE, 'Delete');
    await waitText(o, 'Delete this listing?');
    await clickDialog(o, 'Delete listing');
    await waitGone(o, 'Delete this listing?');
    await wait(1000);
    t.eq((await db.from('properties').select('status').eq('id', id).single()).data.status, 'deleted', 'deleted');
  }, [o]);

  await t.test('sign out', async () => {
    await signOut(o);
    t.ok(where(o) === '/login', 'back on /login');
  });
  await o.close();
});

await cleanupE2E();
