#!/usr/bin/env bash
# Creates demo accounts for every role plus sample data for Ahmedabad and
# Gandhinagar (Gujarat). Safe to re-run: existing demo users are reused and
# all demo content is reset to the state below.
#
#   DATABASE_URL='postgresql://postgres:PASSWORD@db.<ref>.supabase.co:5432/postgres?sslmode=require' ./scripts/seed-demo.sh
#
# Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local.
# FOR DEVELOPMENT PROJECTS ONLY: the passwords below are public.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${DATABASE_URL:?Set DATABASE_URL to your Supabase connection string}"
set -a; source .env.local; set +a
URL="$NEXT_PUBLIC_SUPABASE_URL"; KEY="$SUPABASE_SERVICE_ROLE_KEY"

# email | password | full name | city
USERS=(
  "admin@relok.test|Admin@Demo2026|Priya Admin|Ahmedabad"
  "tenant@relok.test|Tenant@Demo2026|Asha Tenant|Ahmedabad"
  "riya@relok.test|Riya@Demo2026|Riya Shah|Ahmedabad"
  "karan@relok.test|Karan@Demo2026|Karan Patel|Gandhinagar"
  "meera@relok.test|Meera@Demo2026|Meera Desai|Gandhinagar"
  "arjun@relok.test|Arjun@Demo2026|Arjun Mehta|Ahmedabad"
  "nisha@relok.test|Nisha@Demo2026|Nisha Parmar|Ahmedabad"
  "dev@relok.test|Dev@Demo2026|Dev Joshi|Gandhinagar"
  "fatima@relok.test|Fatima@Demo2026|Fatima Sheikh|Ahmedabad"
  "nirav@relok.test|Nirav@Demo2026|Nirav Solanki|Ahmedabad"
  "fresh@relok.test|Fresh@Demo2026|Fresh Signup|Ahmedabad"
  "owner@relok.test|Owner@Demo2026|Rahul Owner|Ahmedabad"
  "jignesh@relok.test|Jignesh@Demo2026|Jignesh Patel|Ahmedabad"
  "kavita@relok.test|Kavita@Demo2026|Kavita Trivedi|Gandhinagar"
  "harsh@relok.test|Harsh@Demo2026|Harsh Brahmbhatt|Gandhinagar"
  "mehul@relok.test|Mehul@Demo2026|Mehul Broker|Ahmedabad"
  "suspended@relok.test|Suspended@Demo2026|Sam Suspended|Ahmedabad"
  "moderator@relok.test|Moderator@Demo2026|Meena Moderator|Ahmedabad"
  "ishaan@relok.test|Ishaan@Demo2026|Ishaan Kapoor|Ahmedabad"
  "zoya@relok.test|Zoya@Demo2026|Zoya Khan|Ahmedabad"
  "hetal@relok.test|Hetal@Demo2026|Hetal Vyas|Ahmedabad"
  "aman@relok.test|Aman@Demo2026|Aman Verma|Gandhinagar"
  "pooja@relok.test|Pooja@Demo2026|Pooja Rathod|Gandhinagar"
  "siddharth@relok.test|Siddharth@Demo2026|Siddharth Rao|Ahmedabad"
  "ananya@relok.test|Ananya@Demo2026|Ananya Iyer|Ahmedabad"
  "vikram@relok.test|Vikram@Demo2026|Vikram Chauhan|Ahmedabad"
  "tanvi@relok.test|Tanvi@Demo2026|Tanvi Pandya|Gandhinagar"
  "bhavna@relok.test|Bhavna@Demo2026|Bhavna Shah|Ahmedabad"
  "sanjay@relok.test|Sanjay@Demo2026|Sanjay Rathod|Gandhinagar"
)

tmp=$(mktemp); trap 'rm -f "$tmp"' EXIT

echo "Creating auth users (confirmed, no email needed)…"
for u in "${USERS[@]}"; do
  IFS='|' read -r email password name city <<<"$u"
  body=$(printf '{"email":"%s","password":"%s","email_confirm":true,"user_metadata":{"full_name":"%s","city":"%s"}}' \
    "$email" "$password" "$name" "$city")
  code=$(curl -s -o "$tmp" -w '%{http_code}' -X POST "$URL/auth/v1/admin/users" \
    -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" -d "$body")
  if [[ "$code" == "200" || "$code" == "201" ]]; then echo "  created $email"
  elif grep -q "already" "$tmp"; then echo "  exists  $email"
  else echo "  FAILED  $email ($code): $(cat "$tmp")"; exit 1; fi
done

echo "Loading roles, profiles, listings, chats, reports…"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q <<'SQL'
BEGIN;

-- ------------------------------------------------------------------ people
-- onboarded = finished the tenant wizard (appears in Roommates/Matches).
-- Owners and the admin are not roommate candidates. `fresh` has not onboarded
-- yet, so signing in as them opens the wizard.
CREATE TEMP TABLE seed_people (
  email text, name text, role text, active bool, onboarded bool, city text, locality text,
  gender text, occupation text, dob date, bio text, phone text,
  bmin int, bmax int, food text, smoke text, clean int
) ON COMMIT DROP;

INSERT INTO seed_people VALUES
 ('admin@relok.test','Priya Admin','admin',true,false,'Ahmedabad','Navrangpura','Female','Trust & Safety Lead','1992-03-18','Relok team. Reviews reports and keeps the community safe.',NULL,NULL,NULL,NULL,NULL,NULL),
 ('tenant@relok.test','Asha Tenant','tenant',true,true,'Ahmedabad','Satellite','Female','Software Engineer','1999-04-12','Software engineer, early riser, keeps the kitchen spotless. Looking for a calm flat near SG Highway.',NULL,8000,18000,'Veg','Not Allowed',5),
 ('riya@relok.test','Riya Shah','tenant',true,true,'Ahmedabad','Navrangpura','Female','CA Articleship Trainee','2001-08-05','Articleship near CG Road. Quiet evenings, early mornings, home-cooked food.','+91 98250 11122',8000,14000,'Veg','Not Allowed',4),
 ('karan@relok.test','Karan Patel','tenant',true,true,'Gandhinagar','Infocity','Male','Backend Engineer','1997-11-23','Work at Infocity, mostly hybrid. Weekend cricket, chai on the terrace.',NULL,10000,20000,'Both','Occasional',3),
 ('meera@relok.test','Meera Desai','tenant',true,true,'Gandhinagar','Sector 21','Female','Research Scholar, IIT Gandhinagar','1998-02-14','PhD student with long lab hours, so I value a quiet home. Happy to share groceries.',NULL,7000,12000,'Veg','Not Allowed',5),
 ('arjun@relok.test','Arjun Mehta','tenant',true,true,'Ahmedabad','Vastrapur','Male','MBA Student, IIM Ahmedabad','1996-06-30','Second-year MBA. Social, hosts a game night now and then. Non-veg is fine with me.',NULL,15000,30000,'Non-Veg','Occasional',3),
 ('nisha@relok.test','Nisha Parmar','tenant',true,true,'Ahmedabad','Bopal','Female','Product Designer','1995-12-02','Design lead at a startup. Plants, podcasts, tidy shared spaces.','+91 99099 33344',12000,22000,'Both','Not Allowed',4),
 ('dev@relok.test','Dev Joshi','tenant',true,true,'Gandhinagar','Kudasan','Male','B.Tech Student, PDEU','2003-09-17','Final-year student. Easy-going about cleanliness, up for shared cooking.',NULL,5000,9000,'Veg','Not Allowed',2),
 ('fatima@relok.test','Fatima Sheikh','tenant',true,true,'Ahmedabad','Maninagar','Female','School Teacher','1993-05-09','Teach middle school. Early bedtime, cooks biryani on Sundays.',NULL,6000,10000,'Non-Veg','Not Allowed',4),
 ('nirav@relok.test','Nirav Solanki','tenant',true,true,'Ahmedabad','Paldi','Male','Sales Executive','1999-01-27','New on Relok and still adding preferences. Demo: no preferences yet, so match scores show "No score".',NULL,NULL,NULL,NULL,NULL,NULL),
 ('fresh@relok.test','Fresh Signup','tenant',true,false,'Ahmedabad',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL),
 ('owner@relok.test','Rahul Owner','owner',true,false,'Ahmedabad','Bodakdev','Male','Product Manager','1991-09-30','Renting rooms in my flats in Bodakdev, Vastrapur and Chandkheda. Prefer working professionals.','+91 98250 55501',NULL,NULL,NULL,NULL,NULL),
 ('jignesh@relok.test','Jignesh Patel','owner',true,false,'Ahmedabad','Satellite','Male','PG Owner','1980-07-11','Running well-kept PGs in Satellite, Navrangpura and Maninagar for ten years.','+91 98250 55502',NULL,NULL,NULL,NULL,NULL),
 ('kavita@relok.test','Kavita Trivedi','owner',true,false,'Gandhinagar','Sector 7','Female','Property Manager','1985-04-21','Manage flats across Gandhinagar sectors and Infocity.','+91 98250 55503',NULL,NULL,NULL,NULL,NULL),
 ('harsh@relok.test','Harsh Brahmbhatt','owner',true,false,'Gandhinagar','GIFT City','Male','Real Estate Consultant','1988-10-05','Apartments near GIFT City, Kudasan and Sargasan.','+91 98250 55504',NULL,NULL,NULL,NULL,NULL),
 ('mehul@relok.test','Mehul Broker','owner',true,false,'Ahmedabad','Prahlad Nagar','Male','Broker','1990-01-15','Broker. Demo: one of his listings was hidden by moderators.','+91 98250 55505',NULL,NULL,NULL,NULL,NULL),
 ('suspended@relok.test','Sam Suspended','tenant',false,true,'Ahmedabad','Satellite','Male','Freelancer','1994-03-03','Demo: suspended account. Cannot sign in.',NULL,6000,12000,'Both','Allowed',2),
 ('moderator@relok.test','Meena Moderator','tenant',true,true,'Ahmedabad','Navrangpura','Female','Community Moderator','1994-06-12','Relok moderator. Works the report queue, members, listings and appeals.',NULL,NULL,NULL,NULL,NULL,NULL);

CREATE TEMP TABLE demo ON COMMIT DROP AS
SELECT s.*, u.id AS uid, p.id AS pid
FROM seed_people s
JOIN auth.users u ON u.email = s.email
JOIN public.profiles p ON p.user_id = u.id;

DO $$ BEGIN
  IF (SELECT count(*) FROM demo) <> (SELECT count(*) FROM seed_people) THEN
    RAISE EXCEPTION 'Some demo auth users have no profile row. Is migration 013 applied?';
  END IF;
END $$;

-- ------------------------------------------------------------ reset content
DELETE FROM public.reports   WHERE reporter_id IN (SELECT uid FROM demo)
   OR (target_type = 'listing' AND target_id IN (SELECT id FROM public.properties WHERE owner_id IN (SELECT uid FROM demo)));
DELETE FROM public.blocks    WHERE blocker_id IN (SELECT uid FROM demo) OR blocked_id IN (SELECT uid FROM demo);
DELETE FROM public.favorites WHERE user_id IN (SELECT uid FROM demo);
DELETE FROM public.conversations c WHERE EXISTS (
  SELECT 1 FROM public.conversation_participants cp WHERE cp.conversation_id = c.id AND cp.user_id IN (SELECT uid FROM demo));
DELETE FROM public.properties WHERE owner_id IN (SELECT id FROM public.users WHERE email LIKE '%@relok.test');

-- ------------------------------------------------- roles, profiles, prefs
-- No user JWT in this session, so the role-protection trigger allows these.
UPDATE public.users u SET role = d.role::user_role, is_active = d.active FROM demo d WHERE u.id = d.uid;

UPDATE public.profiles p SET
  full_name = d.name, city = d.city, locality = d.locality, gender = d.gender::gender_preference,
  occupation = d.occupation, date_of_birth = d.dob, bio = d.bio, phone = d.phone,
  onboarded_at = CASE WHEN d.onboarded THEN now() - interval '20 days' ELSE NULL END
FROM demo d WHERE p.id = d.pid;

DELETE FROM public.user_preferences WHERE profile_id IN (SELECT pid FROM demo);
INSERT INTO public.user_preferences (profile_id, budget_min, budget_max, food_preference, smoking_preference, cleanliness_level)
SELECT pid, bmin, bmax, food::food_preference, smoke::smoking_preference, clean FROM demo WHERE clean IS NOT NULL;

DELETE FROM public.house_rules WHERE profile_id IN (SELECT pid FROM demo);
INSERT INTO public.house_rules (profile_id, visitors_allowed, overnight_guests)
SELECT pid, true, (food <> 'Veg') FROM demo WHERE clean IS NOT NULL AND active;

-- ---------------------------------------------------------------- listings
CREATE TEMP TABLE seed_listings (
  id uuid DEFAULT gen_random_uuid(), key text, owner_email text, title text, descr text,
  rent int, dep int, maint int, ptype text, address text, locality text, city text, lat float8, lng float8,
  beds int, baths int, balcony bool, parking bool, furnished text, size int, avail_in int,
  gender text, smoking bool, pets bool, food text, status text, hidden bool, note text, age_days int, amenities text[]
) ON COMMIT DROP;

INSERT INTO seed_listings (key, owner_email, title, descr, rent, dep, maint, ptype, address, locality, city, lat, lng, beds, baths, balcony, parking, furnished, size, avail_in, gender, smoking, pets, food, status, hidden, note, age_days, amenities) VALUES
 ('bodakdev-room','owner@relok.test','Sunny private room in Bodakdev 2BHK',
  'Bright private room with attached balcony in a calm 2BHK. Five minutes to Sindhu Bhavan Road, fast Wi-Fi, weekly housekeeping. Shared kitchen with one working professional.',
  14000,28000,NULL,'Independent Room','12, Shreeji Apartments, Near Rajpath Club','Bodakdev','Ahmedabad',23.0396,72.5104,2,1,true,true,'Semi',NULL,7,'Any',false,false,'Both','active',false,NULL,2,ARRAY['WiFi','AC','Washing Machine','Power Backup','Housekeeping','Balcony']),
 ('vastrapur-flat','owner@relok.test','Entire 2BHK near Vastrapur Lake',
  'Fully furnished 2BHK on the 5th floor with lake view. Lift, covered parking and 24x7 security. Ideal for two sharing professionals or a small family.',
  28000,56000,1500,'Apartment','5th floor, Anand Residency, Near Vastrapur Lake','Vastrapur','Ahmedabad',23.0372,72.5292,2,2,true,true,'Full',1100,14,'Any',false,false,'Both','active',false,NULL,5,ARRAY['WiFi','AC','Fridge','TV','Sofa','Parking','Security','CCTV','Power Backup']),
 ('chandkheda-room','owner@relok.test','Budget room near GTU, Chandkheda',
  'Simple furnished room for students and early-career professionals. 10 minutes walk to GTU, bus stop outside the gate. Vegetarian household preferred.',
  7500,15000,NULL,'Independent Room','B-14, Sabarmati Society, Chandkheda','Chandkheda','Ahmedabad',23.1073,72.5851,1,1,false,false,'Semi',NULL,3,'Any',false,false,'Veg','active',false,NULL,9,ARRAY['WiFi','Geyser','Wardrobe','Study Table']),
 ('satellite-girls-pg','jignesh@relok.test','Girls PG in Satellite with meals',
  'Safe, well-lit PG for women with two meals a day, CCTV, biometric entry and a warden on site. Double and triple sharing available; AC rooms cost more.',
  8500,8500,500,'PG','Plot 31, Jodhpur Cross Road, Satellite','Satellite','Ahmedabad',23.0298,72.5171,4,2,false,false,'Full',NULL,1,'Female',false,false,'Veg','active',false,NULL,12,ARRAY['WiFi','Washing Machine','Geyser','Housekeeping','CCTV','Security','Wardrobe']),
 ('navrangpura-boys-pg','jignesh@relok.test','Boys PG near CG Road, Navrangpura',
  'Walk to CG Road and the Law Garden food street. Shared rooms with study tables, hot water and laundry. No smoking in the building.',
  7000,7000,NULL,'PG','14, Gulbai Tekra Road, Navrangpura','Navrangpura','Ahmedabad',23.0396,72.5602,3,2,false,false,'Semi',NULL,0,'Male',false,false,'Both','active',false,NULL,20,ARRAY['WiFi','Washing Machine','Geyser','Study Table','Housekeeping']),
 ('maninagar-hostel','jignesh@relok.test','Working men''s hostel in Maninagar',
  'Affordable hostel beds for working men, five minutes from Maninagar railway station. Mess included, strict visiting hours, daily cleaning.',
  5500,5500,NULL,'Hostel','Opp. Maninagar Station, Station Road','Maninagar','Ahmedabad',22.9962,72.6032,6,3,false,false,'Semi',NULL,0,'Male',false,false,'Veg','active',false,NULL,30,ARRAY['WiFi','Geyser','Security','Housekeeping']),
 ('bopal-pets','jignesh@relok.test','Pet-friendly 1BHK in Bopal',
  'Spacious 1BHK in a gated society with a garden and a play area. Cats and small dogs welcome with a pet deposit. Smoking allowed on the balcony only.',
  15000,45000,1200,'Apartment','C-402, Silver Oak Heights, Bopal','Bopal','Ahmedabad',23.0302,72.4661,1,1,true,true,'Full',650,10,'Any',true,true,'Both','active',false,NULL,4,ARRAY['WiFi','AC','Fridge','Washing Machine','Parking','Gym','Swimming Pool','Security']),
 ('sector7-flat','kavita@relok.test','1BHK flat in Gandhinagar Sector 7',
  'Quiet 1BHK close to the Secretariat and Sector 7 market. Ideal for government staff and trainees. Society has a park and reserved parking.',
  12000,24000,800,'Apartment','Flat 204, Sector 7 Housing, Near Shopping Centre','Sector 7','Gandhinagar',23.2262,72.6563,1,1,true,true,'Semi',620,5,'Any',false,false,'Both','active',false,NULL,6,ARRAY['WiFi','Geyser','Parking','Power Backup','Security']),
 ('infocity-coliving','kavita@relok.test','Co-living for IT professionals at Infocity',
  'Furnished co-living beds with a shared lounge, kitchen and workspace. Ten minutes to Infocity towers. Weekly housekeeping and high-speed fibre included.',
  11000,11000,NULL,'Co-Living','Tower B, Infocity Road, Near Infocity Circle','Infocity','Gandhinagar',23.2041,72.6341,3,2,false,true,'Full',NULL,2,'Any',false,false,'Both','active',false,NULL,8,ARRAY['WiFi','AC','Washing Machine','Fridge','Housekeeping','Gym','CCTV','Power Backup']),
 ('gift-studio','harsh@relok.test','Premium studio near GIFT City',
  'Modern studio with a work desk, kitchenette and city view. Two minutes from the GIFT City metro station. Fully furnished, ready to move in.',
  22000,66000,2000,'Apartment','Unit 1108, Gift Heights, GIFT City Road','GIFT City','Gandhinagar',23.1612,72.6853,1,1,true,true,'Full',480,12,'Any',false,false,'Both','active',false,NULL,3,ARRAY['WiFi','AC','Fridge','Microwave','TV','Gym','Swimming Pool','Parking','Security','CCTV']),
 ('kudasan-room','harsh@relok.test','Room for rent in Kudasan (paused)',
  'Furnished room for women in a family home in Kudasan. Currently paused while the owner is away, so it will not appear to other people.',
  9000,18000,NULL,'Independent Room','Plot 88, Sector 3, Kudasan','Kudasan','Gandhinagar',23.1893,72.6112,1,1,true,false,'Semi',NULL,20,'Female',false,false,'Veg','paused',false,NULL,15,ARRAY['WiFi','Wardrobe','Geyser']),
 ('sargasan-old','harsh@relok.test','Room in Sargasan (already rented)',
  'This listing was removed by the owner after the room was rented. Only the owner can still see it, under their deleted listings.',
  8000,16000,NULL,'Independent Room','Row house 14, Sargasan Cross Road','Sargasan','Gandhinagar',23.1931,72.5902,1,1,false,false,'Semi',NULL,0,'Any',false,false,'Both','deleted',false,NULL,40,ARRAY['WiFi']),
 ('prahladnagar-scam','mehul@relok.test','Luxury 3BHK flat at throwaway rent, pay token first',
  'Brand new luxury 3BHK in Prahlad Nagar at a fraction of the market rent. Send a token amount on UPI to hold it; viewing only after payment. Hurry, many people are interested.',
  6000,0,NULL,'Apartment','Tower A, Prahlad Nagar Road','Prahlad Nagar','Ahmedabad',23.0121,72.5093,3,3,true,true,'Full',1800,1,'Any',false,false,'Both','active',true,'Asked for a token before any viewing.',1,ARRAY['AC','Parking','Gym','Swimming Pool']);

CREATE TEMP TABLE listing ON COMMIT DROP AS SELECT key, id FROM seed_listings;

INSERT INTO public.properties (id, owner_id, title, description, monthly_rent, security_deposit, maintenance_fee,
  property_type, address, locality, city, latitude, longitude, bedrooms, bathrooms, balcony, parking, furnished, size_sqft,
  available_from, gender_preference, smoking_allowed, pets_allowed, food_preference, status, deleted_at,
  moderation_hidden, moderation_note, created_at)
SELECT s.id, d.uid, s.title, s.descr, s.rent, s.dep, s.maint, s.ptype::property_type, s.address, s.locality, s.city, s.lat, s.lng,
  s.beds, s.baths, s.balcony, s.parking, s.furnished::furnished_status, s.size, current_date + s.avail_in,
  s.gender::gender_preference, s.smoking, s.pets, s.food::food_preference, s.status::property_status,
  CASE WHEN s.status = 'deleted' THEN now() - interval '10 days' END,
  s.hidden, s.note, now() - make_interval(days => s.age_days)
FROM seed_listings s JOIN demo d ON d.email = s.owner_email;

INSERT INTO public.property_amenities (property_id, amenity_id)
SELECT s.id, a.id FROM seed_listings s, unnest(s.amenities) n(name) JOIN public.amenities a ON a.name = n.name;

-- ------------------------------------------------------------ conversations
CREATE TEMP TABLE seed_chats (id uuid DEFAULT gen_random_uuid(), key text, a text, b text, listing_key text) ON COMMIT DROP;
INSERT INTO seed_chats (key, a, b, listing_key) VALUES
 ('asha-rahul','tenant@relok.test','owner@relok.test','bodakdev-room'),
 ('asha-jignesh','tenant@relok.test','jignesh@relok.test','satellite-girls-pg'),
 ('karan-kavita','karan@relok.test','kavita@relok.test','infocity-coliving'),
 ('arjun-harsh','arjun@relok.test','harsh@relok.test','gift-studio'),
 ('asha-meera','tenant@relok.test','meera@relok.test',NULL),
 ('riya-jignesh','riya@relok.test','jignesh@relok.test','navrangpura-boys-pg');

INSERT INTO public.conversations (id, property_id)
SELECT c.id, l.id FROM seed_chats c LEFT JOIN listing l ON l.key = c.listing_key;

INSERT INTO public.conversation_participants (conversation_id, user_id)
SELECT c.id, d.uid FROM seed_chats c JOIN demo d ON d.email IN (c.a, c.b);

CREATE TEMP TABLE seed_msgs (chat text, sender text, body text, mins_ago int, is_read bool) ON COMMIT DROP;
INSERT INTO seed_msgs VALUES
 ('asha-rahul','tenant@relok.test','Hi! Is the Bodakdev room still available from next week?',180,true),
 ('asha-rahul','owner@relok.test','Yes it is. Would you like to visit on Saturday morning?',150,false),
 ('asha-jignesh','tenant@relok.test','Hello, do you have a single-occupancy room in the Satellite PG?',2900,true),
 ('asha-jignesh','jignesh@relok.test','Yes, one AC single room is free from the 1st. Rent is ₹11,500 with meals.',2850,true),
 ('asha-jignesh','tenant@relok.test','Can I see the room tomorrow evening? And is there a curfew?',2800,true),
 ('asha-jignesh','jignesh@relok.test','Sure, come after 6pm. Gate closes at 10:30pm, extra time is fine with prior notice.',2780,true),
 ('karan-kavita','karan@relok.test','Is the co-living at Infocity open to month-to-month stays?',1500,true),
 ('karan-kavita','kavita@relok.test','Minimum three months, then month-to-month. Deposit is one month.',1450,true),
 ('karan-kavita','karan@relok.test','Works for me. Is there a quiet room for calls during the day?',1400,true),
 ('karan-kavita','kavita@relok.test','Yes, there are two phone booths on the second floor. Happy to show you.',1380,true),
 ('karan-kavita','karan@relok.test','Great, I''ll visit on Friday after 5pm.',1360,false),
 ('arjun-harsh','arjun@relok.test','Interested in the GIFT City studio. Is the rent negotiable for a 12-month stay?',600,true),
 ('arjun-harsh','harsh@relok.test','I can do ₹20,000 on a year agreement. Maintenance stays as listed.',540,false),
 ('asha-meera','meera@relok.test','Hi Asha! I saw we''re both vegetarian and tidy. Are you also looking for a flat share?',4300,true),
 ('asha-meera','tenant@relok.test','Hi Meera! Yes, around SG Highway or Gandhinagar. Where are you looking?',4200,true),
 ('asha-meera','meera@relok.test','Sector 21 or Kudasan, close to IITGN. Let''s talk when you''re free.',4180,false),
 ('riya-jignesh','riya@relok.test','Hi, I''m a CA trainee. Is the boys PG also open to women?',9000,true);

INSERT INTO public.messages (conversation_id, sender_id, content, created_at, read_at)
SELECT c.id, d.uid, m.body, now() - make_interval(mins => m.mins_ago),
       CASE WHEN m.is_read THEN now() - make_interval(mins => m.mins_ago - 1) END
FROM seed_msgs m JOIN seed_chats c ON c.key = m.chat JOIN demo d ON d.email = m.sender;

-- -------------------------------------------------- saved, blocks, reports
INSERT INTO public.favorites (user_id, property_id)
SELECT d.uid, l.id FROM (VALUES
 ('tenant@relok.test','bodakdev-room'),('tenant@relok.test','satellite-girls-pg'),('tenant@relok.test','bopal-pets'),
 ('riya@relok.test','satellite-girls-pg'),('riya@relok.test','chandkheda-room'),
 ('karan@relok.test','infocity-coliving'),('karan@relok.test','gift-studio'),
 ('arjun@relok.test','vastrapur-flat'),('arjun@relok.test','gift-studio'),
 ('nisha@relok.test','bopal-pets'),('dev@relok.test','sector7-flat'),('fatima@relok.test','maninagar-hostel')
) f(email, lkey) JOIN demo d ON d.email = f.email JOIN listing l ON l.key = f.lkey;

INSERT INTO public.blocks (blocker_id, blocked_id)
SELECT b.uid, x.uid FROM demo b, demo x WHERE b.email = 'nisha@relok.test' AND x.email = 'mehul@relok.test';

INSERT INTO public.reports (reporter_id, target_type, target_id, reason, description, status, moderator_id, moderator_notes, resolved_at, created_at)
SELECT rep.uid, r.ttype,
       CASE r.ttype WHEN 'listing' THEN (SELECT id FROM listing WHERE key = r.ref) ELSE (SELECT uid FROM demo WHERE email = r.ref) END,
       r.reason::report_reason, r.descr, r.status::report_status,
       CASE WHEN r.status <> 'open' THEN (SELECT uid FROM demo WHERE email = 'admin@relok.test') END,
       r.note,
       CASE WHEN r.status IN ('resolved','rejected') THEN now() - make_interval(days => r.days_ago - 1) END,
       now() - make_interval(days => r.days_ago)
FROM (VALUES
 ('tenant@relok.test','user','suspended@relok.test','Scam','Asked for a token deposit before any visit.','open',NULL,1),
 ('arjun@relok.test','user','suspended@relok.test','Harassment','Kept messaging after I said no.','resolved','Account suspended after review.',6),
 ('riya@relok.test','listing','prahladnagar-scam','Scam','Rent is far below market and he wants UPI before a viewing.','resolved','Listing hidden. Owner warned.',2),
 ('nisha@relok.test','user','mehul@relok.test','Fake Listing','Same flat posted under three different prices.','open',NULL,1),
 ('karan@relok.test','listing','kudasan-room','Other','[Already Rented] Owner said the room is taken.','in_review','Asked the owner to confirm availability.',3),
 ('dev@relok.test','listing','navrangpura-boys-pg','Spam','Looks like a duplicate of another post.','rejected','Checked: separate property, not a duplicate.',5)
) r(reporter, ttype, ref, reason, descr, status, note, days_ago)
JOIN demo rep ON rep.email = r.reporter;

COMMIT;
SQL

echo "Adding residents and services to the owners' places…"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q <<'SQL'
BEGIN;
-- Services the owners provide (shown on the listing and on "My places")
UPDATE public.properties p SET details = p.details || jsonb_build_object(
  'services', jsonb_build_array('tiffin', 'wifi', 'laundry', 'housekeeping'),
  'servicesNote', 'Tiffin ₹3,000 a month, laundry ₹200 a week, cleaning twice a week. Wi-Fi included.')
FROM public.users u WHERE u.id = p.owner_id AND u.email IN ('owner@relok.test', 'jignesh@relok.test') AND p.status <> 'deleted';

-- Owner Rahul: a mix of residents (one agreement ending soon, one overdue, ones not on Relok)
WITH mine AS (
  SELECT p.id, row_number() OVER (ORDER BY p.created_at) rn
  FROM public.properties p JOIN public.users u ON u.id = p.owner_id
  WHERE u.email = 'owner@relok.test' AND p.status <> 'deleted')
INSERT INTO public.property_residents (property_id, name, occupation, phone, move_in, lease_end, monthly_rent, deposit_paid, notes)
SELECT mine.id, r.name, r.occ, r.phone, current_date - r.since, current_date + r.ends, r.rent, r.dep, r.note
FROM mine JOIN (VALUES
  (1, 'Rohan Shah',  'Software engineer', '9898000001', 200,  25,  9000, 18000, 'Pays on the 1st by UPI.'),
  (1, 'Ankit Desai', 'MBA student',       '9898000002',  60, 300,  8500, 17000, 'Has a two-wheeler. Parking slot 2.'),
  (2, 'Pooja Nair',  'Nurse',             '9898000003', 400,  -5, 11000, 22000, 'Agreement lapsed, renewing verbally. Follow up.')
) r(rn, name, occ, phone, since, ends, rent, dep, note) ON r.rn = mine.rn;

-- Riya is on Relok, lives at Rahul's first place and has chosen to be shown on the listing
INSERT INTO public.property_residents (property_id, user_id, name, occupation, move_in, lease_end, monthly_rent, status, show_on_listing)
SELECT p.id, ru.id, 'Riya Shah', 'CA articleship trainee', current_date - 120, current_date + 240, 9500, 'active', true
FROM public.properties p JOIN public.users u ON u.id = p.owner_id AND u.email = 'owner@relok.test'
JOIN public.users ru ON ru.email = 'riya@relok.test'
WHERE p.status <> 'deleted' ORDER BY p.created_at LIMIT 1
ON CONFLICT DO NOTHING;

-- Arjun says he lives at Rahul's second place and is waiting for Rahul to confirm
INSERT INTO public.property_residents (property_id, user_id, name, occupation, status, requested_by_resident)
SELECT p.id, au.id, 'Arjun Mehta', 'MBA student', 'pending', true
FROM public.properties p JOIN public.users u ON u.id = p.owner_id AND u.email = 'owner@relok.test'
JOIN public.users au ON au.email = 'arjun@relok.test'
WHERE p.status <> 'deleted' ORDER BY p.created_at OFFSET 1 LIMIT 1
ON CONFLICT DO NOTHING;

-- Jignesh's first place: three residents
INSERT INTO public.property_residents (property_id, name, occupation, phone, move_in, monthly_rent, deposit_paid)
SELECT p.id, r.name, r.occ, r.phone, current_date - r.since, 7500, 7500
FROM (SELECT p.id FROM public.properties p JOIN public.users u ON u.id = p.owner_id AND u.email = 'jignesh@relok.test'
      WHERE p.status <> 'deleted' ORDER BY p.created_at LIMIT 1) p
CROSS JOIN (VALUES ('Kunal Joshi','Student, Nirma','9898000011',90), ('Smit Trivedi','Student, GLS','9898000012',150), ('Yash Modi','Intern','9898000013',30)) r(name, occ, phone, since);
COMMIT;
SQL

echo "Adding tenants who share the place they live in…"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q <<'SQL'
BEGIN;
-- Fatima (tenant) lists a room in the flat she rents. The trigger lists her as a resident, shown by default.
INSERT INTO public.properties (owner_id, title, description, monthly_rent, security_deposit, maintenance_fee, property_type, address, locality, city,
  latitude, longitude, bedrooms, bathrooms, furnished, available_from, gender_preference, food_preference, details, status)
SELECT u.id, 'Room in a friendly 2BHK, Vastrapur, flatmate wanted',
  'I rent this 2BHK with one other flatmate. The second bedroom is free from next month. We cook at home, keep it tidy and split bills equally.',
  7500, 7500, 500, 'Independent Room', 'Near Vastrapur Lake, Ahmedabad', 'Vastrapur', 'Ahmedabad', 23.0372, 72.529, 2, 1, 'Semi',
  current_date + 20, 'Female', 'Both',
  jsonb_build_object('kind','private_room','postedBy','tenant','occupancy','single',
    'residents', jsonb_build_object('count', 2, 'who', jsonb_build_array('women')),
    'landlordNote','Owner Mr. Shah lives on the ground floor. Easy to deal with, fixes things within a day. Rent goes to him by the 5th by UPI.',
    'services', jsonb_build_array('wifi','ro_water','housekeeping'),
    'servicesNote','Wi-Fi and drinking water included. Part-time maid shared, ₹400 each a month.',
    'bills','split','agreement', true),
  'active'
FROM public.users u WHERE u.email = 'fatima@relok.test'
AND NOT EXISTS (SELECT 1 FROM public.properties p WHERE p.owner_id = u.id AND p.status <> 'deleted');

-- Her current flatmate is on Relok too and agreed to be shown
INSERT INTO public.property_residents (property_id, user_id, name, occupation, move_in, status, show_on_listing)
SELECT p.id, nu.id, 'Nisha Parmar', 'Product designer', current_date - 300, 'active', true
FROM public.properties p JOIN public.users fu ON fu.id = p.owner_id AND fu.email = 'fatima@relok.test'
JOIN public.users nu ON nu.email = 'nisha@relok.test'
WHERE p.status <> 'deleted' ON CONFLICT DO NOTHING;

-- ------------------------------------------------------------ launch features (migration 024)
-- Staff two-step verification is OFF on a development project so the public demo passwords work.
-- Production must leave it on (the default): see docs/DEPLOYMENT.md.
INSERT INTO private.app_settings VALUES ('require_staff_mfa', 'off') ON CONFLICT (key) DO UPDATE SET value = 'off';

UPDATE public.users SET is_moderator = (email = 'moderator@relok.test') WHERE email LIKE '%@relok.test';

-- Paid listings (migration 025): demo payee settings, billing OFF so the demo behaves as before.
-- Turn it on to try the owner payment flow:  update private.app_settings set value = 'on' where key = 'billing';
INSERT INTO private.app_settings VALUES ('upi_id', 'relok@devbank'), ('upi_payee_name', 'Relok Demo'), ('billing', 'off')
  ON CONFLICT (key) DO UPDATE SET value = excluded.value;
DELETE FROM public.listing_payments WHERE owner_id IN (SELECT id FROM public.users WHERE email LIKE '%@relok.test');

DELETE FROM public.appeals  WHERE user_id IN (SELECT id FROM public.users WHERE email LIKE '%@relok.test');
DELETE FROM public.feedback WHERE user_id IN (SELECT id FROM public.users WHERE email LIKE '%@relok.test');
INSERT INTO public.appeals (user_id, message, created_at)
SELECT id, 'A former flatmate reported me after a rent dispute. We settled it and I can share the messages. Please review the suspension.', now() - interval '1 day'
FROM public.users WHERE email = 'suspended@relok.test';
INSERT INTO public.feedback (user_id, category, message, page, created_at)
SELECT u.id, c, m, pg, now() - make_interval(hours => h)
FROM (VALUES
  ('riya@relok.test',   'problem', 'The photo upload spinner never stops on my phone when I add more than ten photos.', '/post', 5),
  ('karan@relok.test',  'idea',    'Please add a filter for places within walking distance of Infocity.',               '/home', 30),
  ('tenant@relok.test', 'other',   'Great app. It would help to see how recently an owner replied.',                     '/chats', 70)
) f(email, c, m, pg, h) JOIN public.users u ON u.email = f.email;

-- Listings in every stage of the 30-day "still available?" cycle
UPDATE public.properties SET last_confirmed_at = now() - interval '25 days', renew_reminded_at = now() - interval '1 day'
 WHERE title LIKE 'Girls PG in Satell%' AND owner_id IN (SELECT id FROM public.users WHERE email LIKE '%@relok.test');                         -- reminded, pauses in 5 days
UPDATE public.properties SET status = 'paused', last_confirmed_at = now() - interval '33 days', auto_paused_at = now() - interval '3 days'
 WHERE title LIKE 'Premium studio near GIFT%' AND owner_id IN (SELECT id FROM public.users WHERE email LIKE '%@relok.test');                    -- paused automatically
UPDATE public.properties SET status = 'paused', filled_at = now() - interval '4 days'
 WHERE title LIKE 'Co-living for IT pro%' AND owner_id IN (SELECT id FROM public.users WHERE email LIKE '%@relok.test');                        -- rented
COMMIT;
SQL

echo "Adding more people, places of every kind and conversations…"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f scripts/seed-demo-more.sql
# Demo data for the features built in MASTER_PLAN.md phases 1-5 (visits, agreements, companies, brokers, plans…).
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f scripts/seed-demo-features.sql

echo "Uploading sample photos (needs internet; takes a minute)…"
DATABASE_URL="$DATABASE_URL" node scripts/seed-demo-photos.mjs

echo "Banning the suspended demo account in Supabase Auth (blocks sign-in)…"
SUSPENDED_ID=$(psql "$DATABASE_URL" -tAc "select id from auth.users where email = 'suspended@relok.test'")
curl -s -o /dev/null -w '  ban: HTTP %{http_code}\n' -X PUT "$URL/auth/v1/admin/users/$SUSPENDED_ID" \
  -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"ban_duration":"876000h"}'

echo
psql "$DATABASE_URL" -q -t <<'SQL'
SELECT format('Seeded: %s accounts, %s listings (%s visible), %s conversations, %s messages, %s reports',
  (SELECT count(*) FROM public.users WHERE email LIKE '%@relok.test'),
  (SELECT count(*) FROM public.properties p JOIN public.users u ON u.id = p.owner_id WHERE u.email LIKE '%@relok.test'),
  (SELECT count(*) FROM public.properties p JOIN public.users u ON u.id = p.owner_id WHERE u.email LIKE '%@relok.test' AND p.status='active' AND NOT p.moderation_hidden),
  (SELECT count(DISTINCT cp.conversation_id) FROM public.conversation_participants cp JOIN public.users u ON u.id = cp.user_id WHERE u.email LIKE '%@relok.test'),
  (SELECT count(*) FROM public.messages m JOIN public.users u ON u.id = m.sender_id WHERE u.email LIKE '%@relok.test'),
  (SELECT count(*) FROM public.reports r JOIN public.users u ON u.id = r.reporter_id WHERE u.email LIKE '%@relok.test'));
SQL

cat <<'TABLE'

Demo accounts (development only), sign in at http://localhost:3000/login
  ROLE       EMAIL                    PASSWORD            NOTES
  admin      admin@relok.test         Admin@Demo2026      lands on /admin
  tenant     tenant@relok.test        Tenant@Demo2026     Ahmedabad, 3 chats, 3 saved rooms
  tenant     riya@relok.test          Riya@Demo2026       Ahmedabad, CA trainee, vegetarian
  tenant     karan@relok.test         Karan@Demo2026      Gandhinagar, Infocity engineer
  tenant     meera@relok.test         Meera@Demo2026      Gandhinagar, IITGN scholar
  tenant     arjun@relok.test         Arjun@Demo2026      Ahmedabad, IIMA MBA, non-veg
  tenant     nisha@relok.test         Nisha@Demo2026      Ahmedabad, designer; lives in Fatima's flat; has blocked Mehul
  tenant     dev@relok.test           Dev@Demo2026        Gandhinagar, PDEU student
  tenant     fatima@relok.test        Fatima@Demo2026     Ahmedabad, teacher; lists the room in the flat she rents
  tenant     nirav@relok.test         Nirav@Demo2026      no preferences yet ("No score")
  tenant     fresh@relok.test         Fresh@Demo2026      not onboarded: opens the wizard, then "Verify your mobile number"
  owner      owner@relok.test         Owner@Demo2026      3 listings, 4 residents, a pending request, services
  owner      jignesh@relok.test       Jignesh@Demo2026    4 PG / hostel / flat listings, 3 residents; one asks to be confirmed
  owner      kavita@relok.test        Kavita@Demo2026     Gandhinagar flat + co-living (marked rented)
  owner      harsh@relok.test         Harsh@Demo2026      GIFT City studio (paused: not confirmed), 1 paused, 1 deleted
  owner      mehul@relok.test         Mehul@Demo2026      listing hidden by moderators
  suspended  suspended@relok.test     Suspended@Demo2026  sign-in refused; has an open appeal (Admin → Inbox)
  moderator  moderator@relok.test     Moderator@Demo2026  Moderation page: reports, members, listings, inbox; no analytics

  More roommates (all tenants, onboarded; password is Firstname@Demo2026)
  ishaan@relok.test      Ahmedabad, data analyst, night owl, non-veg; lives in a 2BHK and wants a flatmate
  zoya@relok.test        Ahmedabad, MSc student, girls only; has a bed free in a double-sharing room
  hetal@relok.test       Ahmedabad, HR manager, very tidy, vegetarian; wants to share a 1 or 2 BHK
  aman@relok.test        Gandhinagar, bank officer, vegetarian; has a room free in a 3BHK
  pooja@relok.test       Gandhinagar, night-shift nurse; needs a quiet room
  siddharth@relok.test   Ahmedabad, GTU student on a tight budget (3.5k to 6.5k)
  ananya@relok.test      Ahmedabad, architect, has a cat; pet-friendly room to let
  vikram@relok.test      Ahmedabad, freelance photographer, smoker, messy desk; Ishaan's flatmate
  tanvi@relok.test       Gandhinagar, intern, women-only co-living

  More owners
  bhavna@relok.test      Bhavna@Demo2026  women's hostel, studio, 3BHK in Thaltej / SG Highway / Gota
  sanjay@relok.test      Sanjay@Demo2026  row house, student rooms, PG and a listing with no photos (Gandhinagar)
TABLE
