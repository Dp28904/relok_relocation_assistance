#!/usr/bin/env node
// Post-deploy smoke test. Hits the live site and checks the things that must be true
// the moment real users arrive. No dependencies.
//
//   npm run smoke                        # http://localhost:3000
//   npm run smoke -- https://relok.in    # your production URL
//
// Exit code 1 if any check fails.

const base = (process.argv[2] || process.env.SMOKE_URL || 'http://localhost:3000').replace(/\/$/, '');
let failed = 0;

const get = (path, init = {}) => fetch(base + path, { redirect: 'manual', ...init });

async function check(name, fn) {
  try {
    const problem = await fn();
    if (problem) throw new Error(problem);
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${name} → ${err.message}`);
  }
}

const status = (path, expected) => async () => {
  const res = await get(path);
  return expected.includes(res.status) ? null : `got ${res.status}, expected ${expected.join(' or ')}`;
};

console.log(`Smoke test against ${base}\n`);

await check('health endpoint reports ok', async () => {
  const res = await get('/api/health?deep=1');
  const body = await res.json().catch(() => ({}));
  return res.status === 200 && body.status === 'ok' ? null : `status ${res.status} ${JSON.stringify(body)}`;
});

for (const page of ['/', '/login', '/signup', '/terms', '/privacy', '/contact', '/safety', '/help', '/appeal', '/offline']) {
  await check(`public page ${page}`, status(page, [200]));
}

// Nothing inside the app may be readable without signing in.
const ID = '00000000-0000-4000-8000-000000000000';
for (const page of [
  '/home', '/matches', '/chats', '/profile', '/post', '/services', '/onboarding', '/admin', '/admin/mfa', '/places',
  `/rooms/${ID}`, `/rooms/${ID}/edit`, `/roommates/${ID}`,
]) {
  await check(`protected ${page} redirects to sign-in`, async () => {
    const res = await get(page);
    if (![307, 308].includes(res.status)) return `got ${res.status}`;
    return (res.headers.get('location') || '').includes('/login') ? null : 'did not redirect to /login';
  });
}

await check('the daily listing job refuses callers without the secret', async () => {
  const none = await get('/api/cron/listing-freshness');
  const wrong = await get('/api/cron/listing-freshness', { headers: { authorization: 'Bearer not-the-secret' } });
  return none.status === 401 && wrong.status === 401 ? null : `got ${none.status} and ${wrong.status}, expected 401`;
});

await check('listing pages are not public anywhere', async () => {
  for (const page of ['/rooms-in/ahmedabad', '/rooms', '/roommates']) {
    const res = await get(page);
    if (res.status === 200) return `${page} answered 200 without a session`;
  }
  return null;
});

await check('security headers present', async () => {
  const h = (await get('/login')).headers;
  const need = ['content-security-policy', 'x-content-type-options', 'referrer-policy'];
  if (base.startsWith('https://')) need.push('strict-transport-security'); // HSTS only applies over https
  const missing = need.filter((k) => !h.get(k));
  return missing.length ? `missing ${missing.join(', ')}` : null;
});

await check('robots.txt lists the sitemap', async () => {
  const text = await (await get('/robots.txt')).text();
  return text.includes('Sitemap:') ? null : 'no Sitemap line';
});
await check('sitemap lists only public pages', async () => {
  const text = await (await get('/sitemap.xml')).text();
  return text.includes('/home') || text.includes('/rooms') ? 'lists pages that need a sign-in' : null;
});
await check('web app manifest', async () => {
  const m = await (await get('/manifest.json')).json();
  return m.name && m.icons?.length >= 2 ? null : 'incomplete';
});
await check('webhook rejects calls without the secret', async () => {
  const res = await get('/api/webhooks/message', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  return res.status === 401 ? null : `got ${res.status}, expected 401`;
});
await check('server actions are not reachable without a session', async () => {
  const res = await get('/home', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '[]' });
  return [307, 308, 401, 403, 404].includes(res.status) ? null : `got ${res.status}`;
});

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
