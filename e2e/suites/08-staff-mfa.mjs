// Staff two-step verification (TOTP). This suite only runs against a server that ENFORCES it, so it is skipped
// unless MFA=1 is set (see e2e/README.md):
//
//   REQUIRE_STAFF_MFA=on PORT=3100 npm start            # a second server, MFA enforced
//   MFA=1 BASE=http://localhost:3100 ONLY=MFA npm run e2e
//
// It enrols a factor for the demo admin, tries to get around it with only the password, and removes the factor at the end.
import { createClient } from '@supabase/supabase-js';
import WebSocket from 'ws';
import { suite, base, newPage, login, where, waitText, click, wait, sql, USERS } from '../lib.mjs';
import { totp } from '../totp.mjs';

if (process.env.MFA === '1') {
  sql(`delete from private.app_settings where key='require_staff_mfa'`); // default = enforced
  const admin = USERS.admin;
  const factors = () => sql(`select count(*) from auth.mfa_factors where user_id=(select id from users where email='${admin[0]}')`);
  sql(`delete from auth.mfa_factors where user_id=(select id from users where email='${admin[0]}')`);
  const code = (p) => p.evaluate(() => document.querySelector('input[autocomplete=one-time-code]').focus());

  await suite('Staff MFA', async (t) => {
    const a = await newPage({ label: 'admin' });
    await login(a, ...admin);
    let secret;

    await t.test('with only a password, /admin redirects to the verification page', async () => {
      await a.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' });
      await a.waitForFunction(() => location.pathname.startsWith('/admin/mfa'), { timeout: 10000 });
      await waitText(a, 'Set up two-step verification');
      t.ok(!!(await a.$('img[alt^="QR code"]')), 'first visit shows a QR code');
    }, [a]);

    await t.test('the rest of the app still works with a password-only session', async () => {
      await a.goto(`${base}/home`, { waitUntil: 'domcontentloaded' });
      t.ok(where(a).startsWith('/home'), 'Explore opens');
    });

    await t.test('ATTACK: a stolen admin password does not unlock the admin database functions', async () => {
      const thief = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false }, realtime: { transport: WebSocket } });
      t.ok(!(await thief.auth.signInWithPassword({ email: admin[0], password: admin[1] })).error, 'the password itself signs in (one factor)');
      const dash = await thief.rpc('admin_dashboard');
      t.ok(dash.error && /Admin access required/.test(dash.error.message), 'admin_dashboard refused', dash.error?.message);
      const list = await thief.rpc('admin_list_users', {});
      t.ok(list.error && /Staff access required/.test(list.error.message), 'admin_list_users refused', list.error?.message);
      t.eq(((await thief.from('reports').select('id')).data ?? []).length, 0, 'report queue reads empty');
      t.eq(((await thief.from('users').select('id')).data ?? []).length, 1, 'only their own users row');
      t.eq(((await thief.from('admin_audit').select('id')).data ?? []).length, 0, 'audit log not readable');
    });

    await t.test('enrol: a wrong code is refused, the right code opens the dashboard', async () => {
      await a.goto(`${base}/admin/mfa`, { waitUntil: 'domcontentloaded' });
      await waitText(a, 'Set up two-step verification');
      await a.evaluate(() => document.querySelector('details summary')?.click());
      await wait(400);
      secret = await a.evaluate(() => document.querySelector('details code')?.innerText.trim());
      t.ok(!!secret && secret.length >= 16, 'a manual key is shown');
      await code(a);
      await a.keyboard.type('000000');
      await click(a, 'Turn on and continue', 'button');
      await waitText(a, 'That code did not work');
      await code(a);
      await a.keyboard.type(totp(secret));
      await click(a, 'Turn on and continue', 'button');
      await a.waitForFunction(() => location.pathname.startsWith('/admin') && !location.pathname.startsWith('/admin/mfa'), { timeout: 15000 });
      await a.waitForSelector('[role=tablist]', { timeout: 20000 });
      await waitText(a, 'Needs attention', 20000);
      t.ok(true, 'dashboard loads at the second level');
    }, [a]);

    await t.test('the real admin\'s enrolment does not help the thief; a valid code does help the real session', async () => {
      const thief = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false }, realtime: { transport: WebSocket } });
      await thief.auth.signInWithPassword({ email: admin[0], password: admin[1] });
      t.ok((await thief.rpc('admin_dashboard')).error, 'still refused without a code');
      const { data: fl } = await thief.auth.mfa.listFactors();
      const ch = await thief.auth.mfa.challengeAndVerify({ factorId: fl.totp[0].id, code: totp(secret) });
      const dash = await thief.rpc('admin_dashboard');
      t.ok(!ch.error && !dash.error, 'with a valid code the database accepts it', ch.error?.message || dash.error?.message);
    });

    await t.test('next sign-in: asks for the code (no QR), refuses a wrong one, accepts the right one', async () => {
      const b = await newPage({ label: 'admin2' });
      await login(b, ...admin);
      await b.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' });
      await b.waitForFunction(() => location.pathname.startsWith('/admin/mfa'), { timeout: 10000 });
      await waitText(b, 'Enter your code');
      await wait(800);
      t.ok(!(await b.$('img[alt^="QR code"]')) && !!(await b.$('input[autocomplete=one-time-code]')), 'no QR this time, just the code box');
      await code(b);
      await b.keyboard.type('123456');
      await click(b, 'Verify and continue', 'button');
      await wait(2500);
      t.ok(where(b).startsWith('/admin/mfa'), 'a wrong code does not open the area');
      await b.evaluate(() => { const i = document.querySelector('input[autocomplete=one-time-code]'); i.focus(); i.select(); });
      await b.keyboard.press('Backspace');
      await b.keyboard.type(totp(secret));
      await click(b, 'Verify and continue', 'button');
      await b.waitForFunction(() => location.pathname === '/admin', { timeout: 15000 });
      await b.goto(`${base}/admin/mfa`, { waitUntil: 'domcontentloaded' });
      await b.waitForFunction(() => location.pathname === '/admin', { timeout: 10000 });
      t.ok(true, 'an already verified admin is sent straight to the dashboard');
      await b.close();
    }, [a]);

    await a.close();
  });

  sql(`delete from auth.mfa_factors where user_id=(select id from users where email='${admin[0]}')`);
  sql(`insert into private.app_settings values ('require_staff_mfa','off') on conflict (key) do update set value='off'`);
  if (factors() !== '0') console.log('WARNING: could not remove the demo admin\'s MFA factor');
}
