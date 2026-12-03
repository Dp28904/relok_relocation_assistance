#!/usr/bin/env node
// Adds sample photos to the demo listings: downloads royalty-free stock photos (Unsplash licence),
// uploads them to the project's own "property-images" bucket and links them as listing photos.
// Run by scripts/seed-demo.sh. Safe to re-run: it clears old demo photos first.
//
//   DATABASE_URL=... node scripts/seed-demo-photos.mjs
//
// Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (from .env.local) and psql.
// FOR DEVELOPMENT PROJECTS ONLY: it removes storage objects of listings that no longer exist.
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

for (const line of readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
}
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const DB = process.env.DATABASE_URL;
if (!URL_ || !KEY || !DB) {
  console.error('Set DATABASE_URL and have NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in .env.local');
  process.exit(1);
}
const BUCKET = 'property-images';

// Unsplash photo ids, by what the photo shows. Reused across listings on purpose (a demo needs variety, not 100 files).
const P = {
  studioKitchen: '1522708323590-d24dbb6b0267', cosyLiving: '1502672260266-1c1ef2d93688', blueSofa: '1505691938895-1758d7feb511',
  bayLiving: '1560448204-e02f11c3d0e2', diningLiving: '1560185007-cde436f6a4d0', darkBedroom: '1560185893-a55cbc8c57e8',
  cooking: '1556909114-f6e7ad7d3136', whiteKitchen: '1484154218962-a197022b5858', tvLiving: '1493809842364-78817add7ffb',
  loftBedroom: '1536376072261-38c75010e6c9', orangeBedroom: '1540518614846-7eded433c457', brightBedroom: '1512918728675-ed5a9ecdebfd',
  bunkBeds: '1555854877-bab0e564b8d5', yellowChair: '1586023492125-27b2c045efd7', greySofa: '1493663284031-b7e3aefcae8e',
  simpleLiving: '1513694203232-719a280e022f', openPlan: '1554995207-c18c203602cb', formalLiving: '1598928506311-c55ded91a20c',
  bathroomModern: '1631889993959-41b4e9c6e3c5', livingKitchen: '1560185127-6ed189bf02f4', villaDusk: '1600585154340-be6161a56a0c',
  villaPool: '1600596542815-ffad4c1539a9', woodLiving: '1600607687939-ce8a6c25118c', modernHouse: '1600566753190-17f0baa2a6c3',
  poolHouse: '1564013799919-ab600027ffc6', cabin: '1568605114967-8130f3a36994', whiteHouse: '1570129477492-45c003edd2be',
  villaPool2: '1512917774080-9991f1c4c750', simpleBedroom: '1522771739844-6a9f6d5f14af', whiteBedroom: '1595526114035-0d45ed16cfbf',
  glamBedroom: '1616594039964-ae9021a400a0', bohoLiving: '1616486338812-3dadae4b4ace', wideLiving: '1618221195710-dd6b41faaea6',
  cosySitting: '1583847268964-b28dc8f51f92', luxuryBedroom: '1578683010236-d716f9a3f461', smallBathroom: '1552321554-5fefe8c9ef14',
  islandKitchen: '1507089947368-19c1da9775ae', woodKitchen: '1556912172-45b7abe8b7e1', blueKitchen: '1588854337236-6889d631faa8',
  mealsKitchen: '1556911220-bff31c812dba', fireplace: '1522156373667-4c7234bbd804', townhouse: '1494526585095-c41746248156',
  woodHouse: '1449844908441-8829872d2607', cornerChair: '1519710164239-da123dc03ef4', smallBed: '1531835551805-16d864c8d311',
  tuftedBedroom: '1505693416388-ac5ce068fe85', porchHouse: '1560184897-ae75f418493e', balconyBlock: '1574362848149-11496d93a7c7',
  loftLiving: '1501183638710-841dd1904471', stairs: '1502005229762-cf1b2da7c5d6', sofaArt: '1484101403633-562f891dc89a',
  brickLounge: '1538688525198-9b88f6f53126', lounge: '1524758631624-e2822e304c36', sunroom: '1560185009-5bf9f2849488',
  smallKitchen: '1560448075-cbc16bb4af8e', brightLiving: '1600210492486-724fe5c67fb0', terrace: '1600573472550-8090b5e0745e',
  whiteTower: '1597047084897-51e81819a499', glassTower: '1554469384-e58fac16e23a',
};

// title (SQL LIKE pattern) -> photos in display order; the first one is the cover.
const PLAN = [
  // base seed
  ['Sunny private room in Bodakdev%', ['brightBedroom', 'cosyLiving', 'whiteKitchen', 'smallBathroom']],
  ['Entire 2BHK near Vastrapur%', ['balconyBlock', 'bayLiving', 'tvLiving', 'whiteKitchen', 'orangeBedroom', 'bathroomModern']],
  ['Budget room near GTU%', ['smallBed', 'yellowChair', 'smallBathroom']],
  ['Girls PG in Satellite%', ['whiteBedroom', 'simpleBedroom', 'simpleLiving', 'mealsKitchen', 'smallBathroom']],
  ['Boys PG near CG Road%', ['bunkBeds', 'simpleBedroom', 'simpleLiving', 'smallKitchen']],
  ['Working men%hostel in Maninagar%', ['bunkBeds', 'smallBed', 'smallKitchen', 'smallBathroom']],
  ['Pet-friendly 1BHK in Bopal%', ['whiteTower', 'openPlan', 'whiteBedroom', 'woodKitchen', 'bathroomModern']],
  ['1BHK flat in Gandhinagar Sector 7%', ['sunroom', 'sofaArt', 'whiteBedroom', 'smallKitchen', 'smallBathroom']],
  ['Co-living for IT professionals%', ['brickLounge', 'lounge', 'cooking', 'smallBed', 'smallBathroom']],
  ['Premium studio near GIFT%', ['glassTower', 'studioKitchen', 'luxuryBedroom', 'islandKitchen', 'bathroomModern']],
  ['Room for rent in Kudasan%', ['orangeBedroom', 'cornerChair', 'smallBathroom']],
  ['Room in Sargasan%', ['smallBed', 'simpleLiving']],
  ['Luxury 3BHK flat at throwaway%', ['villaDusk', 'villaPool', 'woodLiving', 'glamBedroom', 'islandKitchen']],
  // tenant-shared flat from the base seed
  ['Room in a friendly 2BHK, Vastrapur%', ['loftBedroom', 'greySofa', 'whiteKitchen']],
  // more places
  ['Fully furnished studio near SG Highway%', ['studioKitchen', 'yellowChair', 'simpleBedroom', 'smallKitchen', 'smallBathroom']],
  ['Women students%hostel in Thaltej%', ['bunkBeds', 'smallBed', 'smallKitchen', 'smallBathroom', 'lounge']],
  ['3 BHK family flat in Gota%', ['bayLiving', 'diningLiving', 'darkBedroom', 'woodKitchen', 'bathroomModern', 'balconyBlock']],
  ['Double-sharing AC PG for working men in Paldi%', ['simpleBedroom', 'brightBedroom', 'simpleLiving', 'mealsKitchen', 'smallBathroom']],
  ['Quiet single room in an Ellisbridge%', ['tuftedBedroom', 'cosySitting', 'smallBathroom']],
  ['1 RK for one person near Nirma%', ['smallBed', 'studioKitchen', 'smallBathroom']],
  ['4 BHK bungalow in Bopal%', ['whiteHouse', 'porchHouse', 'formalLiving', 'woodLiving', 'islandKitchen', 'glamBedroom', 'luxuryBedroom']],
  ['Independent 3 BHK row house in Koba%', ['townhouse', 'brightLiving', 'wideLiving', 'woodKitchen', 'whiteBedroom', 'bathroomModern']],
  ['Double-sharing room for students near PDEU%', ['bunkBeds', 'simpleBedroom', 'smallBathroom', 'simpleLiving']],
  ['Boys PG in Sector 28%', ['simpleBedroom', 'bunkBeds', 'mealsKitchen', 'smallKitchen', 'smallBathroom']],
  ['Quiet room in Sector 28, photos coming soon%', []], // on purpose: a listing with no photos yet
  ['Private room with attached bath, Sector 11%', ['loftBedroom', 'cosySitting', 'smallBathroom']],
  ['Women-only co-living at Infocity%', ['lounge', 'brickLounge', 'fireplace', 'whiteBedroom', 'cooking', 'bathroomModern']],
  ['Premium 2 BHK with a pool view at GIFT City%', ['whiteTower', 'wideLiving', 'woodLiving', 'islandKitchen', 'luxuryBedroom', 'bathroomModern', 'villaPool2']],
  // Gandhinagar sectors and the areas around the city
  ['Girls PG near the Sector 3 market%', ['whiteBedroom', 'simpleBedroom', 'mealsKitchen', 'smallBathroom']],
  ['1 BHK for government staff, Sector 5%', ['sunroom', 'sofaArt', 'whiteBedroom', 'smallKitchen', 'smallBathroom']],
  ['Room in a quiet house, Sector 8%', ['tuftedBedroom', 'cosySitting', 'smallBathroom']],
  ['2 BHK near Civil Hospital, Sector 12%', ['balconyBlock', 'diningLiving', 'orangeBedroom', 'whiteKitchen', 'bathroomModern']],
  ['Boys PG near Gandhinagar Capital station%', ['bunkBeds', 'simpleBedroom', 'mealsKitchen', 'smallBathroom']],
  ['Furnished 1 RK in Sector 16%', ['studioKitchen', 'smallBed', 'smallKitchen']],
  ['Bed in a shared room for trainees%', ['simpleBedroom', 'bunkBeds', 'simpleLiving']],
  ['Spacious 3 BHK near Akshardham%', ['whiteTower', 'wideLiving', 'formalLiving', 'woodKitchen', 'darkBedroom', 'bathroomModern']],
  ['Studio above the Sector 22 market%', ['openPlan', 'yellowChair', 'loftBedroom', 'islandKitchen']],
  ['Single room with attached bath, Sector 24%', ['whiteBedroom', 'cornerChair', 'smallBathroom']],
  ['Student hostel near the Central University%', ['bunkBeds', 'smallBed', 'smallKitchen', 'smallBathroom']],
  ['Family 2 BHK in Sector 30%', ['townhouse', 'brightLiving', 'greySofa', 'whiteKitchen', 'whiteBedroom']],
  ['Budget private room in Pethapur%', ['smallBed', 'simpleLiving', 'smallBathroom']],
  ['2 BHK near the Infocity metro, Randesan%', ['whiteTower', 'tvLiving', 'blueSofa', 'woodKitchen', 'orangeBedroom', 'bathroomModern']],
  ['Rooms near the IIT Gandhinagar gate, Palaj%', ['simpleBedroom', 'yellowChair', 'smallKitchen', 'smallBathroom']],
  ['Furnished 1 BHK in Adalaj%', ['balconyBlock', 'openPlan', 'tuftedBedroom', 'islandKitchen', 'bathroomModern']],
  ['2 BHK at Zundal%', ['whiteTower', 'bayLiving', 'darkBedroom', 'smallKitchen', 'smallBathroom']],
  ['3 BHK row house in Ambapur%', ['whiteHouse', 'porchHouse', 'brightLiving', 'woodLiving', 'whiteKitchen', 'glamBedroom']],
  ['Co-ed PG for Karnavati University%', ['lounge', 'simpleBedroom', 'mealsKitchen', 'smallBathroom']],
  // tenants looking for a flatmate
  ['Flatmate wanted: own room in a 2 BHK, Prahlad Nagar%', ['loftLiving', 'darkBedroom', 'mealsKitchen', 'smallBathroom']],
  ['Bed in a girls% double-sharing room near CG Road%', ['simpleBedroom', 'smallBed', 'simpleLiving']],
  ['Room in a vegetarian 3 BHK, Sector 11%', ['simpleLiving', 'whiteBedroom', 'smallKitchen']],
  ['Pet-friendly private room in an architect%', ['cosyLiving', 'bohoLiving', 'orangeBedroom', 'bathroomModern']],
];

const psql = (sql, input) =>
  execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAt', '-F', '\t', ...(sql ? ['-c', sql] : [])], { input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const hdr = { apikey: KEY, Authorization: `Bearer ${KEY}` };

// ---- 1. remove storage objects of listings that no longer exist (the base seed recreates listings each run)
const objects = psql(`select o.name from storage.objects o where o.bucket_id = '${BUCKET}'
  and not exists (select 1 from public.properties p where p.id::text = split_part(o.name, '/', 1))`).trim();
if (objects) {
  const names = objects.split('\n');
  for (let i = 0; i < names.length; i += 100) {
    const res = await fetch(`${URL_}/storage/v1/object/${BUCKET}`, {
      method: 'DELETE', headers: { ...hdr, 'content-type': 'application/json' }, body: JSON.stringify({ prefixes: names.slice(i, i + 100) }),
    });
    if (!res.ok) console.warn(`  cleanup warning (${res.status}): ${(await res.text()).slice(0, 120)}`);
  }
  console.log(`  removed ${names.length} old photo file(s)`);
}

// ---- 2. the listings that should get photos
const rows = psql(`select p.id, p.title from public.properties p join public.users u on u.id = p.owner_id where u.email like '%@relok.test'`)
  .trim().split('\n').filter(Boolean).map((l) => l.split('\t'));

// ---- 3. download each distinct photo once
const cache = join(tmpdir(), 'relok-demo-photos');
mkdirSync(cache, { recursive: true });
async function photo(name) {
  const file = join(cache, `${P[name]}.jpg`);
  if (!existsSync(file) || readFileSync(file).length < 5000) {
    const res = await fetch(`https://images.unsplash.com/photo-${P[name]}?w=1280&q=75&fm=jpg&fit=crop`);
    if (!res.ok) throw new Error(`Could not download ${name} (${res.status})`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return readFileSync(file);
}

// ---- 4. upload and link
const like = (pattern) => new RegExp('^' + pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i');
let uploaded = 0, listings = 0;
const sql = ['BEGIN;', `DELETE FROM public.property_images WHERE property_id IN (SELECT p.id FROM public.properties p JOIN public.users u ON u.id = p.owner_id WHERE u.email LIKE '%@relok.test');`];
const unmatched = new Set(rows.map((r) => r[1]));

for (const [pattern, names] of PLAN) {
  const re = like(pattern);
  const hit = rows.filter(([, title]) => re.test(title));
  for (const [id, title] of hit) {
    unmatched.delete(title);
    for (const [i, name] of names.entries()) {
      const body = await photo(name);
      const path = `${id}/${i}.jpg`;
      const res = await fetch(`${URL_}/storage/v1/object/${BUCKET}/${path}`, {
        method: 'POST', headers: { ...hdr, 'content-type': 'image/jpeg', 'x-upsert': 'true' }, body,
      });
      if (!res.ok) throw new Error(`Upload failed for "${title}" photo ${i} (${res.status}): ${(await res.text()).slice(0, 200)}`);
      uploaded++;
      sql.push(`INSERT INTO public.property_images (property_id, url, display_order, is_primary) VALUES ('${id}', '${URL_}/storage/v1/object/public/${BUCKET}/${path}', ${i}, ${i === 0});`);
    }
    if (names.length) listings++;
  }
}
sql.push('COMMIT;');
psql(null, sql.join('\n'));
console.log(`  uploaded ${uploaded} photos for ${listings} listings`);
const noPlan = [...unmatched];
if (noPlan.length) console.log(`  no photo plan for: ${noPlan.join(' | ')}`);
