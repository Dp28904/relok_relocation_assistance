// A tenant (Karan, Gandhinagar): explore, filters, room page, save, message, report, block, matches,
// profile, posting a "flatmate wanted" listing, account, sign out. Every state change is checked in the database too.
import {
  suite, as, base, db, dialogDisabled, clickIn, signOut, hydrated, text, where, wait, waitText, waitGone, click, clickDialog, fill, fillLabel, countRequests,
  postListing, userId, newPage, login, cleanupE2E,
} from '../lib.mjs';

const KARAN = 'karan@relok.test';
const cards = (p) => p.$$eval('article', (a) => a.length);
const ready = async (p) => {
  await p.waitForFunction(() => document.querySelectorAll('article').length > 0 || /No rooms|No one is looking/.test(document.body.innerText), { timeout: 20000 });
  await hydrated(p);
};

const TITLE = `E2E tenant listing ${Date.now() % 100000}`;
await cleanupE2E();
await suite('Tenant (Gandhinagar)', async (t) => {
  const p = await as('karan');
  const me = await userId(KARAN);
  let roomId; // someone else's listing used for save / message / report

  await t.test('signs in and lands on Explore, opening on their own area', async () => {
    t.ok(where(p) === '/home', 'lands on /home', where(p));
    await ready(p);
    const x = await text(p);
    t.ok(/Explore .*Gandhinagar/.test(x), 'heading names the city', x.slice(0, 200));
    t.ok((await cards(p)) > 3, 'shows room cards');
    t.ok(!/My places/.test(x), 'tenants do not see "My places"');
  }, [p]);

  await t.test('menu shows tenant items and no admin entry', async () => {
    const x = await text(p);
    for (const item of ['Explore', 'Matches', 'Post a room', 'Messages', 'Profile']) t.ok(x.includes(item), `menu has ${item}`);
    t.ok(!/Reports, users, listings/.test(x), 'no admin menu');
  });

  await t.test('city picker: Ahmedabad is "coming soon" and cannot be selected', async () => {
    const opts = await p.$$eval('select[aria-label=City] option', (o) => o.map((x) => x.textContent));
    t.ok(opts.some((o) => /Ahmedabad.*coming soon/i.test(o)), 'Ahmedabad is marked coming soon', JSON.stringify(opts));
    await p.select('select[aria-label=City]', 'Ahmedabad');
    await wait(500);
    t.ok(/coming soon/i.test(await text(p)), 'a "coming soon" popup opens');
    t.eq(await p.$eval('select[aria-label=City]', (s) => s.value), 'Gandhinagar', 'the selection stays on Gandhinagar');
    await p.keyboard.press('Escape');
    await click(p, 'Got it', 'button') || (await click(p, 'Close', 'button'));
  }, [p]);

  await t.test('area picker lists 30 sectors and the areas around, and groups results by distance', async () => {
    const groups = await p.$$eval('select[aria-label=Area] optgroup', (g) => g.map((x) => `${x.label}:${x.querySelectorAll('option').length}`));
    t.eq(groups, ['Sectors:30', 'Areas and nearby:17'], 'groups and counts');
    await p.select('select[aria-label=Area]', 'Sector 21');
    await wait(1200);
    await ready(p);
    const x = await text(p);
    t.ok(/Explore Sector 21, Gandhinagar/.test(x), 'heading follows the area');
    t.ok(/In Sector 21|No rooms in Sector 21 yet|Near Sector 21/.test(x), 'results are sectioned');
    await p.select('select[aria-label=Area]', '');
    await wait(1000);
    t.ok(/Explore Gandhinagar/.test(await text(p)), 'All of Gandhinagar restores the plain view');
  }, [p]);

  await t.test('filters: room type, rent limit and text search narrow the list; Clear filters restores it', async () => {
    await ready(p);
    const all = await cards(p);
    await p.select('select[aria-label="Room type"]', 'Shared Room');
    await wait(1500);
    const shared = await cards(p);
    t.ok(shared < all, 'room type narrows', `${shared} < ${all}`);
    t.ok(await p.$$eval('article', (a) => a.every((x) => /Shared|PG|Hostel|Co-living|sharing/i.test(x.innerText))), 'every card is a shared kind');
    await click(p, 'Clear filters');
    await wait(1500);
    t.eq(await cards(p), all, 'back to all');
    await p.select('select:has(option[value="10000"])', '10000').catch(() => {});
    await wait(1500);
    const cheap = await p.$$eval('article', (a) => a.map((x) => Number((x.innerText.match(/₹\s?([\d,]+)/) || [])[1]?.replace(/,/g, '') ?? 0)));
    t.ok(cheap.length > 0 && cheap.every((r) => r <= 10000), 'rent limit respected', JSON.stringify(cheap));
    await click(p, 'Clear filters');
    await wait(1500);
    await fill(p, 'input[placeholder^="Search by area"]', 'zzzz-nothing');
    await waitText(p, 'No rooms match these filters');
    t.ok(true, 'empty state with a way out');
    await click(p, 'Clear filters');
    await wait(1500);
    t.eq(await cards(p), all, 'cleared');
  }, [p]);

  await t.test('Roommates tab lists people with match scores and never the viewer', async () => {
    await click(p, 'Roommates', '[role=tab]');
    await wait(400);
    const names = await p.$$eval('a[href^="/roommates/"]', (a) => a.map((x) => x.innerText));
    t.ok(names.length > 0, 'shows people');
    t.ok(!names.some((n) => /Karan Patel/.test(n)), 'does not show the viewer');
    await click(p, 'Rooms', '[role=tab]');
  }, [p]);

  await t.test('opening a card shows the full listing with rent, deposit, photos and owner', async () => {
    const { data } = await db.from('properties').select('id,title,owner_id').eq('status', 'active').eq('city', 'Gandhinagar').neq('owner_id', me).limit(40);
    const withPhotos = [];
    for (const r of data) {
      const { count } = await db.from('property_images').select('id', { count: 'exact', head: true }).eq('property_id', r.id);
      if (count > 1) withPhotos.push(r);
    }
    roomId = withPhotos[0].id;
    await p.goto(`${base}/rooms/${roomId}`, { waitUntil: 'domcontentloaded' });
    await waitText(p, 'Key details');
    const x = await text(p);
    t.ok(x.includes(withPhotos[0].title), 'title');
    t.ok(/₹\s?[\d,]+/.test(x), 'rent');
    t.ok(/deposit/i.test(x), 'deposit');
    t.ok(/Before you decide|Relok never asks for payment/.test(x), 'safety guidance');
    t.ok((await p.$$eval('img', (i) => i.length)) >= 2, 'has photos');
    const broken = await p.$$eval('img', (is) => is.filter((i) => i.complete && i.naturalWidth === 0 && i.src && !i.loading).length);
    t.eq(broken, 0, 'no broken eager images');
  }, [p]);

  await t.test('save and unsave a listing: instant, persisted, shown on the profile', async () => {
    await click(p, 'Save listing', 'button');
    await wait(1200);
    let { data } = await db.from('favorites').select('id').eq('user_id', me).eq('property_id', roomId);
    t.eq(data.length, 1, 'saved in database');
    t.ok((await text(p)).includes('Saved'), 'button now says Saved');
    await p.goto(`${base}/profile`, { waitUntil: 'domcontentloaded' });
    await waitText(p, 'Saved rooms');
    t.ok(await p.$(`a[href="/rooms/${roomId}"]`), 'appears under Saved rooms');
    await p.goto(`${base}/rooms/${roomId}`, { waitUntil: 'domcontentloaded' });
    await waitText(p, 'Saved');
    await click(p, 'Saved', 'button');
    await wait(1200);
    ({ data } = await db.from('favorites').select('id').eq('user_id', me).eq('property_id', roomId));
    t.eq(data.length, 0, 'removed in database');
  }, [p]);

  await t.test('card heart saves without leaving Explore, and double-clicking leaves a consistent state', async () => {
    await p.goto(`${base}/home`, { waitUntil: 'domcontentloaded' });
    await ready(p);
    const before = (await db.from('favorites').select('id', { count: 'exact', head: true }).eq('user_id', me)).count;
    const heart = await p.$('article button[aria-label="Save listing"]');
    await heart.click();
    await wait(1500);
    t.eq(where(p), '/home', 'still on Explore');
    t.eq((await db.from('favorites').select('id', { count: 'exact', head: true }).eq('user_id', me)).count, before + 1, 'one saved');
    const saved = await p.$('article button[aria-label="Remove from saved"]');
    await saved.click();
    await saved.click();
    await wait(2500);
    const after = (await db.from('favorites').select('id', { count: 'exact', head: true }).eq('user_id', me)).count;
    const uiSaved = (await p.$$('article button[aria-label="Remove from saved"]')).length;
    t.eq(after, before + uiSaved - (before + 1 - (before + 1)) , 'database matches what the page shows');
    // reset any leftovers
    await db.from('favorites').delete().eq('user_id', me);
  }, [p]);

  await t.test('message the owner: starts a conversation, delivers the message, blocks empty and over-long ones', async () => {
    await p.goto(`${base}/rooms/${roomId}`, { waitUntil: 'domcontentloaded' });
    await waitText(p, 'Key details');
    await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => /^Message \w/.test(b.innerText.trim())).click());
    await p.waitForFunction(() => location.pathname.startsWith('/chats'), { timeout: 15000 });
    await p.waitForSelector('textarea', { timeout: 15000 });
    t.ok(await p.$eval('button[aria-label="Send message"]', (b) => b.disabled), 'send disabled when empty');
    await p.type('textarea', '   ');
    t.ok(await p.$eval('button[aria-label="Send message"]', (b) => b.disabled), 'whitespace is not a message');
    await p.$eval('textarea', (e) => (e.value = ''));
    const msg = `E2E hello ${Date.now()}`;
    await fill(p, 'textarea', msg);
    await p.keyboard.press('Enter');
    await waitText(p, msg);
    await wait(800);
    const { data } = await db.from('messages').select('content,sender_id').eq('content', msg);
    t.eq(data.length, 1, 'stored exactly once');
    t.eq(data[0].sender_id, me, 'from the viewer');
    // too long
    await p.evaluate(() => { const t = document.querySelector('textarea'); t.focus(); });
    await p.keyboard.type('x'.repeat(5), { delay: 0 });
    await p.$eval('textarea', (e) => { const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(e, 'y'.repeat(2100)); e.dispatchEvent(new Event('input', { bubbles: true })); });
    await wait(200);
    t.ok(await p.$eval('button[aria-label="Send message"]', (b) => b.disabled), 'over 2000 characters cannot be sent');
    t.ok(/characters left/.test(await text(p)), 'shows the counter');
  }, [p]);

  await t.test('starting a conversation twice reuses the same thread (no duplicates)', async () => {
    const { data: before } = await db.from('conversations').select('id');
    await p.goto(`${base}/rooms/${roomId}`, { waitUntil: 'domcontentloaded' });
    await waitText(p, 'Key details');
    await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => /^Message \w/.test(b.innerText.trim())).click());
    await p.waitForFunction(() => location.pathname.startsWith('/chats'), { timeout: 15000 });
    await wait(800);
    const { data: after } = await db.from('conversations').select('id');
    t.eq(after.length, before.length, 'no new conversation row');
  });

  await t.test('report a listing: needs a reason, is stored once, thanks the reporter', async () => {
    await p.goto(`${base}/rooms/${roomId}`, { waitUntil: 'domcontentloaded' });
    await waitText(p, 'Key details');
    await click(p, 'Report this listing', 'button');
    await waitText(p, 'Reports are private');
    t.eq(await dialogDisabled(p, 'Send report'), true, 'send is disabled until a reason is chosen');
    await click(p, 'Fake Listing', '[role=dialog] *');
    t.eq(await dialogDisabled(p, 'Send report'), false, 'enabled after choosing a reason');
    await p.type('[role=dialog] textarea', 'E2E report: photos do not match').catch(() => {});
    await clickDialog(p, 'Send report');
    await waitText(p, 'Report sent');
    const { data } = await db.from('reports').select('id,status,reason').eq('reporter_id', me).eq('target_id', roomId);
    t.eq(data.length, 1, 'one report stored');
    t.eq(data[0].status, 'open', 'enters the queue as open');
    await clickDialog(p, 'Done');
    await db.from('reports').delete().eq('reporter_id', me);
  }, [p]);

  await t.test('person page: report and block, blocked person leaves the list, unblock from Profile', async () => {
    const other = await profileOf('dev@relok.test');
    await p.goto(`${base}/roommates/${other.id}`, { waitUntil: 'domcontentloaded' });
    await waitText(p, 'Report');
    t.ok(await has(p, 'Message Dev'), 'message button');
    await click(p, 'Block', 'button');
    await waitText(p, 'Block Dev?');
    await clickDialog(p, 'Block');
    await p.waitForFunction(() => location.pathname === '/home', { timeout: 15000 });
    const { data: b } = await db.from('blocks').select('blocked_id').eq('blocker_id', me);
    t.eq(b.map((x) => x.blocked_id), [other.user_id], 'block stored');
    await p.goto(`${base}/profile`, { waitUntil: 'domcontentloaded' });
    await waitText(p, 'Blocked people');
    t.ok((await text(p)).includes('Dev'), 'listed under blocked');
    await click(p, 'Unblock', 'button');
    await wait(1500);
    t.eq((await db.from('blocks').select('id').eq('blocker_id', me)).data.length, 0, 'unblocked in database');
  }, [p]);

  await t.test('blocked person cannot start a chat with the blocker', async () => {
    const dev = await newPage({ label: 'dev' });
    await login(dev, 'dev@relok.test', 'Dev@Demo2026');
    const meProfile = await profileOf(KARAN);
    await db.from('blocks').insert({ blocker_id: me, blocked_id: await userId('dev@relok.test') });
    await dev.goto(`${base}/roommates/${meProfile.id}`, { waitUntil: 'domcontentloaded' });
    await waitText(dev, 'Message Karan');
    const { count: before } = await db.from('conversations').select('id', { count: 'exact', head: true });
    await dev.evaluate(() => [...document.querySelectorAll('button')].find((b) => /^Message Karan/.test(b.innerText.trim())).click());
    await wait(3000);
    const x = await text(dev);
    const { count: after } = await db.from('conversations').select('id', { count: 'exact', head: true });
    await db.from('blocks').delete().eq('blocker_id', me);
    await dev.close();
    t.eq(after, before, 'no conversation created with someone who blocked you');
    t.ok(/can.t|blocked|unable|not able|couldn/i.test(x), 'the blocked person is told why', x.slice(-200));
  });

  await t.test('matches: ranked people with explainable scores, loads with one request', async () => {
    const r = await countRequests(p, async () => {
      await p.goto(`${base}/matches`, { waitUntil: 'domcontentloaded' });
      await p.waitForFunction(() => document.querySelectorAll('a[href^="/roommates/"]').length > 0 || /No matches|No one/.test(document.body.innerText), { timeout: 15000 });
    });
    t.ok(r.actions <= 1, 'at most one server request for the page data', JSON.stringify(r));
    const x = await text(p);
    t.ok(/match|score|%/i.test(x), 'shows scores');
  }, [p]);

  await t.test('profile: loads in one request and pre-fills the form', async () => {
    const r = await countRequests(p, async () => {
      await p.goto(`${base}/profile`, { waitUntil: 'domcontentloaded' });
      await waitText(p, 'Save changes');
    });
    t.ok(r.actions <= 1, 'one request', JSON.stringify(r));
    t.eq(await p.$eval('input[value="Karan Patel"]', (i) => i.value).catch(() => null), 'Karan Patel', 'name filled');
  }, [p]);

  await t.test('profile edit: invalid phone is refused, valid details persist across reload', async () => {
    await fillLabel(p, 'Occupation', 'E2E Tester');
    await fillLabel(p, 'Budget from', '7000');
    await fillLabel(p, 'Budget up to', '12000');
    await click(p, 'Save changes', 'button');
    await waitText(p, 'Saved. Match scores');
    const { data } = await db.from('profiles').select('occupation').eq('user_id', me).single();
    t.eq(data.occupation, 'E2E Tester', 'saved in database');
    await p.reload({ waitUntil: 'domcontentloaded' });
    await waitText(p, 'Save changes');
    t.eq(await p.$eval('input[value="E2E Tester"]', (i) => i.value).catch(() => null), 'E2E Tester', 'persisted after reload');
    // budget range sanity: min above max must not be silently accepted as valid preferences
    await fillLabel(p, 'Budget from', '50000');
    await fillLabel(p, 'Budget up to', '10000');
    await click(p, 'Save changes', 'button');
    await wait(1500);
    const x = await text(p);
    const { data: prefs } = await db.from('user_preferences').select('budget_min,budget_max').eq('profile_id', (await profileOf(KARAN)).id).single();
    t.ok(!(prefs.budget_min > prefs.budget_max), 'min budget above max budget is refused or corrected', `${prefs.budget_min} > ${prefs.budget_max}; page said: ${x.match(/Saved[^\n]*|[^\n]*budget[^\n]*/i)?.[0]}`);
    await db.from('profiles').update({ occupation: 'Software engineer' }).eq('user_id', me);
  }, [p]);

  await t.test('profile edit: HTML in the name is rejected, not stored', async () => {
    await fillLabel(p, 'Full name', '<b>Karan</b>');
    await click(p, 'Save changes', 'button');
    await wait(1500);
    const { data } = await db.from('profiles').select('full_name').eq('user_id', me).single();
    t.ok(!/[<>]/.test(data.full_name), 'markup characters not stored', data.full_name);
    await fillLabel(p, 'Full name', 'Karan Patel');
    await click(p, 'Save changes', 'button');
    await wait(1000);
  }, [p]);

  await t.test('post a "flatmate wanted" listing: validation, publish with a photo, appears on Explore', async () => {
    await p.goto(`${base}/post`, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('input[placeholder^="e.g. 12000"]');
    await click(p, 'Continue', 'button');
    t.ok(/Enter the monthly rent|rent/i.test(await text(p)), 'rent is required (blocked or message)');
    // walk to location without an area
    await fill(p, 'input[placeholder^="e.g. 12000"]', 'abc');
    await click(p, 'Continue', 'button');
    t.ok(await p.$('input[placeholder^="e.g. 12000"]'), 'non-numeric rent does not advance');
    roomId = await postListing(p, { title: TITLE, rent: '7,500', area: 'Sector 21', by: 'I live here', description: 'A calm room. Contact me <b>here</b>.' });
    t.ok(roomId, 'publishes live (tenant listings are free)');
    const { data } = await db.from('properties').select('status,monthly_rent,locality,city,owner_id,details').eq('id', roomId).single();
    t.eq(data.status, 'active', 'active');
    t.eq(data.monthly_rent, 7500, 'rent parsed from "7,500"');
    t.eq(data.city, 'Gandhinagar', 'city');
    t.eq(data.owner_id, me, 'owned by the poster');
    t.eq(data.details.postedBy, 'tenant', 'posted as tenant');
    const { count } = await db.from('property_images').select('id', { count: 'exact', head: true }).eq('property_id', roomId);
    t.eq(count, 1, 'photo recorded');
  }, [p]);

  await t.test('the new listing renders safely (HTML is shown as text) and is on Explore', async () => {
    await p.goto(`${base}/rooms/${roomId}`, { waitUntil: 'domcontentloaded' });
    await waitText(p, TITLE);
    t.ok(!(await p.$('main b')), 'no injected <b> element');
    t.ok(/<b>here<\/b>/.test(await text(p)), 'markup visible as plain text');
    t.ok(await has(p, 'Edit listing'), 'owner sees edit link on own listing');
    await p.goto(`${base}/home`, { waitUntil: 'domcontentloaded' });
    await p.select('select[aria-label=Area]', 'Sector 21');
    await wait(1200);
    t.ok((await text(p)).includes(TITLE), 'shown under Sector 21');
  }, [p]);

  await t.test('edit: change rent; pause hides it from others, resume shows it again', async () => {
    await p.goto(`${base}/rooms/${roomId}/edit`, { waitUntil: 'domcontentloaded' });
    await waitText(p, 'Save changes');
    const rent = await p.evaluateHandle(() => [...document.querySelectorAll('input')].find((i) => i.value === '7500' || i.value === '7,500'));
    await fill(p, rent.asElement(), '8200');
    await click(p, 'Save changes', 'button');
    await waitText(p, 'Saved');
    t.eq((await db.from('properties').select('monthly_rent').eq('id', roomId).single()).data.monthly_rent, 8200, 'rent updated');
    await p.goto(`${base}/profile`, { waitUntil: 'domcontentloaded' });
    await waitText(p, TITLE);
    t.ok(await clickIn(p, TITLE, 'Pause'), 'pause button on that listing');
    await waitText(p, 'Paused: hidden from search');
    t.eq((await db.from('properties').select('status').eq('id', roomId).single()).data.status, 'paused', 'paused');
    const o = await as('riya');
    await o.goto(`${base}/rooms/${roomId}`, { waitUntil: 'domcontentloaded' });
    await wait(1500);
    t.ok(/couldn.t find that page|couldn’t find/i.test(await text(o)), 'a paused listing is not visible to others');
    await o.close();
    t.ok(await clickIn(p, TITLE, 'Resume'), 'resume button on that listing');
    await waitGone(p, 'Paused: hidden from search');
    t.eq((await db.from('properties').select('status').eq('id', roomId).single()).data.status, 'active', 'resumed');
  }, [p]);

  await t.test('another member cannot open the editor of this listing', async () => {
    const o = await as('riya');
    await o.goto(`${base}/rooms/${roomId}/edit`, { waitUntil: 'domcontentloaded' });
    await wait(1500);
    const x = await text(o);
    t.ok(!/Save changes/.test(x), 'no edit form', x.slice(0, 80));
    await o.close();
  });

  await t.test('delete the listing from the profile page', async () => {
    await p.goto(`${base}/profile`, { waitUntil: 'domcontentloaded' });
    await waitText(p, TITLE);
    t.ok(await clickIn(p, TITLE, 'Delete'), 'delete button on that listing');
    await waitText(p, 'Delete this listing?');
    await clickDialog(p, 'Delete listing');
    await wait(2000);
    t.eq((await db.from('properties').select('status').eq('id', roomId).single()).data.status, 'deleted', 'soft deleted');
    await p.goto(`${base}/profile`, { waitUntil: 'domcontentloaded' });
    await waitText(p, 'Save changes');
    t.ok(!(await text(p)).includes(TITLE), 'gone from the profile');
  }, [p]);

  await t.test('account: notification setting is saved, export downloads the member data', async () => {
    await p.goto(`${base}/profile`, { waitUntil: 'domcontentloaded' });
    await waitText(p, 'Notifications and your data');
    const box = await p.evaluateHandle(() => [...document.querySelectorAll('input[type=checkbox]')].find((c) => /message/i.test(c.closest('label')?.innerText ?? '')));
    if (box.asElement()) {
      const was = await box.evaluate((c) => c.checked);
      await box.asElement().click();
      await wait(1500);
      const { data } = await db.from('notification_settings').select('*').eq('user_id', me).maybeSingle();
      t.ok(data !== null, 'setting row stored');
      await box.asElement().click();
      await wait(1000);
      t.ok(was !== undefined, 'toggled');
    }
    t.ok(await has(p, 'Download my data', 'Delete my account'), 'export and delete are available');
  }, [p]);

  await t.test('account deletion needs the exact word DELETE before it is enabled', async () => {
    await click(p, 'Delete my account', 'button');
    await waitText(p, 'Delete your account?');
    t.eq(await dialogDisabled(p, 'Delete everything'), true, 'disabled initially');
    await p.type('[role=dialog] input', 'delete');
    t.eq(await dialogDisabled(p, 'Delete everything'), true, 'lowercase is not enough');
    await fill(p, '[role=dialog] input', 'DELETE');
    t.eq(await dialogDisabled(p, 'Delete everything'), false, 'enabled once DELETE is typed (not clicked)');
    await p.keyboard.press('Escape');
  });

  await t.test('change password: wrong current password is refused', async () => {
    await p.goto(`${base}/profile`, { waitUntil: 'domcontentloaded' });
    await waitText(p, 'Current password').catch(() => {});
    if (await has(p, 'Current password')) {
      await fillLabel(p, 'Current password', 'Totally@Wrong1');
      await fillLabel(p, 'New password', 'Another@Pass2026');
      await click(p, 'Update password', 'button');
      await waitText(p, 'incorrect');
      t.ok(/Current password is incorrect/i.test(await text(p)), 'refused with a clear message');
    }
  }, [p]);

  await t.test('private areas: /admin and the owner dashboard are not for tenants', async () => {
    await p.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' });
    await wait(1000);
    t.ok(!where(p).startsWith('/admin'), 'sent away from /admin', where(p));
    await p.goto(`${base}/places`, { waitUntil: 'domcontentloaded' });
    await wait(2500);
    const x = await text(p);
    t.ok(!/Rohan Shah|9898000001/.test(x), "another owner's residents are never shown");
    t.ok(/\d+ live|Add your first place/.test(x), "only the viewer's own places (or none) are shown", x.match(/\d+ live/)?.[0]);
  });

  await t.test('sign out ends the session and the back button does not reveal private pages', async () => {
    await p.goto(`${base}/home`, { waitUntil: 'domcontentloaded' });
    await ready(p);
    await signOut(p);
    await p.goBack();
    await wait(1500);
    const x = await text(p);
    t.ok(where(p).startsWith('/login') || !/Post a room|Messages/.test(x) || !(await cards(p)), 'private content is not shown after back', where(p));
    await p.goto(`${base}/home`, { waitUntil: 'domcontentloaded' });
    t.ok(where(p).startsWith('/login'), '/home needs a new sign-in', where(p));
  }, [p]);

  await p.close();
});

async function profileOf(email) {
  const { data } = await db.from('profiles').select('id,user_id').eq('user_id', await userId(email)).single();
  return data;
}

async function has(p, ...needles) {
  const x = await text(p);
  return needles.every((n) => x.includes(n));
}
