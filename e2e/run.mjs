// Runs every suite in e2e/suites in order against BASE (default http://localhost:3000).
//
//   npm run e2e                      all suites
//   ONLY=tenant npm run e2e          suites whose name matches
//   BASE=https://staging npm run e2e
//
// Start the app first (npm run build && npm start, with REQUIRE_STAFF_MFA=off CRON_SECRET=test-cron-secret-123)
// and reset the demo data (scripts/seed-demo.sh) so every run starts from the same state.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { finish } from './lib.mjs';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'suites');
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort()) await import(path.join(dir, f));
await finish();
