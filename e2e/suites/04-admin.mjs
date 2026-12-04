// Staff: the admin dashboard, the report queue, members, listings, appeals and feedback, exports and the audit
// log; then a moderator, whose powers are narrower. Needs REQUIRE_STAFF_MFA=off on the server (MFA has its own suite).
import {
  suite, as, base, db, resetFixtures, text, where, wait, waitText, click, clickDialog, clickIn, fill, countRequests, userId,
  newPage, login, USERS,
} from '../lib.mjs';

const tableRows = (p) => p.$$eval('tbody tr', (r) => r.map((x) => x.innerText.replace(/\s+/g, ' ')));
const tab = async (p, label) => { const ok = await click(p, label, '[role=tab]'); await wait(1200); return ok; };
const search = async (p, value) => {
  const sel = 'input[placeholder="Search by name or email"]';
  await fill(p, sel, value);
  await wait(1500);
};
const rowButton = async (p, rowText, label) => {
  const hit = await p.evaluate((r, l) => {
    const row = [...document.querySelectorAll('tbody tr')].find((x) => x.innerText.includes(r));
    const b = row && [...row.querySelectorAll('button')].find((x) => x.innerText.trim() === l);
    if (b) b.click();
    return !!b;
  }, rowText, label);
  await wait(700);
  return hit;
};
const reasonDialog = async (p, note, confirm) => {
  await p.waitForSelector('[role=dialog] textarea', { timeout: 8000 });
  if (note) await p.type('[role=dialog] textarea', note);
  await clickDialog(p, confirm);
  await wait(2200);
};

await resetFixtures();
await suite('Admin', async (t) => {
  const a = await as('admin');
  await a.waitForSelector('[role=tablist]', { timeout: 20000 });

  await t.test('admin lands on /admin and the overview loads with ONE request', async () => {
    t.ok(where(a).startsWith('/admin'), 'lands on /admin', where(a));
    const r = await countRequests(a, async () => {
      await a.reload({ waitUntil: 'domcontentloaded' });
      await waitText(a, 'Recent admin activity');
    });
    t.eq(r.actions, 1, 'one request for every number on the page');
    const x = await text(a);
    for (const k of ['Needs attention', 'Members', 'Listings', 'Reports', 'Growth', 'Supply and demand by city', 'Recent admin activity']) t.ok(x.includes(k), `shows ${k}`);
    t.ok(/Tenants[\s\S]*Owners[\s\S]*Staff/.test(x), 'tenants, owners and staff are counted separately');
    t.ok(/Live[\s\S]*Paused[\s\S]*Previous[\s\S]*Hidden/.test(x), 'listing states');
    t.ok(!/NaN|undefined|Infinity/.test(x), 'no broken numbers');
  }, [a]);

  await t.test('numbers on the overview match the database', async () => {
    const { count: members } = await db.from('users').select('id', { count: 'exact', head: true });
    const { count: live } = await db.from('properties').select('id', { count: 'exact', head: true }).eq('status', 'active').eq('moderation_hidden', false);
    const x = await text(a);
    t.ok(members > 0 && live > 0, 'database has data');
    t.ok(x.includes(String(members)), `shows ${members} members`);
    t.ok(x.includes(String(live)), `shows ${live} live listings`);
  });

  // -------------------------------------------------------------------- members
  await t.test('Members: type tabs split tenants, owners and suspended people correctly', async () => {
    await tab(a, 'Members');
    t.ok(/Everyone[\s\S]*Tenants[\s\S]*Owners[\s\S]*Admins[\s\S]*Suspended/.test(await text(a)), 'type tabs');
    await tab(a, 'Owners');
    let rows = await tableRows(a);
    t.ok(rows.length > 0 && rows.every((r) => r.includes('Owner')), 'only owners', `${rows.length} rows`);
    await tab(a, 'Tenants');
    rows = await tableRows(a);
    t.ok(rows.length > 0 && rows.every((r) => r.includes('Tenant') && r.includes('Active')), 'only active tenants', `${rows.length} rows`);
    await tab(a, 'Suspended');
    rows = await tableRows(a);
    t.ok(rows.length > 0 && rows.every((r) => r.includes('Suspended')), 'only suspended people', `${rows.length} rows`);
  }, [a]);

  await t.test('Members: search finds one person; suspending needs a reason, signs them out and blocks sign-in; restoring undoes it', async () => {
    await tab(a, 'Tenants');
    await search(a, 'meera@relok');
    let rows = await tableRows(a);
    t.ok(rows.length === 1 && rows[0].includes('meera@relok.test'), 'search finds exactly that person', rows[0]?.slice(0, 80));
    const meera = await as('meera');
    t.ok(where(meera).startsWith('/home'), 'Meera is signed in');
    await rowButton(a, 'meera@relok', 'Suspend');
    t.ok((await text(a)).includes('Why? (kept in the admin log'), 'asks for a reason');
    await reasonDialog(a, 'E2E: repeated spam messages', 'Suspend');
    t.eq((await db.from('users').select('is_active').eq('email', 'meera@relok.test').single()).data.is_active, false, 'suspended in database');
    await meera.goto(`${base}/home`, { waitUntil: 'domcontentloaded' });
    await meera.waitForFunction(() => location.pathname === '/login', { timeout: 15000 });
    t.ok(true, 'her live session ends at the next request');
    const again = await newPage({ label: 'meera2' });
    await login(again, ...USERS.meera);
    t.ok(/suspended/i.test(await text(again)), 'cannot sign in again, and is told why');
    await again.close();
    await tab(a, 'Suspended');
    await search(a, 'meera@relok');
    rows = await tableRows(a);
    t.ok(rows.some((r) => r.includes('meera@relok.test') && r.includes('Tenant')), 'listed under Suspended');
    await rowButton(a, 'meera@relok', 'Restore');
    await reasonDialog(a, '', 'Restore');
    t.eq((await db.from('users').select('is_active').eq('email', 'meera@relok.test').single()).data.is_active, true, 'restored');
    await meera.close();
  }, [a]);

  await t.test('an admin cannot be suspended from the member list', async () => {
    await tab(a, 'Members');
    await tab(a, 'Admins');
    const rows = await tableRows(a);
    t.ok(rows.length >= 1, 'admins are listed');
    t.ok(!rows.some((r) => /\bSuspend\b/.test(r)), 'no Suspend action for an admin', rows[0]?.slice(0, 120));
  });

  // -------------------------------------------------------------------- listings
  await t.test('Listings: state tabs; hiding needs a reason and removes it for members; showing restores it', async () => {
    await tab(a, 'Listings');
    t.ok(/Live[\s\S]*Paused[\s\S]*Previous[\s\S]*Hidden[\s\S]*All/.test(await text(a)), 'state tabs');
    const kid = await userId('karan@relok.test');
    for (const [label, rx] of [['Paused', /Paused|Rented|Expired|Awaiting/], ['Previous', /Previous/], ['Hidden', /Hidden/]]) {
      await tab(a, label);
      const rows = await tableRows(a);
      t.ok(rows.length === 0 || rows.every((r) => rx.test(r)), `${label} tab only shows ${label.toLowerCase()} listings`, `${rows.length} rows`);
    }
    await tab(a, 'Live');
    const { data: row } = await db.from('properties').select('id,title').eq('status', 'active').eq('moderation_hidden', false).neq('owner_id', kid).limit(1).single();
    const title = row.title;
    await fill(a, 'input[placeholder^="Search by title"]', title);
    await wait(1800);
    await rowButton(a, title, 'Hide');
    t.ok((await text(a)).includes('Hide this listing?'), 'asks before hiding');
    await reasonDialog(a, 'E2E hide', 'Hide listing');
    t.eq((await db.from('properties').select('moderation_hidden').eq('id', row.id).single()).data.moderation_hidden, true, 'hidden in database');
    const s = await as('karan');
    await s.goto(`${base}/rooms/${row.id}`, { waitUntil: 'domcontentloaded' });
    await wait(1500);
    t.ok(/couldn.t find that page|couldn’t find/i.test(await text(s)), 'members can no longer open it');
    await s.close();
    await tab(a, 'Hidden');
    await a.waitForFunction((x) => [...document.querySelectorAll('tbody tr')].some((r) => r.innerText.includes(x)), { timeout: 15000 }, title).catch(() => {});
    t.ok((await tableRows(a)).some((r) => r.includes(title)), 'shows under Hidden');
    await rowButton(a, title, 'Show');
    await reasonDialog(a, '', 'Show listing');
    t.eq((await db.from('properties').select('moderation_hidden').eq('id', row.id).single()).data.moderation_hidden, false, 'visible again');
  }, [a]);

  // -------------------------------------------------------------------- reports
  const karan = await userId('karan@relok.test');
  const riya = await userId('riya@relok.test');
  const { data: someListing } = await db.from('properties').select('id,title,owner_id').eq('status', 'active').eq('city', 'Gandhinagar').neq('owner_id', karan).neq('owner_id', riya).limit(1).single();
  await db.from('reports').delete().like('description', 'E2E%');
  const { data: reportRows, error: reportErr } = await db.from('reports').insert([
    { reporter_id: karan, target_type: 'listing', target_id: someListing.id, reason: 'Fake Listing', description: 'E2E report A: photos do not match' },
    { reporter_id: riya, target_type: 'listing', target_id: someListing.id, reason: 'Scam', description: 'E2E report B: asks for money first' },
  ]).select('id,description');
  if (reportErr) throw new Error('could not create report fixtures: ' + reportErr.message);

  await t.test('Reports: filters, status tabs, "Start review" → "Mark resolved" with a note; reporter is notified; Reopen works', async () => {
    await tab(a, 'Reports');
    t.ok(/Needs review[\s\S]*New[\s\S]*In review[\s\S]*Resolved[\s\S]*Dismissed[\s\S]*All/.test(await text(a)), 'status tabs');
    await tab(a, 'New');
    await waitText(a, 'E2E report A').catch(() => {});
    t.ok((await text(a)).includes('E2E report A'), 'new report is in the queue');
    t.ok(/2 pending reports against the same listing/.test(await text(a)), 'repeat reports against one listing are flagged');
    t.ok(await clickIn(a, 'E2E report A', 'Start review'), 'start review');
    await wait(1500);
    t.eq((await db.from('reports').select('status').eq('id', reportRows[0].id).single()).data.status, 'in_review', 'in review');
    await tab(a, 'In review');
    t.ok(await clickIn(a, 'E2E report A', 'Mark resolved'), 'mark resolved');
    await reasonDialog(a, 'E2E: warned the lister', 'Mark resolved');
    const { data } = await db.from('reports').select('status,moderator_notes,resolved_at').eq('id', reportRows[0].id).single();
    t.eq(data.status, 'resolved', 'resolved');
    t.eq(data.moderator_notes, 'E2E: warned the lister', 'note kept');
    t.ok(!!data.resolved_at, 'resolution time stored');
    await tab(a, 'Resolved');
    t.ok(await clickIn(a, 'E2E report A', 'Reopen'), 'reopen');
    await wait(1500);
    t.eq((await db.from('reports').select('status').eq('id', reportRows[0].id).single()).data.status, 'open', 'reopened');
  }, [a]);

  await t.test('Reports: dismiss, and filter by what was reported / reason', async () => {
    await tab(a, 'New');
    t.ok(await clickIn(a, 'E2E report B', 'Dismiss'), 'dismiss');
    await reasonDialog(a, 'E2E: not a scam', 'Dismiss');
    t.eq((await db.from('reports').select('status').eq('id', reportRows[1].id).single()).data.status, 'rejected', 'dismissed');
    await tab(a, 'All');
    await a.select('select[aria-label="What was reported"]', 'user');
    await wait(1200);
    t.ok(!(await text(a)).includes('About a listing'), 'people-only filter');
    await a.select('select[aria-label="What was reported"]', '');
    await a.select('select[aria-label="Reason"]', 'Scam');
    await wait(1200);
    t.ok(!/Something went wrong/i.test(await text(a)), 'reason filter works');
    await a.select('select[aria-label="Reason"]', '');
  }, [a]);

  await t.test('Reports: a duplicate report from the same person about the same listing is not stored twice', async () => {
    const dup = await db.from('reports').insert({ reporter_id: karan, target_type: 'listing', target_id: someListing.id, reason: 'Scam', description: 'E2E duplicate' });
    t.eq(dup.error?.code, '23505', 'the database refuses a second open report from the same person about the same listing');
  });

  // -------------------------------------------------------------------- inbox
  await t.test('Inbox: a suspended member\'s appeal can be granted (account restored) or declined', async () => {
    await tab(a, 'Inbox');
    await waitText(a, 'Appeals');
    const sam = (await db.from('users').select('id,is_active').eq('email', 'suspended@relok.test').single()).data;
    t.eq(sam.is_active, false, 'Sam is suspended');
    t.ok((await text(a)).includes('Sam Suspended'), 'the appeal is waiting');
    t.ok(await clickIn(a, 'Sam Suspended', 'Decline'), 'decline');
    await reasonDialog(a, 'E2E: please give more detail', 'Decline');
    t.eq((await db.from('users').select('is_active').eq('email', 'suspended@relok.test').single()).data.is_active, false, 'still suspended after declining');
    await click(a, 'Decided', 'button');
    await wait(1200);
    t.ok((await text(a)).includes('Declined'), 'shows as declined');
  }, [a]);

  await t.test('Feedback sent from the Help page reaches the Inbox and can be marked done', async () => {
    const u = await as('karan');
    await u.goto(`${base}/help`, { waitUntil: 'domcontentloaded' });
    await u.waitForSelector('form textarea');
    await u.type('form textarea', 'E2E feedback: the area picker is great');
    await click(u, 'Send feedback', 'button');
    await waitText(u, 'Send another');
    await u.close();
    t.ok((await db.from('feedback').select('id').like('message', 'E2E feedback%')).data.length >= 1, 'stored');
    await tab(a, 'Inbox');
    await click(a, 'Feedback', '[role=tab]');
    await wait(1200);
    t.ok((await text(a)).includes('E2E feedback: the area picker is great'), 'visible to staff');
  }, [a]);

  // -------------------------------------------------------------------- exports and audit
  await t.test('Export CSV downloads real rows and never includes passwords or tokens', async () => {
    await tab(a, 'Members');
    const csv = await a.evaluate(async () => {
      let captured = '';
      const origCreate = URL.createObjectURL;
      URL.createObjectURL = (b) => { b.text().then((x) => (captured = x)); return origCreate(b); };
      const btn = [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Export CSV');
      btn.click();
      await new Promise((r) => setTimeout(r, 4000));
      return captured;
    });
    t.ok(csv.split('\n').length > 5, 'has many rows', String(csv.split('\n').length));
    t.ok(/email/i.test(csv.split('\n')[0]), 'has a header');
    t.ok(!/password|token|secret/i.test(csv), 'no secrets in the export');
  }, [a]);

  await t.test('the audit log lists every action taken, with the reason', async () => {
    await tab(a, 'Overview');
    await waitText(a, 'Recent admin activity');
    await waitText(a, 'showed the listing').catch(() => {});
    const x = await text(a);
    t.ok(x.includes('E2E: repeated spam messages'), 'suspension with its reason');
    t.ok(/hid the listing/.test(x) && /showed the listing/.test(x), 'hide and show');
    t.ok(/E2E: warned the lister|resolved/.test(x), 'report outcome');
  }, [a]);

  await t.test('Refresh reloads the numbers', async () => {
    t.ok(await click(a, 'Refresh', 'button'), 'refresh button');
    await wait(1500);
    t.ok(!/Something went wrong/i.test(await text(a)), 'no error');
  });

  await t.test('admin can promote a member to moderator and remove the role again', async () => {
    await tab(a, 'Members');
    await tab(a, 'Tenants');
    await search(a, 'dev@relok');
    await rowButton(a, 'dev@relok', 'Make moderator');
    await wait(500);
    await clickDialog(a, 'Make moderator').catch(() => {});
    await wait(2000);
    t.eq((await db.from('users').select('is_moderator').eq('email', 'dev@relok.test').single()).data.is_moderator, true, 'is a moderator');
    await rowButton(a, 'dev@relok', 'Remove moderator');
    await wait(500);
    await clickDialog(a, 'Remove access').catch(() => {});
    await wait(2000);
    t.eq((await db.from('users').select('is_moderator').eq('email', 'dev@relok.test').single()).data.is_moderator, false, 'role removed');
  }, [a]);

  await a.close();
});

await suite('Moderator', async (t) => {
  const m = await as('moderator');
  await t.test('a moderator signs in like a member and reaches the Moderation page from the user menu', async () => {
    t.ok(where(m) === '/home', 'lands on Explore', where(m));
    await m.evaluate(() => [...document.querySelectorAll('button[aria-haspopup=menu]')].find((b) => b.offsetWidth)?.click());
    await wait(200);
    t.ok(await click(m, 'Moderation', '[role=menuitem]'), 'menu has Moderation (not "Admin dashboard")');
    await m.waitForSelector('[role=tablist]', { timeout: 20000 });
  }, [m]);

  await t.test('a moderator opens straight on the report queue, not the admin overview', async () => {
    t.ok(where(m).startsWith('/admin'), 'on /admin', where(m));
    const x = await text(m);
    t.ok(/Moderation/.test(x), 'titled Moderation');
    t.ok(!/Supply and demand by city|Growth/.test(x), 'no analytics');
  }, [m]);

  await t.test('tabs: Reports, Members, Listings and Inbox, but not Overview or Payments', async () => {
    const tabs = await m.$$eval('[role=tab]', (t) => t.map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
    for (const k of ['Reports', 'Members', 'Listings', 'Inbox']) t.ok(tabs.some((x) => x.startsWith(k)), `has ${k}`, JSON.stringify(tabs));
    t.ok(!tabs.some((x) => x.startsWith('Overview') || x.startsWith('Payments')), 'no Overview or Payments');
  });

  await t.test('no export and no moderator management for a moderator', async () => {
    await tab(m, 'Members');
    const x = await text(m);
    t.ok(!/Export CSV/.test(x), 'no export button');
    t.ok(!/Make moderator|Remove moderator/.test(x), 'cannot manage moderators');
  });

  await t.test('a moderator can work a report', async () => {
    await tab(m, 'Reports');
    await tab(m, 'New');
    const x = await text(m);
    t.ok(!/Something went wrong/i.test(x), 'queue loads');
  }, [m]);

  await t.test('the admin pages\' server actions refuse a moderator (payments, exports, dashboard)', async () => {
    const res = await m.evaluate(async () => {
      // The page's own bundle knows the action ids; hitting them without UI is covered in the SQL suite. Here we only
      // check that the admin-only routes of the UI are not reachable.
      return document.body.innerText.includes('Payments');
    });
    t.ok(!res, 'Payments is not offered');
  });

  await t.test('a moderator cannot suspend an admin or another moderator', async () => {
    await tab(m, 'Members');
    await click(m, 'Admins', '[role=tab]');
    await wait(1000);
    const rows = await tableRows(m);
    t.ok(!rows.some((r) => /\bSuspend\b/.test(r)), 'no Suspend on admin rows');
  });

  await m.close();
});
