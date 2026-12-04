// e2e/lib.mjs
// Small browser-test harness (puppeteer-core, no test framework).
//
//   suite('Name', async (t) => {
//     await t.test('does a thing', async () => { ... t.ok(cond, 'message') ... })
//   })
//
// - Every test is isolated: one failing or throwing test is recorded and the run continues.
// - A screenshot is saved to e2e/out/ for each failed test.
// - Console errors, uncaught page errors and 5xx responses seen while a page is open are
//   collected per suite and reported as warnings (they are bugs even when assertions pass).
// - `db` is a service-role Supabase client for checking and cleaning data directly.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';
import { createClient } from '@supabase/supabase-js';
import WebSocket from 'ws';

const here = path.dirname(fileURLToPath(import.meta.url));
export const OUT = path.join(here, 'out');
fs.mkdirSync(OUT, { recursive: true });

// .env.local holds the Supabase keys (the same ones the app uses).
const envFile = path.join(here, '..', '.env.local');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

export const base = (process.env.BASE || 'http://localhost:3000').replace(/\/$/, '');
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const CHROME = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find((p) => p && fs.existsSync(p));
if (!CHROME) throw new Error('Chrome not found. Set CHROME_PATH.');

export const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });

export const db =
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
    ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false }, realtime: { transport: WebSocket } })
    : null;

// -------------------------------------------------------------------------------------------
// Results
// -------------------------------------------------------------------------------------------
export const results = { passed: 0, failed: 0, warnings: [], failures: [], suites: [] };
const only = process.env.ONLY ? new RegExp(process.env.ONLY, 'i') : null;

let current = null; // suite being run

// Console noise that is not a bug in the app: blocked third-party images, dev-only hints, missing favicon.
const IGNORED_CONSOLE = /Failed to load resource|favicon|net::ERR|Download the React DevTools|Fast Refresh|\[Fast Refresh\]|ResizeObserver loop/i;

export function watch(page, label = 'page') {
  page.on('pageerror', (e) => current?.warn(`${label}: uncaught error: ${e.message.slice(0, 200)}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !IGNORED_CONSOLE.test(m.text())) current?.warn(`${label}: console.error: ${m.text().slice(0, 200)}`);
  });
  page.on('response', (r) => {
    const s = r.status();
    const u = r.url();
    if (s >= 500 && u.startsWith(base)) current?.warn(`${label}: HTTP ${s} ${r.request().method()} ${u.replace(base, '').slice(0, 120)}`);
  });
}

/**
 * Clears the abuse limiter (sign-in attempts, password changes, reads) so repeated runs and the
 * many sign-ins a regression run makes do not trip it. Needs DATABASE_URL and psql; otherwise skipped.
 */
export function resetRateLimits() {
  if (!process.env.DATABASE_URL) return;
  try {
    execFileSync('psql', [process.env.DATABASE_URL, '-qAtc', 'delete from private.rate_limits'], { stdio: 'ignore' });
  } catch {
    /* psql missing: tests that depend on a clean limiter may report it */
  }
}

export async function suite(name, fn) {
  if (only && !only.test(name)) return;
  resetRateLimits();
  console.log(`\n=== ${name}`);
  const s = {
    name,
    start: Date.now(),
    pass: 0,
    fail: 0,
    warn(msg) {
      if (!results.warnings.includes(`[${name}] ${msg}`)) results.warnings.push(`[${name}] ${msg}`);
    },
  };
  current = s;
  const t = {
    ok(cond, msg, extra = '') {
      if (!cond) {
        const err = new Error(`${msg}${extra ? ' → ' + extra : ''}`);
        err.assertion = true;
        throw err;
      }
    },
    eq(actual, expected, msg) {
      t.ok(JSON.stringify(actual) === JSON.stringify(expected), msg, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    },
    /** @param {string} title @param {() => Promise<void>} body @param {import('puppeteer-core').Page[]} [pages] pages to screenshot on failure */
    async test(title, body, pages = []) {
      const t0 = Date.now();
      try {
        await body();
        s.pass++;
        results.passed++;
        console.log(`  PASS  ${title}  (${Date.now() - t0}ms)`);
      } catch (e) {
        s.fail++;
        results.failed++;
        const msg = e?.message?.split('\n')[0] ?? String(e);
        console.log(`  FAIL  ${title}\n        ${msg}${e?.assertion ? '' : '\n        ' + (e?.stack?.split('\n')[1] ?? '').trim()}`);
        results.failures.push(`[${name}] ${title}: ${msg}`);
        for (const [i, p] of pages.entries()) {
          const file = path.join(OUT, `${name}-${title}-${i}`.replace(/[^a-z0-9]+/gi, '_').slice(0, 120) + '.png');
          await p.screenshot({ path: file }).catch(() => {});
        }
      }
    },
  };
  try {
    await fn(t);
  } catch (e) {
    s.fail++;
    results.failed++;
    results.failures.push(`[${name}] suite crashed: ${e.message}`);
    console.log(`  CRASH  ${e.stack}`);
  }
  results.suites.push({ name, pass: s.pass, fail: s.fail, ms: Date.now() - s.start });
  current = null;
  await Promise.all(openContexts.splice(0).map((c) => c.close().catch(() => {})));
}

export async function finish() {
  console.log('\n──────────────────────────────────────────────');
  for (const s of results.suites) console.log(`${s.fail ? 'FAIL' : 'ok  '}  ${s.name.padEnd(34)} ${s.pass} passed${s.fail ? `, ${s.fail} failed` : ''}  ${(s.ms / 1000).toFixed(1)}s`);
  if (results.warnings.length) {
    console.log(`\n${results.warnings.length} warning(s) seen in the browser (errors the app logged even though assertions passed):`);
    for (const w of results.warnings) console.log('  - ' + w);
  }
  console.log(`\n${results.passed} passed, ${results.failed} failed`);
  if (results.failures.length) {
    console.log('\nFailures:');
    for (const f of results.failures) console.log('  ✗ ' + f);
  }
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(results, null, 2));
  await browser.close();
  process.exit(results.failed ? 1 : 0);
}

// -------------------------------------------------------------------------------------------
// Page helpers
// -------------------------------------------------------------------------------------------
/** Browser contexts opened by the running suite; closed when it ends so a long run does not exhaust Chrome. */
const openContexts = [];

export async function newPage({ width = 1300, height = 1000, mobile = false, label } = {}) {
  const ctx = await browser.createBrowserContext();
  openContexts.push(ctx);
  const page = await ctx.newPage();
  await page.setViewport({ width, height, isMobile: mobile, hasTouch: mobile });
  watch(page, label ?? 'page');
  return page;
}

/** True once React has attached to the page, so clicks and typing are handled (server-rendered content appears first). */
export const hydrated = (p, ms = 15000) =>
  p.waitForFunction(
    () =>
      // streamed (Suspense) content has been swapped in and is visible...
      !document.querySelector('div[hidden] article, template') &&
      // ...and React has attached to the page
      [...document.querySelectorAll('button, input, select, a')].some((e) => e.offsetParent && Object.keys(e).some((k) => k.startsWith('__reactFiber') || k.startsWith('__reactProps'))),
    { timeout: ms }
  );

export const text = (p) => p.evaluate(() => document.body.innerText);
export const where = (p) => {
  const u = new URL(p.url());
  return u.pathname + u.search;
};
export const waitText = (p, t, ms = 15000) => p.waitForFunction((x) => document.body.innerText.includes(x), { timeout: ms }, t);
export const waitGone = (p, t, ms = 15000) => p.waitForFunction((x) => !document.body.innerText.includes(x), { timeout: ms }, t);
export const waitPath = (p, pre, ms = 15000) => p.waitForFunction((x) => location.pathname.startsWith(x), { timeout: ms }, pre);
export const has = async (p, ...needles) => {
  const t = await text(p);
  return needles.every((n) => (n instanceof RegExp ? n.test(t) : t.includes(n)));
};

export async function login(page, email, password) {
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[type=email]');
  await page.type('input[type=email]', email);
  await page.type('input[type=password]', password);
  await page.click('button[type=submit]');
  // Wait for either leaving /login or an error message.
  await page.waitForFunction(() => location.pathname !== '/login' || /Invalid|suspended|Too many|wrong/i.test(document.body.innerText), { timeout: 20000 }).catch(() => {});
  await wait(300);
}

/** Click the first visible element whose text starts with `label`. Returns true if found. */
export async function click(p, label, sel = 'button, a, [role=tab], [role=radio], summary') {
  const hit = await p.evaluate(
    (l, s) => {
      const vis = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
      const el = [...document.querySelectorAll(s)].find((x) => vis(x) && (x.innerText || '').trim().replace(/\s+/g, ' ').startsWith(l));
      if (el) el.click();
      return !!el;
    },
    label,
    sel
  );
  await wait(250);
  return hit;
}

/** Click a button/link inside the card (<article>/<li>) that contains `scopeText`. */
export async function clickIn(p, scopeText, label) {
  const hit = await p.evaluate(
    (scope, l) => {
      const btn = (box) => [...box.querySelectorAll('button, a')].find((b) => b.innerText.trim().startsWith(l));
      // the smallest container that has both the text and the wanted control
      const boxes = [...document.querySelectorAll('article, li, section, div')].filter((x) => x.innerText.includes(scope) && btn(x));
      const box = boxes.sort((a, b) => a.innerText.length - b.innerText.length)[0];
      const el = box && btn(box);
      if (el) el.click();
      return !!el;
    },
    scopeText,
    label
  );
  await wait(400);
  return hit;
}

/** Does the card containing `scopeText` have a button/link starting with `label`? (does not click) */
export const hasControl = (p, scopeText, label) =>
  p.evaluate(
    (scope, l) => {
      const btn = (box) => [...box.querySelectorAll('button, a')].some((b) => b.innerText.trim().startsWith(l));
      return [...document.querySelectorAll('article, li, section, div')].some((x) => x.innerText.includes(scope) && btn(x));
    },
    scopeText,
    label
  );

/** Sign out through the user menu, as a person would. */
export async function signOut(p) {
  await p.evaluate(() => [...document.querySelectorAll('button[aria-haspopup=menu]')].find((b) => b.offsetWidth)?.click());
  await wait(200);
  await click(p, 'Sign out', '[role=menuitem]');
  await p.waitForFunction(() => location.pathname === '/login', { timeout: 15000 });
}

/** Is the named button inside the open dialog disabled? (null if there is no such button) */
export const dialogDisabled = (p, label) =>
  p.evaluate((l) => {
    const b = [...document.querySelectorAll('[role=dialog] button')].find((x) => x.innerText.trim().startsWith(l));
    return b ? b.disabled : null;
  }, label);

/** Click a button inside the dialog that is open. */
export const clickDialog = (p, label) => click(p, label, '[role=dialog] button, [role=dialog] a');

/** Replace the value of an input the way a person would (select all, type). */
export async function fill(p, selector, value) {
  const el = typeof selector === 'string' ? await p.waitForSelector(selector, { visible: true, timeout: 10000 }) : selector;
  await el.scrollIntoView?.();
  await el.click({ clickCount: 3 });
  await p.keyboard.press('Backspace');
  if (value !== '') await el.type(String(value));
}

/** Label text → the form control inside it. */
export const byLabel = (p, label) =>
  p.evaluateHandle((l) => {
    const lab = [...document.querySelectorAll('label')].find((x) => x.innerText.trim().replace(/\s+/g, ' ').startsWith(l));
    return lab?.querySelector('input, textarea, select') ?? (lab?.htmlFor ? document.getElementById(lab.htmlFor) : null);
  }, label);

export async function fillLabel(p, label, value) {
  const h = (await byLabel(p, label)).asElement();
  if (!h) throw new Error(`no field labelled "${label}"`);
  await fill(p, h, value);
}

/** Counts server-action POSTs and Supabase calls made by the browser during `fn`. */
export async function countRequests(p, fn) {
  let actions = 0;
  let direct = 0;
  const on = (r) => {
    if (r.method() === 'POST' && r.headers()['next-action']) actions++;
    else if (r.url().includes('.supabase.co') && !r.url().includes('/storage/v1/object/public') && !r.url().includes('/auth/v1/token')) direct++;
  };
  p.on('request', on);
  const t0 = Date.now();
  try {
    await fn();
  } finally {
    p.off('request', on);
  }
  return { actions, direct, ms: Date.now() - t0 };
}

// -------------------------------------------------------------------------------------------
// Demo accounts (scripts/seed-demo.sh)
// -------------------------------------------------------------------------------------------
export const USERS = {
  admin: ['admin@relok.test', 'Admin@Demo2026'],
  moderator: ['moderator@relok.test', 'Moderator@Demo2026'],
  tenant: ['tenant@relok.test', 'Tenant@Demo2026'], // Ahmedabad, Riya's friend
  karan: ['karan@relok.test', 'Karan@Demo2026'], // Gandhinagar tenant
  owner: ['owner@relok.test', 'Owner@Demo2026'],
  fresh: ['fresh@relok.test', 'Fresh@Demo2026'], // not onboarded
  suspended: ['suspended@relok.test', 'Suspended@Demo2026'],
  riya: ['riya@relok.test', 'Riya@Demo2026'],
  arjun: ['arjun@relok.test', 'Arjun@Demo2026'],
  kavita: ['kavita@relok.test', 'Kavita@Demo2026'],
  jignesh: ['jignesh@relok.test', 'Jignesh@Demo2026'],
  mehul: ['mehul@relok.test', 'Mehul@Demo2026'],
  nisha: ['nisha@relok.test', 'Nisha@Demo2026'],
  aman: ['aman@relok.test', 'Aman@Demo2026'],
  dev: ['dev@relok.test', 'Dev@Demo2026'],
  meera: ['meera@relok.test', 'Meera@Demo2026'],
  sanjay: ['sanjay@relok.test', 'Sanjay@Demo2026'],
};

export async function as(role, opts) {
  const page = await newPage({ label: role, ...opts });
  await login(page, ...USERS[role]);
  return page;
}

export async function userId(email) {
  const { data } = await db.from('users').select('id').eq('email', email).single();
  return data?.id;
}

// -------------------------------------------------------------------------------------------
// Fixtures and shared flows
// -------------------------------------------------------------------------------------------

/** Writes a small valid PNG (gradient) and returns its path. No image library needed. */
export function fixtureImage(name = 'room.png', w = 320, h = 240) {
  const file = path.join(OUT, name);
  if (fs.existsSync(file)) return file;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = (x * 255) / w;
      raw[o + 1] = (y * 255) / h;
      raw[o + 2] = 140;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
  return file;
}

/** Picks an option of the <select> that contains it, the way a person would (fires React's change event). */
export async function selectOption(p, optionValue) {
  const h = (await p.evaluateHandle((v) => document.querySelector(`select option[value="${v}"]`)?.closest('select') ?? null, optionValue)).asElement();
  if (!h) throw new Error(`no select with option "${optionValue}"`);
  await h.select(optionValue);
}

/**
 * Walks the post-a-room wizard. Returns the new listing id (read from the "View my listing" link) or null
 * when the listing is saved but waiting for payment.
 */
export async function postListing(p, o = {}) {
  const { by = 'I live here', kind = 'Private room', rent = '9000', title = '', area = 'Sector 21', address = 'E2E test address, near the market', photo = true, description = '', onReview = null } = o;
  await p.goto(`${base}/post`, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('input[placeholder^="e.g. 12000"]');
  await click(p, kind, 'button');
  if (by) await click(p, by, 'button');
  if (title) await fill(p, 'input[placeholder^="e.g. Bright room"]', title);
  await fill(p, 'input[placeholder^="e.g. 12000"]', rent);
  const next = () => click(p, 'Continue', 'button');
  await next(); // place
  await next(); // details
  if (description) await fill(p, 'textarea[placeholder^="The room, the building"]', description);
  await next(); // rules
  await next(); // location
  if (area) await selectOption(p, area);
  if (address) await fill(p, 'textarea[placeholder^="e.g. A-12/3"]', address);
  await next(); // photos
  if (photo) {
    const input = await p.$('input[type=file]');
    await input.uploadFile(fixtureImage());
    await p.waitForFunction(() => document.querySelectorAll('img[alt$=" photo"]').length > 0, { timeout: 10000 });
  }
  (await click(p, 'Skip photos and review', 'button')) || (await click(p, 'Review', 'button')); // photos → review
  if (onReview) {
    await p.waitForFunction(() => document.body.innerText.includes('Check and publish'), { timeout: 8000 });
    await onReview();
  }
  await click(p, 'Publish listing', 'button');
  await p.waitForFunction(() => /Your listing is live|nobody can see it until|could not be uploaded|could not be added/.test(document.body.innerText), { timeout: 60000 });
  const href = await p.$$eval('a', (as) => as.map((a) => a.getAttribute('href')).find((h) => /^\/rooms\/[0-9a-f-]{36}$/.test(h || '')) ?? null);
  return href ? href.split('/').pop() : null;
}

/** Removes everything earlier runs created (titles start with "E2E"), so reruns start clean. */
export async function cleanupE2E() {
  if (!db) return;
  // throwaway accounts some tests create (e2e-…@relok.test); deleting the sign-in removes everything of theirs
  if (process.env.DATABASE_URL) sql(`delete from auth.users where email like 'e2e-%@relok.test'`);
  await db.from('property_residents').delete().like('name', 'E2E%');
  await db.from('reports').delete().like('description', 'E2E%');
  await db.from('feedback').delete().like('message', 'E2E%');
  const { data } = await db.from('properties').select('id').like('title', 'E2E%');
  const ids = (data ?? []).map((r) => r.id);
  if (ids.length) {
    for (const id of ids) {
      const { data: files } = await db.storage.from('property-images').list(id);
      if (files?.length) await db.storage.from('property-images').remove(files.map((f) => `${id}/${f.name}`));
    }
    await db.from('properties').delete().in('id', ids);
  }
}

/** Runs one SQL statement as the database owner (needs DATABASE_URL and psql). Returns the first column of all rows. */
export function sql(statement) {
  return execFileSync('psql', [process.env.DATABASE_URL, '-qAtc', statement], { encoding: 'utf8' }).trim();
}

/** Text of the server's log, for checking that an email would have been sent (set SERVER_LOG to the file the server writes to). */
export const serverLog = () => (process.env.SERVER_LOG && fs.existsSync(process.env.SERVER_LOG) ? fs.readFileSync(process.env.SERVER_LOG, 'utf8') : null);

/** Puts the few accounts that tests change back to their seeded state (instead of re-seeding everything). */
export async function resetFixtures() {
  if (!db) return;
  const fresh = await userId('fresh@relok.test');
  await db.from('users').update({ role: 'tenant' }).eq('id', fresh);
  await db.from('profiles').update({ onboarded_at: null }).eq('user_id', fresh);
  await db.from('property_residents').update({ status: 'pending' }).eq('name', 'Arjun Mehta');
  await db.from('appeals').update({ status: 'open', decided_at: null, decided_by: null, decision_note: null }).eq('user_id', await userId('suspended@relok.test'));
  await db.from('users').update({ is_active: false }).eq('email', 'suspended@relok.test');
  for (const email of ['meera@relok.test', 'dev@relok.test']) {
    // a suspension also bans the account in Supabase Auth (lib/server/staff.ts): lift both
    await db.auth.admin.updateUserById(await userId(email), { ban_duration: 'none' });
    await db.from('users').update({ is_active: true }).eq('email', email);
  }
  if (process.env.DATABASE_URL) sql(`update auth.users set phone = null, phone_confirmed_at = null where email = 'fresh@relok.test'`);
}

/**
 * The "Verify your mobile number" step, with the server in PHONE_TEST_MODE (code 123456, no SMS).
 * `number` is 10 digits; use one no seeded account has.
 */
export async function verifyPhone(p, number) {
  await p.waitForSelector('input[type=tel]', { visible: true, timeout: 15000 });
  await fill(p, 'input[type=tel]', number);
  await click(p, 'Send code', 'button');
  await p.waitForSelector('input[autocomplete=one-time-code]', { visible: true, timeout: 15000 });
  await p.type('input[autocomplete=one-time-code]', '123456');
  await click(p, 'Verify and continue', 'button');
  await p.waitForFunction(() => !location.pathname.startsWith('/verify-phone'), { timeout: 20000 });
}
