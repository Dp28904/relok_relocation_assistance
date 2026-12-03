// Performance budgets, measured in a real browser against the running server. They catch regressions such as a page
// going back to loading its data in a second request, a list prefetching every detail page, or a slow query.
//
// Budgets are generous enough for a laptop talking to a hosted database; tighten them for your CI machine.
import { suite, as, base, wait, countRequests, waitText } from '../lib.mjs';

const RUNS = 5;
const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];

/** Opens `path` RUNS times; returns the median of HTML-complete time, server-action requests and prefetches. */
async function measure(p, path, ready) {
  const html = [];
  const actions = [];
  const prefetchToDetail = [];
  for (let i = 0; i < RUNS; i++) {
    await p.goto('about:blank');
    let pf = 0;
    const onReq = (r) => { if (r.headers()['next-router-prefetch'] && /\/(rooms|roommates)\//.test(r.url())) pf++; };
    p.on('request', onReq);
    const r = await countRequests(p, async () => {
      await p.goto(base + path, { waitUntil: 'domcontentloaded' });
      await ready();
      await wait(1200); // let late requests (prefetches, effects) show up
    });
    p.off('request', onReq);
    html.push(await p.evaluate(() => Math.round(performance.getEntriesByType('navigation')[0].responseEnd)));
    actions.push(r.actions);
    prefetchToDetail.push(pf);
  }
  return { htmlMs: median(html), actions: median(actions), prefetch: median(prefetchToDetail) };
}

await suite('Performance budgets', async (t) => {
  const tenant = await as('karan');
  const owner = await as('owner');
  const pages = [
    [tenant, '/home', () => tenant.waitForFunction(() => document.querySelectorAll('article').length > 0)],
    [tenant, '/matches', () => tenant.waitForFunction(() => document.querySelectorAll('a[href^="/roommates/"]').length > 0)],
    [tenant, '/profile', () => waitText(tenant, 'Save changes')],
    [owner, '/places', () => waitText(owner, 'Who lives here')],
  ];

  for (const [p, path, ready] of pages) {
    await t.test(`${path}: arrives with its data (no extra request after load), HTML under 1.5 s, no detail-page prefetching`, async () => {
      const m = await measure(p, path, ready);
      console.log(`        ${path}: html ${m.htmlMs} ms, server actions after load ${m.actions}, detail prefetches ${m.prefetch}`);
      t.eq(m.actions, 0, 'no server-action round trip after the page opened');
      t.ok(m.htmlMs < 1500, 'HTML (with data) complete in under 1.5 s', `${m.htmlMs} ms`);
      t.eq(m.prefetch, 0, 'no background renders of listing or profile pages');
    });
  }

  await t.test('changing a filter on Explore costs exactly one request', async () => {
    await tenant.goto(base + '/home', { waitUntil: 'domcontentloaded' });
    await tenant.waitForFunction(() => document.querySelectorAll('article').length > 0);
    await wait(800);
    const r = await countRequests(tenant, async () => {
      await tenant.select('select[aria-label="Room type"]', 'Shared Room');
      await wait(1500);
    });
    t.eq(r.actions, 1, 'one server request for the new results');
  });

  await t.test('typing a search waits for a pause: one request, not one per key', async () => {
    const r = await countRequests(tenant, async () => {
      await tenant.type('input[placeholder^="Search by area"]', 'Sector 21', { delay: 40 });
      await wait(1500);
    });
    t.ok(r.actions <= 2, 'at most two requests for nine key presses', String(r.actions));
  });

  await t.test('the admin overview is one request for every number', async () => {
    const a = await as('admin');
    await a.waitForSelector('[role=tablist]', { timeout: 20000 });
    const r = await countRequests(a, async () => {
      await a.reload({ waitUntil: 'domcontentloaded' });
      await waitText(a, 'Recent admin activity', 20000);
    });
    t.eq(r.actions, 1, 'one request');
    await a.close();
  });

  await tenant.close();
  await owner.close();
});
