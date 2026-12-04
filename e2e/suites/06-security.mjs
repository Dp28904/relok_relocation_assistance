// Attacks through the public API (anon key + a real signed-in session), bypassing the website entirely.
// Every attempt must fail or have no effect; after each one the database is checked, not just the response.
import { createClient } from '@supabase/supabase-js';
import WebSocket from 'ws';
import { suite, db, base, USERS, userId } from '../lib.mjs';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const client = () => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, realtime: { transport: WebSocket } });
async function session(role) {
  const c = client();
  const { error } = await c.auth.signInWithPassword({ email: USERS[role][0], password: USERS[role][1] });
  if (error) throw new Error(`cannot sign in ${role}: ${error.message}`);
  return c;
}
const count = async (q) => (await q).count ?? 0;
/** A real refusal: an error that is not just "no such function" (which would mean my call was malformed). */
const denied = (r) => !!r.error && !/Could not find the function|schema cache|does not exist/i.test(r.error.message);
const head = (c, table) => c.from(table).select('*', { count: 'exact', head: true });

await suite('Security: signed-out API access', async (t) => {
  const anon = client();

  await t.test('private tables return nothing to an anonymous client', async () => {
    for (const table of ['users', 'profiles', 'messages', 'conversations', 'conversation_participants', 'favorites', 'reports', 'blocks', 'user_preferences', 'property_residents', 'listing_payments', 'admin_audit', 'appeals', 'feedback', 'notification_settings', 'inquiries']) {
      const r = await head(anon, table);
      t.ok(r.error || r.count === 0, `${table} is closed to anonymous clients`, `count=${r.count}`);
    }
  });

  await t.test('listings are not readable without signing in', async () => {
    const r = await head(anon, 'properties');
    t.ok(r.error || r.count === 0, 'no listings for anonymous clients', `count=${r.count}`);
  });

  await t.test('internal and admin functions are not callable anonymously', async () => {
    for (const [fn, args] of [
      ['rate_limit_hit', { p_key: 'x', p_max: 1, p_window_seconds: 60 }],
      ['rate_limit_clear', { p_key: 'x' }],
      ['run_listing_freshness', {}],
      ['custom_access_token_hook', { event: {} }],
      ['admin_dashboard', {}],
      ['approve_payments_by_utr', { p_rows: [] }],
      ['start_listing_payment', { p_property_id: '00000000-0000-4000-8000-000000000000' }],
      ['create_property', { listing: {}, amenity_names: [] }],
      ['set_account_type', { p_type: 'admin' }],
    ]) {
      const r = await anon.rpc(fn, args);
      t.ok(denied(r), `rpc ${fn} refuses an anonymous caller`, r.error?.message ?? 'it ran');
    }
  });

  await t.test('private schema is not exposed through the API', async () => {
    const r = await anon.schema('private').from('app_settings').select('*');
    t.ok(r.error || !r.data?.length, 'private.app_settings cannot be read', r.error?.message);
    const rl = await anon.schema('private').from('rate_limits').select('*');
    t.ok(rl.error || !rl.data?.length, 'private.rate_limits cannot be read', rl.error?.message);
  });

  await t.test('a server action cannot be invoked without a session (no data, no crash)', async () => {
    const res = await fetch(base + '/home', { method: 'POST', headers: { 'next-action': '00', 'content-type': 'text/plain;charset=UTF-8' }, body: '[]', redirect: 'manual' });
    t.ok(res.status >= 300, 'redirected or refused', String(res.status));
  });

  await t.test('storing a photo needs a session', async () => {
    const r = await anon.storage.from('property-images').upload(`00000000-0000-4000-8000-000000000000/x-${Date.now()}.jpg`, new Blob(['x'], { type: 'image/jpeg' }));
    t.ok(r.error, 'anonymous upload refused', r.error?.message);
  });
});

await suite('Security: a signed-in tenant', async (t) => {
  const c = await session('karan');
  const me = await userId('karan@relok.test');
  const riya = await userId('riya@relok.test');

  await t.test('can only read their own row of users; no other member\'s email or role', async () => {
    const { data } = await c.from('users').select('id,email,role');
    t.ok((data ?? []).every((r) => r.id === me), 'only their own users row', `rows: ${data?.length}`);
  });

  await t.test('cannot read other people\'s messages, conversations, favorites, blocks or reports', async () => {
    const { data: msgs } = await c.from('messages').select('id,conversation_id');
    const { data: mine } = await c.from('conversation_participants').select('conversation_id');
    const ids = new Set((mine ?? []).map((m) => m.conversation_id));
    t.ok((msgs ?? []).every((m) => ids.has(m.conversation_id)), 'only messages from their own conversations');
    const { data: favs } = await c.from('favorites').select('user_id');
    t.ok((favs ?? []).every((f) => f.user_id === me), 'only their own favourites');
    const { data: bl } = await c.from('blocks').select('blocker_id');
    t.ok((bl ?? []).every((b) => b.blocker_id === me), 'only blocks they made');
    t.eq(await count(head(c, 'reports').neq('reporter_id', me)), 0, 'reports filed by others are invisible (your own are visible to you)');
  });

  await t.test('staff-only data is closed: audit log, payments, appeals, feedback', async () => {
    for (const table of ['admin_audit', 'listing_payments', 'appeals', 'feedback']) t.eq(await count(head(c, table)), 0, `${table} is empty for a tenant`);
  });

  await t.test('cannot become admin or moderator, or reactivate themselves, by updating their own row', async () => {
    const before = (await db.from('users').select('role,is_active,is_moderator').eq('id', me).single()).data;
    for (const patch of [{ role: 'admin' }, { is_moderator: true }, { is_active: true }, { role: 'owner' }]) {
      await c.from('users').update(patch).eq('id', me);
    }
    const after = (await db.from('users').select('role,is_active,is_moderator').eq('id', me).single()).data;
    t.eq(after, before, 'role, active and moderator flags unchanged');
    const rpc = await c.rpc('set_account_type', { p_type: 'admin' });
    t.ok(denied(rpc), 'set_account_type refuses "admin"', rpc.error?.message);
    t.eq((await db.from('users').select('role').eq('id', me).single()).data.role, before.role, 'role still unchanged');
  });

  await t.test('cannot edit another member\'s profile or preferences', async () => {
    const before = (await db.from('profiles').select('full_name,bio').eq('user_id', riya).single()).data;
    const r = await c.from('profiles').update({ full_name: 'HACKED', bio: 'HACKED' }).eq('user_id', riya).select();
    t.ok(!r.data?.length, 'no rows updated');
    t.eq((await db.from('profiles').select('full_name,bio').eq('user_id', riya).single()).data, before, 'profile unchanged');
  });

  const other = (await db.from('properties').select('id,monthly_rent,title,owner_id').eq('status', 'active').neq('owner_id', me).limit(1).single()).data;

  await t.test('cannot edit, delete or hide another owner\'s listing', async () => {
    await c.from('properties').update({ monthly_rent: 1, title: 'HACKED', status: 'deleted' }).eq('id', other.id);
    await c.from('properties').delete().eq('id', other.id);
    await c.rpc('soft_delete_property', { prop_id: other.id });
    const after = (await db.from('properties').select('monthly_rent,title,status').eq('id', other.id).single()).data;
    t.eq(after, { monthly_rent: other.monthly_rent, title: other.title, status: 'active' }, 'listing unchanged');
  });

  await t.test('cannot create a listing in someone else\'s name', async () => {
    const r = await c.from('properties').insert({ owner_id: riya, title: 'E2E forged owner', description: 'x', monthly_rent: 1000, security_deposit: 0, property_type: 'Apartment', address: 'x', city: 'Gandhinagar', bedrooms: 1, bathrooms: 1, furnished: 'Full', available_from: '2026-12-10', gender_preference: 'Any', food_preference: 'Both' });
    t.ok(r.error, 'refused', r.error?.message);
    t.eq(await count(db.from('properties').select('*', { count: 'exact', head: true }).eq('title', 'E2E forged owner')), 0, 'nothing stored');
  });

  await t.test('cannot add or remove photos on another owner\'s listing', async () => {
    const before = await count(head(db, 'property_images').eq('property_id', other.id));
    const add = await c.rpc('add_property_images', { prop_id: other.id, items: [{ url: `${url}/storage/v1/object/public/property-images/${other.id}/evil.jpg`, category: 'x' }] });
    t.ok(denied(add), 'add refused', add.error?.message);
    const imgs = (await db.from('property_images').select('id').eq('property_id', other.id).limit(1)).data;
    if (imgs?.length) await c.from('property_images').delete().eq('id', imgs[0].id);
    t.eq(await count(head(db, 'property_images').eq('property_id', other.id)), before, 'photos unchanged');
    const up = await c.storage.from('property-images').upload(`${other.id}/e2e-${Date.now()}.jpg`, new Blob(['x'], { type: 'image/jpeg' }), { contentType: 'image/jpeg' });
    t.ok(up.error, 'cannot upload into another listing\'s folder', up.error?.message);
  });

  await t.test('cannot post a message into a conversation they are not part of', async () => {
    const { data: all } = await db.from('conversations').select('id');
    const { data: mine } = await c.from('conversation_participants').select('conversation_id');
    const mineIds = new Set((mine ?? []).map((m) => m.conversation_id));
    const foreign = (all ?? []).find((x) => !mineIds.has(x.id));
    t.ok(foreign, 'there is a conversation that is not theirs');
    const r = await c.from('messages').insert({ conversation_id: foreign.id, sender_id: me, content: 'E2E intrusion' });
    t.ok(r.error, 'refused', r.error?.message);
    t.eq(await count(db.from('messages').select('*', { count: 'exact', head: true }).eq('content', 'E2E intrusion')), 0, 'nothing stored');
  });

  await t.test('cannot post a message "from" another member in their own conversation', async () => {
    const { data: mine } = await c.from('conversation_participants').select('conversation_id').limit(1);
    if (!mine?.length) return;
    const r = await c.from('messages').insert({ conversation_id: mine[0].conversation_id, sender_id: riya, content: 'E2E spoof' });
    t.ok(r.error, 'spoofing the sender is refused', r.error?.message);
  });

  await t.test('admin and payment functions refuse a tenant', async () => {
    for (const [fn, args] of [
      ['admin_dashboard', {}],
      ['admin_list_users', { p_search: '', p_kind: 'all', p_limit: 10, p_offset: 0 }],
      ['approve_payments_by_utr', { p_rows: [{ utr: '123456789012', amount_paise: 4900 }] }],
      ['list_listing_payments', { p_status: 'submitted', p_limit: 10, p_offset: 0 }],
      ['rate_limit_hit', { p_key: 'login:email:victim@relok.test', p_max: 1, p_window_seconds: 600 }],
      ['rate_limit_clear', { p_key: `read:explore:${me}` }],
      ['run_listing_freshness', {}],
    ]) {
      const r = await c.rpc(fn, args);
      t.ok(denied(r), `${fn} refused`, r.error?.message ?? 'it ran');
    }
  });

  await t.test('private and hidden listings are invisible: paused, deleted and moderation-hidden ones never reach another member', async () => {
    const { data } = await c.from('properties').select('id,status,moderation_hidden,owner_id').neq('owner_id', me);
    t.ok((data ?? []).length > 5, 'can still browse listings');
    t.ok((data ?? []).every((p) => p.status === 'active' && p.moderation_hidden === false), 'only active, visible listings');
  });

  await t.test('cannot read another member\'s residents register (phone numbers, rent, notes)', async () => {
    const { data } = await c.from('property_residents').select('id,phone,monthly_rent,notes,property_id');
    const mine = new Set(((await c.from('properties').select('id').eq('owner_id', me)).data ?? []).map((p) => p.id));
    t.ok((data ?? []).every((r) => mine.has(r.property_id) || r.phone === null), 'only their own register, or rows without private fields', `rows: ${data?.length}`);
  });

  await t.test('cannot give themselves a paid listing: payment rows are not writable', async () => {
    const r = await c.from('listing_payments').insert({ owner_id: me, property_id: other.id, amount_paise: 4900, reference: 'RLK-HACK0001', status: 'approved' });
    t.ok(r.error, 'insert refused', r.error?.message);
  });

  await t.test('cannot start a payment for a listing they do not own', async () => {
    const r = await c.rpc('start_listing_payment', { p_property_id: other.id });
    t.ok(denied(r), 'refused', r.error?.message);
  });

  await t.test('suspended accounts are refused by the API as well as the website', async () => {
    const s = client();
    const { data, error } = await s.auth.signInWithPassword({ email: USERS.suspended[0], password: USERS.suspended[1] });
    if (data?.session) {
      const r = await s.from('properties').select('id').limit(1);
      t.ok(!r.data?.length, 'a suspended token reads nothing', `rows: ${r.data?.length}`);
    } else t.ok(true, 'sign-in refused at the source', error?.message);
  });
});

await suite('Security: abuse limits', async (t) => {
  await t.test('repeated wrong passwords are throttled for that account and the message stays the same', async () => {
    const { resetRateLimits } = await import('../lib.mjs');
    resetRateLimits();
    const results = [];
    // Drive the real login endpoint (server action) through the page so the same code path as a user is used.
    const { newPage, text } = await import('../lib.mjs');
    const p = await newPage({ label: 'bruteforce' });
    for (let i = 0; i < 8; i++) {
      await p.goto(base + '/login', { waitUntil: 'domcontentloaded' });
      await p.waitForSelector('input[type=email]');
      await p.type('input[type=email]', 'jignesh@relok.test');
      await p.type('input[type=password]', `Wrong@Pass${i}`);
      await p.click('button[type=submit]');
      await p.waitForFunction(() => /Incorrect|Too many|Invalid/i.test(document.body.innerText), { timeout: 15000 });
      results.push(((await text(p)).match(/(Incorrect[^\n]*|Too many[^\n]*)/) || [])[0]);
    }
    t.ok(results.slice(0, 3).every((r) => /Incorrect email or password/.test(r)), 'first attempts: generic message', JSON.stringify(results.slice(0, 3)));
    t.ok(results.some((r) => /Too many/.test(r)), 'later attempts are throttled', JSON.stringify(results));
    resetRateLimits();
    await p.close();
  });
});
