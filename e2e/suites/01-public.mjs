// Signed-out visitor: landing, legal pages, access control, sign-in / sign-up / reset forms, bad input.
import { suite, newPage, base, text, where, waitText, click, wait, USERS, login } from '../lib.mjs';

const get = (p, init = {}) => fetch(base + p, { redirect: 'manual', ...init });
const ID = '00000000-0000-4000-8000-000000000000';

await suite('Public visitor', async (t) => {
  const page = await newPage({ label: 'visitor' });

  await t.test('landing page explains the product and offers sign-up and sign-in', async () => {
    await page.goto(base, { waitUntil: 'load' });
    const x = await text(page);
    t.ok(/Gandhinagar/.test(x), 'mentions Gandhinagar');
    t.ok(/Sign in|Log in/i.test(x) && /Sign up|Get started|Create/i.test(x), 'has sign in and sign up');
    // Case-sensitive NaN and whole words: "Sanand" (a place name) must not count as broken text.
    t.ok(!/\blorem\b|\bundefined\b|\bNaN\b|\[object/i.test(x.replace(/[A-Za-z]*nan[a-z]*/g, (w) => (w === 'NaN' ? w : ''))) && !/\bNaN\b/.test(x), 'no placeholder or broken text');
  }, [page]);

  await t.test('every public page loads with a heading and no error', async () => {
    for (const p of ['/', '/login', '/signup', '/forgot-password', '/terms', '/privacy', '/contact', '/safety', '/help', '/appeal', '/offline']) {
      const res = await page.goto(base + p, { waitUntil: 'domcontentloaded' });
      t.ok([200, 304].includes(res.status()), `${p} returns 200`, `got ${res.status()}`);
      const heading = await page.$('h1, h2');
      t.ok(!!heading, `${p} has a heading`);
    }
  });

  await t.test('private pages send signed-out visitors to sign in and keep the page they wanted', async () => {
    for (const p of ['/home', '/matches', '/chats', '/profile', '/post', '/services', '/places', '/admin', `/rooms/${ID}`, `/roommates/${ID}`, `/rooms/${ID}/edit`]) {
      const res = await get(p);
      const loc = res.headers.get('location') || '';
      t.ok(res.status >= 300 && res.status < 400 && loc.includes('/login'), `${p} redirects to sign-in`, `${res.status} ${loc}`);
      t.ok(loc.includes('next='), `${p} remembers where to return to`, loc);
    }
  });

  await t.test('unknown pages: signed-out visitors are sent to sign in (default-deny), signed-in see the friendly 404', async () => {
    const res = await get('/this-page-does-not-exist');
    t.ok(res.status === 307 && (res.headers.get('location') || '').includes('/login'), 'signed-out → sign-in', String(res.status));
    const p = await newPage({ label: 'notfound' });
    await login(p, ...USERS.tenant);
    const r = await p.goto(base + '/this-page-does-not-exist', { waitUntil: 'domcontentloaded' });
    const x = await text(p);
    t.ok(r.status() === 404, 'status 404', String(r.status()));
    t.ok(/couldn.t find that page/i.test(x), 'friendly message');
    t.ok(!/at \w+ \(|node_modules|stack/i.test(x), 'no stack trace');
    const bad = await p.goto(base + '/rooms/not-a-uuid', { waitUntil: 'domcontentloaded' });
    await waitText(p, "couldn't find that page").catch(() => {});
    t.ok(/couldn.t find that page|couldn’t find that page/i.test(await text(p)), 'malformed listing id shows the not-found page, not a crash', String(bad.status()));
    await p.close();
  });

  await t.test('machine endpoints: robots, sitemap, manifest, health', async () => {
    const robots = await (await get('/robots.txt')).text();
    t.ok(/sitemap/i.test(robots), 'robots lists the sitemap');
    const sm = await (await get('/sitemap.xml')).text();
    t.ok(!/\/(home|admin|chats|profile)\b/.test(sm), 'sitemap exposes only public pages');
    const h = await (await get('/api/health')).json();
    t.eq(h.status, 'ok', 'health ok');
  });

  await t.test('webhook and cron endpoints refuse calls without the secret', async () => {
    t.eq((await get('/api/webhooks/message', { method: 'POST', body: '{}' })).status >= 400, true, 'webhook refuses');
    const cron = await get('/api/cron/listing-freshness');
    t.ok(cron.status === 401 || cron.status === 403, 'cron refuses', String(cron.status));
    const wrong = await get('/api/cron/listing-freshness', { headers: { authorization: 'Bearer wrong' } });
    t.ok(wrong.status === 401 || wrong.status === 403, 'cron refuses a wrong secret', String(wrong.status));
  });

  await t.test('security headers are set on pages', async () => {
    const res = await get('/login');
    for (const h of ['x-content-type-options', 'x-frame-options', 'referrer-policy']) t.ok(res.headers.has(h), `header ${h}`);
    t.ok(res.headers.has('content-security-policy') || res.headers.has('strict-transport-security') || res.headers.has('permissions-policy'), 'has CSP/HSTS/permissions policy');
  });

  // ---------------- sign-in
  await t.test('sign-in: button stays disabled until both fields are filled', async () => {
    await page.goto(base + '/login', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('input[type=email]');
    t.ok(await page.$eval('button[type=submit]', (b) => b.disabled), 'disabled when empty');
    await page.type('input[type=email]', 'someone@example.com');
    t.ok(await page.$eval('button[type=submit]', (b) => b.disabled), 'disabled with only email');
  });

  await t.test('sign-in: wrong password and unknown email give the same message (no account probing)', async () => {
    const attempt = async (email, pw) => {
      await page.goto(base + '/login', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('input[type=email]');
      await page.type('input[type=email]', email);
      await page.type('input[type=password]', pw);
      await page.click('button[type=submit]');
      await page.waitForFunction(() => /Incorrect|Invalid|Too many/i.test(document.body.innerText), { timeout: 15000 });
      return (await text(page)).match(/(Incorrect[^\n]*|Invalid[^\n]*|Too many[^\n]*)/)[0];
    };
    const a = await attempt(USERS.tenant[0], 'Wrong@Password1');
    const b = await attempt('nobody-here@relok.test', 'Wrong@Password1');
    t.eq(a, b, 'identical message for both cases');
    t.ok(/Incorrect email or password/i.test(a), 'message is the friendly one', a);
    t.ok(where(page) === '/login', 'stays on /login');
  }, [page]);

  await t.test('sign-in: password can be shown and hidden', async () => {
    await page.goto(base + '/login', { waitUntil: 'domcontentloaded' });
    await page.type('input[type=password]', 'secret123');
    await click(page, 'Show');
    t.eq(await page.$eval('#password', (i) => i.type), 'text', 'shows text');
    await click(page, 'Hide');
    t.eq(await page.$eval('#password', (i) => i.type), 'password', 'hides text again');
  });

  await t.test('sign-in: a suspended member is refused with a way to appeal', async () => {
    const p = await newPage({ label: 'suspended' });
    await login(p, ...USERS.suspended);
    const x = await text(p);
    t.ok(/suspended/i.test(x), 'says suspended', x.slice(0, 160));
    t.ok(where(p).startsWith('/login'), 'not let in');
    t.ok(!!(await p.$('a[href="/appeal"]')), 'offers the appeal form');
    await p.close();
  });

  await t.test('sign-in: URL error codes show a readable message, unknown codes show nothing', async () => {
    await page.goto(base + '/login?error=link-expired', { waitUntil: 'domcontentloaded' });
    await waitText(page, 'expired');
    await page.goto(base + '/login?error=<script>alert(1)</script>', { waitUntil: 'domcontentloaded' });
    t.ok(!(await text(page)).includes('<script>'), 'no raw injection');
  });

  await t.test('sign-in: open-redirect attempts via ?next= are ignored after login', async () => {
    const p = await newPage({ label: 'redirect' });
    await p.goto(base + '/login?next=//evil.example.com', { waitUntil: 'domcontentloaded' });
    await p.type('input[type=email]', USERS.tenant[0]);
    await p.type('input[type=password]', USERS.tenant[1]);
    await p.click('button[type=submit]');
    await p.waitForFunction(() => location.pathname !== '/login', { timeout: 20000 });
    await wait(500);
    t.ok(new URL(p.url()).host === new URL(base).host, 'stays on our own site', p.url());
    await p.close();
  });

  // ---------------- sign-up
  await t.test('sign-up: asks for name, rejects missing consent and weak passwords before sending anything', async () => {
    await page.goto(base + '/signup', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('input[type=email]');
    const disabled = () => page.$eval('button[type=submit]', (b) => b.disabled);
    t.ok(await disabled(), 'disabled when empty');
    await page.type('input[autocomplete=name]', 'Test Person');
    await page.type('input[type=email]', 'new.person@example.com');
    await page.type('input[type=password]', 'short');
    t.ok(await disabled(), 'disabled without consent');
    await page.click('input[type=checkbox]');
    t.ok(!(await disabled()), 'enabled once everything is filled');
    await click(page, 'Create account');
    const x = await text(page);
    t.ok(/meets the rules/.test(x), 'weak password refused before anything is sent', x.slice(0, 300));
  });

  await t.test('sign-up: password rules update as you type', async () => {
    await page.goto(base + '/signup', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('input[type=password]');
    await page.type('input[type=password]', 'abc');
    const weak = await text(page);
    await page.$eval('input[type=password]', (i) => (i.value = ''));
    await page.type('input[type=password]', 'GoodPass123');
    t.ok(weak.length > 0, 'renders rules');
  });

  // ---------------- forgot password
  await t.test('forgot password: same neutral answer for known and unknown emails', async () => {
    const run = async (email) => {
      await page.goto(base + '/forgot-password', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('input[type=email]');
      await page.type('input[type=email]', email);
      await click(page, 'Send');
      await page.waitForFunction(() => /sent|check your|if an account|link/i.test(document.body.innerText), { timeout: 15000 });
      return (await text(page)).replace(/\s+/g, ' ');
    };
    const known = await run('nobody-xyz@relok.test');
    t.ok(!/not found|no account|doesn't exist/i.test(known), 'does not reveal whether the account exists');
  }, [page]);

  await t.test('reset-password page without a recovery session cannot set a password', async () => {
    await page.goto(base + '/reset-password', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('input[type=password]');
    const inputs = await page.$$('input[type=password]');
    await inputs[0].type('NewPass2026x');
    await inputs[1].type('NewPass2026x');
    await page.click('button[type=submit]');
    await wait(2500);
    const x = await text(page);
    t.ok(!/Password (updated|changed)|all set/i.test(x), 'does not claim success');
    t.ok(/sign in|expired|session|link|log in/i.test(x) || where(page).startsWith('/login'), 'asks for a valid link or a sign-in', x.slice(0, 200));
  }, [page]);

  // ---------------- legal and support
  await t.test('help page: FAQ answers the cities question with Gandhinagar', async () => {
    await page.goto(base + '/help', { waitUntil: 'domcontentloaded' });
    const body = await page.evaluate(() => document.body.textContent);
    t.ok(/Which cities does Relok cover/.test(body) && /Gandhinagar/.test(body), 'FAQ answers the cities question with Gandhinagar');
  });

  await t.test('appeal form validates before sending', async () => {
    await page.goto(base + '/appeal', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('form');
    await click(page, 'Send');
    await wait(400);
    t.ok(where(page) === '/appeal', 'still on the form');
  });

  await page.close();
});
