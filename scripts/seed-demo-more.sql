-- More demo data: roommate types, every kind of place, tenant-posted "flatmate wanted" listings,
-- and richer listing details. Run by scripts/seed-demo.sh after the base seed (needs its accounts).
-- Photos are added afterwards by scripts/seed-demo-photos.mjs.
-- FOR DEVELOPMENT PROJECTS ONLY: it replaces demo content for @relok.test accounts.
BEGIN;

-- ============================================================ more people
CREATE TEMP TABLE more_people (
  email text, name text, role text, city text, locality text, gender text, occupation text, dob date, bio text, phone text,
  bmin int, bmax int, food text, smoke text, pets bool, clean int, noise int, guest text, agemin int, agemax int,
  gpref text, movein int, qstart time, qend time, chores text
) ON COMMIT DROP;

INSERT INTO more_people VALUES
 ('ishaan@relok.test','Ishaan Kapoor','tenant','Ahmedabad','Prahlad Nagar','Male','Data Analyst','1999-02-08',
  'Night owl who works late on dashboards. Gym every morning, cooks on weekends. Looking for a flatmate who is relaxed about noise.',NULL,
  9000,16000,'Non-Veg','Occasional',false,3,4,'Friends over on weekends are fine',22,32,'Male',10,'01:00','09:00','Dishes the same day, bins on alternate days'),
 ('zoya@relok.test','Zoya Khan','tenant','Ahmedabad','Navrangpura','Female','MSc Student, Gujarat University','2002-07-19',
  'Second-year MSc. Studies in the library most days. Happy to share a room if the other girls are tidy and quiet after 10pm.',NULL,
  4000,8000,'Both','Not Allowed',false,4,2,'Only female guests, daytime',19,26,'Female',5,'22:00','06:00','Rota for cleaning, shared groceries'),
 ('hetal@relok.test','Hetal Vyas','tenant','Ahmedabad','Satellite','Female','HR Manager','1995-10-11',
  'Calm, organised and out by 8:30. Prefer a 1 or 2 BHK shared with one other working woman. Pure vegetarian kitchen please.','+91 98240 77001',
  14000,24000,'Veg','Not Allowed',false,5,1,'Rarely, with notice',26,36,'Female',30,'22:00','07:00','Weekly deep clean split evenly'),
 ('aman@relok.test','Aman Verma','tenant','Gandhinagar','Sector 11','Male','Bank Officer, Secretariat Branch','1992-12-03',
  'Posted in Gandhinagar for the last two years. Early riser, walks in the evening. Looking for a quiet vegetarian household.',NULL,
  10000,18000,'Veg','Not Allowed',false,4,2,'Family visits only',27,40,'Male',15,'22:30','06:00','Takes turns with groceries and bills'),
 ('pooja@relok.test','Pooja Rathod','tenant','Gandhinagar','Kudasan','Female','Staff Nurse (night shifts)','1996-05-25',
  'Work rotating shifts at a hospital, so I sleep in the day sometimes. Need a quiet room and flatmates who do not mind that.',NULL,
  7000,12000,'Non-Veg','Not Allowed',false,4,1,'Ask first',24,34,'Female',20,'09:00','15:00','Own kitchen shelf, no shared cooking'),
 ('siddharth@relok.test','Siddharth Rao','tenant','Ahmedabad','Chandkheda','Male','B.Tech Student, GTU','2003-03-30',
  'Third-year engineering student. Cricket and gaming, loud only on match days. Looking for a cheap shared room near GTU.',NULL,
  3500,6500,'Both','Occasional',false,2,5,'Friends can visit anytime',19,25,'Male',7,NULL,NULL,'Share chores, split the Wi-Fi'),
 ('ananya@relok.test','Ananya Iyer','tenant','Ahmedabad','Bodakdev','Female','Architect','1994-09-14',
  'Practice from home two days a week. Two plants, one cat, lots of sketchbooks. Looking for a flatmate who loves animals.','+91 99250 88112',
  15000,26000,'Both','Not Allowed',true,4,3,'Weekends, up to 4 people',25,35,'Female',25,'23:00','07:00','Alternate weeks for kitchen and bathroom'),
 ('vikram@relok.test','Vikram Chauhan','tenant','Ahmedabad','Vastrapur','Male','Freelance Photographer','1989-11-02',
  'Shoots weddings, so I am away most weekends and up late editing. Smoker, but only on the balcony. Easy-going, messy desk, clean kitchen.',NULL,
  12000,20000,'Non-Veg','Allowed',false,2,4,'Anytime, I am usually out',28,42,'Any',12,NULL,NULL,'Each cleans what they use'),
 ('tanvi@relok.test','Tanvi Pandya','tenant','Gandhinagar','Sector 21','Female','Content Writer (intern)','2001-01-21',
  'Interning at a media house in Infocity. Reads a lot, cooks simple Gujarati food. Want a safe place with other women.',NULL,
  6000,10000,'Veg','Not Allowed',false,4,2,'Female friends only',20,28,'Female',3,'22:00','06:30','Rota for the kitchen'),
 ('bhavna@relok.test','Bhavna Shah','owner','Ahmedabad','Thaltej','Female','Hostel and Flat Owner','1983-03-09',
  'Run a women-only hostel in Thaltej and rent flats around SG Highway. Safety and cleanliness first.','+91 98250 55506',
  NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL),
 ('sanjay@relok.test','Sanjay Rathod','owner','Gandhinagar','Koba','Male','Landlord','1978-08-16',
  'Own houses and PG buildings in Koba, Raysan and Sector 28, mostly for students and families. Same tenants for years.','+91 98250 55507',
  NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);

CREATE TEMP TABLE people ON COMMIT DROP AS
SELECT m.*, u.id AS uid, p.id AS pid
FROM more_people m JOIN auth.users u ON u.email = m.email JOIN public.profiles p ON p.user_id = u.id;

DO $$ BEGIN
  IF (SELECT count(*) FROM people) <> (SELECT count(*) FROM more_people) THEN
    RAISE EXCEPTION 'Some new demo accounts are missing. Run scripts/seed-demo.sh (it creates them first).';
  END IF;
END $$;

-- Re-running must not duplicate chats between the new people (the base seed only clears chats of its own people).
DELETE FROM public.conversations c WHERE EXISTS (
  SELECT 1 FROM public.conversation_participants cp WHERE cp.conversation_id = c.id AND cp.user_id IN (SELECT uid FROM people));

UPDATE public.users u SET role = d.role::user_role, is_active = true FROM people d WHERE u.id = d.uid;

UPDATE public.profiles p SET
  full_name = d.name, city = d.city, locality = d.locality, gender = d.gender::gender_preference,
  occupation = d.occupation, date_of_birth = d.dob, bio = d.bio, phone = d.phone,
  onboarded_at = CASE WHEN d.role = 'tenant' THEN now() - interval '12 days' END
FROM people d WHERE p.id = d.pid;

DELETE FROM public.user_preferences WHERE profile_id IN (SELECT pid FROM people);
INSERT INTO public.user_preferences (profile_id, budget_min, budget_max, move_in_date, food_preference, smoking_preference, pets_allowed,
  cleanliness_level, noise_tolerance, guest_policy, age_range_min, age_range_max, gender_preference)
SELECT pid, bmin, bmax, current_date + movein, food::food_preference, smoke::smoking_preference, pets, clean, noise, guest, agemin, agemax, gpref::gender_preference
FROM people WHERE clean IS NOT NULL;

DELETE FROM public.house_rules WHERE profile_id IN (SELECT pid FROM people);
INSERT INTO public.house_rules (profile_id, quiet_hours_start, quiet_hours_end, visitors_allowed, overnight_guests, chores)
SELECT pid, qstart, qend, true, (guest ILIKE '%weekend%' OR guest ILIKE '%anytime%'), chores FROM people WHERE clean IS NOT NULL;

-- ===================================== richer details on the places from the base seed
-- (kind, sharing, bathroom, kitchen, building, bills, brokerage, nearby…). Merged over what is there.
UPDATE public.properties p SET details = coalesce(p.details, '{}'::jsonb) || x.d::jsonb
FROM (VALUES
 ('Sunny private room in Bodakdev%', '{"kind":"private_room","postedBy":"owner","residents":{"count":1,"who":["working_men"]},"bathroom":"attached","kitchen":"shared","building":"apartment","floor":"3rd","lift":true,"bills":"extra_actual","suitableFor":["professionals"],"nearby":["office_hub","market","mall"],"brokerage":"none","agreement":true}'),
 ('Entire 2BHK near Vastrapur%', '{"kind":"flat","layout":"2bhk","postedBy":"owner","building":"society","floor":"5th","lift":true,"bills":"extra_actual","suitableFor":["professionals","families","couples"],"nearby":["park_gym","market","bus_stop"],"brokerage":"applies","agreement":true}'),
 ('Budget room near GTU%', '{"kind":"private_room","postedBy":"owner","residents":{"count":3,"who":["owner_lives_here"]},"bathroom":"shared_one","kitchen":"shared","building":"house","bills":"included","suitableFor":["students"],"nearby":["college","bus_stop","market"],"brokerage":"none","agreement":false}'),
 ('Girls PG in Satellite%', '{"kind":"pg","postedBy":"owner","occupancy":"double","meals":["breakfast","dinner"],"bathroom":"common","kitchen":"meals_only","building":"apartment","bills":"included","suitableFor":["students","professionals"],"nearby":["brts","market","mall"],"brokerage":"none","agreement":true}'),
 ('Boys PG near CG Road%', '{"kind":"pg","postedBy":"owner","occupancy":"triple","meals":["breakfast","lunch","dinner"],"bathroom":"common","kitchen":"meals_only","building":"apartment","bills":"included","suitableFor":["students"],"nearby":["college","market","bus_stop"],"brokerage":"none","agreement":false}'),
 ('Working men%hostel in Maninagar%', '{"kind":"hostel","postedBy":"owner","occupancy":"quad_plus","meals":["breakfast","lunch","dinner"],"bathroom":"common","kitchen":"meals_only","bills":"included","suitableFor":["professionals"],"nearby":["railway","bus_stop","market"],"brokerage":"none","agreement":false}'),
 ('Pet-friendly 1BHK in Bopal%', '{"kind":"flat","layout":"1bhk","postedBy":"owner","building":"society","floor":"4th","lift":true,"bills":"extra_fixed","suitableFor":["couples","professionals"],"nearby":["park_gym","mall","market"],"brokerage":"applies","agreement":true}'),
 ('1BHK flat in Gandhinagar Sector 7%', '{"kind":"flat","layout":"1bhk","postedBy":"manager","building":"apartment","floor":"2nd","lift":false,"bills":"included","suitableFor":["professionals","families"],"nearby":["market","bus_stop","hospital"],"brokerage":"none","agreement":true}'),
 ('Co-living for IT professionals%', '{"kind":"coliving","postedBy":"manager","occupancy":"double","meals":["breakfast"],"bathroom":"attached","kitchen":"shared","building":"society","bills":"included","suitableFor":["professionals"],"nearby":["office_hub","metro","market"],"brokerage":"none","agreement":true,"services":["wifi","housekeeping","power_backup","security"],"servicesNote":"Wi-Fi, weekly housekeeping and power backup included. Breakfast is on the house."}'),
 ('Premium studio near GIFT%', '{"kind":"flat","layout":"studio","postedBy":"owner","building":"apartment","floor":"11th","lift":true,"bills":"extra_actual","suitableFor":["professionals","couples"],"nearby":["metro","office_hub","mall"],"brokerage":"applies","agreement":true}'),
 ('Room for rent in Kudasan%', '{"kind":"private_room","postedBy":"owner","residents":{"count":3,"who":["family"]},"bathroom":"attached","kitchen":"shared","building":"house","bills":"included","suitableFor":["professionals"],"nearby":["market","bus_stop"],"brokerage":"none","agreement":true}'),
 ('Room in Sargasan%', '{"kind":"private_room","postedBy":"owner","building":"row_house"}'),
 ('Luxury 3BHK flat at throwaway%', '{"kind":"flat","layout":"3bhk","postedBy":"manager","building":"society","brokerage":"applies"}')
) x(t, d) WHERE p.title LIKE x.t
  AND p.owner_id IN (SELECT id FROM public.users WHERE email LIKE '%@relok.test');

-- ======================================================== more places to rent
CREATE TEMP TABLE more_listings (
  owner_email text, title text, descr text, rent int, dep int, maint int, ptype text, address text, locality text, city text,
  lat float8, lng float8, beds int, baths int, balcony bool, parking bool, furnished text, size int, avail_in int,
  gender text, smoking bool, pets bool, food text, age_days int, amenities text[], details jsonb
) ON COMMIT DROP;

INSERT INTO more_listings VALUES
 -- ---- Ahmedabad: owners
 ('bhavna@relok.test','Fully furnished studio near SG Highway',
  'Compact studio with a built-in wardrobe, work desk and kitchenette. Five minutes to the BRTS stop and the SG Highway offices. Quiet building with 24x7 security and a lift.',
  16500,33000,1000,'Apartment','Unit 304, Skyline Studios, Near Thaltej Cross Road','SG Highway','Ahmedabad',23.0782,72.5081,1,1,true,false,'Full',380,6,
  'Any',false,false,'Both',3,ARRAY['WiFi','AC','Fridge','Microwave','Wardrobe','Study Table','Security','CCTV','Power Backup'],
  '{"kind":"flat","layout":"studio","postedBy":"owner","building":"apartment","floor":"3rd","lift":true,"bills":"extra_actual","suitableFor":["professionals","couples"],"nearby":["brts","office_hub","mall"],"brokerage":"none","agreement":true}'),
 ('bhavna@relok.test','Women students'' hostel in Thaltej, meals included',
  'Safe hostel for women students and interns. Four-bed rooms with lockers, three vegetarian meals a day, biometric entry and a lady warden. Study hall open until midnight.',
  6500,6500,NULL,'Hostel','Plot 12, Thaltej Shilaj Road','Thaltej','Ahmedabad',23.0518,72.5042,8,4,false,false,'Semi',NULL,0,
  'Female',false,false,'Veg',25,ARRAY['WiFi','Geyser','Housekeeping','CCTV','Security','Wardrobe','Study Table','Washing Machine'],
  '{"kind":"hostel","postedBy":"owner","occupancy":"quad_plus","meals":["breakfast","lunch","dinner"],"bathroom":"common","kitchen":"meals_only","bills":"included","suitableFor":["students"],"nearby":["college","bus_stop","hospital"],"brokerage":"none","agreement":false,"services":["tiffin","laundry","housekeeping","security"],"servicesNote":"Meals and housekeeping are in the rent. Laundry ₹150 a week."}'),
 ('bhavna@relok.test','3 BHK family flat in Gota, pets welcome',
  'Spacious 3 BHK on the 6th floor of a gated society with a kids'' play area and a clubhouse. Each bedroom has an attached bathroom. Ideal for a family or three friends sharing.',
  24000,72000,2200,'Apartment','Block C-601, Shivalik Greens, Gota Road','Gota','Ahmedabad',23.0991,72.5412,3,3,true,true,'Semi',1450,15,
  'Any',false,true,'Both',6,ARRAY['WiFi','AC','Balcony','Parking','Power Backup','Security','Gym','CCTV','Wardrobe','Geyser'],
  '{"kind":"flat","layout":"3bhk","postedBy":"owner","building":"society","floor":"6th","lift":true,"bills":"extra_actual","suitableFor":["families","professionals"],"nearby":["market","hospital","bus_stop"],"brokerage":"applies","agreement":true}'),
 ('jignesh@relok.test','Double-sharing AC PG for working men in Paldi',
  'Air-conditioned double rooms with attached bathrooms near Paldi Chowk. Dinner and breakfast included, laundry twice a week, RO water and a common TV lounge.',
  9500,9500,NULL,'PG','7, Sunrise Complex, Near Paldi Cross Road','Paldi','Ahmedabad',23.0108,72.5594,6,6,false,false,'Full',NULL,2,
  'Male',false,false,'Both',11,ARRAY['WiFi','AC','Washing Machine','Geyser','Housekeeping','Laundry Service','TV','Wardrobe','CCTV'],
  '{"kind":"pg","postedBy":"owner","occupancy":"double","meals":["breakfast","dinner"],"bathroom":"attached","kitchen":"meals_only","building":"apartment","bills":"included","suitableFor":["professionals"],"nearby":["bus_stop","market","hospital"],"brokerage":"none","agreement":true,"services":["tiffin","laundry","housekeeping","wifi","ro_water"],"servicesNote":"Breakfast and dinner in the rent. Lunch tiffin ₹2,200 a month."}'),
 ('jignesh@relok.test','Quiet single room in an Ellisbridge heritage flat',
  'Large single room with high ceilings in an old pol-style flat, renovated inside. The owner''s family lives on the same floor. Walk to the river front and Law Garden.',
  12000,24000,NULL,'Independent Room','Block 4, Swami Vivekanand Society, Ellisbridge','Ellisbridge','Ahmedabad',23.0228,72.5712,1,1,true,false,'Semi',NULL,9,
  'Any',false,false,'Veg',18,ARRAY['WiFi','Geyser','Wardrobe','Balcony','Study Table'],
  '{"kind":"private_room","postedBy":"owner","residents":{"count":4,"who":["family","owner_lives_here"]},"bathroom":"attached","kitchen":"no_cooking","building":"apartment","floor":"1st","lift":false,"bills":"included","suitableFor":["professionals","students"],"nearby":["bus_stop","market","hospital"],"brokerage":"none","agreement":true}'),
 ('owner@relok.test','1 RK for one person near Nirma University',
  'Neat 1 RK with a separate kitchen platform and bathroom. Fully independent, own entry. Hot water, Wi-Fi and a washing machine in the building.',
  9500,19000,500,'Apartment','Flat 12, Ananta Residency, Near Nirma University','SG Highway','Ahmedabad',23.1285,72.5415,1,1,false,true,'Semi',320,4,
  'Any',false,false,'Both',7,ARRAY['WiFi','Geyser','Washing Machine','Parking','Wardrobe','Security'],
  '{"kind":"flat","layout":"1rk","postedBy":"owner","building":"apartment","floor":"1st","lift":false,"bills":"extra_actual","suitableFor":["students","professionals"],"nearby":["college","bus_stop","market"],"brokerage":"none","agreement":true,"services":["wifi","ro_water"],"servicesNote":"Wi-Fi and RO drinking water included."}'),
 ('owner@relok.test','4 BHK bungalow in Bopal, share with housemates',
  'Row-house style bungalow with a garden and a two-car porch. Four bedrooms over two floors, large kitchen, terrace. Rent is for the whole house; suitable for a group or a joint family.',
  55000,165000,3000,'Apartment','Plot 41, Kaveri Row Houses, Bopal Ambli Road','Bopal','Ahmedabad',23.0341,72.4639,4,4,true,true,'Full',2400,20,
  'Any',false,true,'Both',2,ARRAY['WiFi','AC','Fridge','Washing Machine','Parking','Balcony','Power Backup','Security','Dining Table','Sofa','TV'],
  '{"kind":"house","layout":"4bhk_plus","postedBy":"owner","building":"row_house","floor":"Ground + 1","lift":false,"bills":"extra_actual","suitableFor":["families","professionals"],"nearby":["park_gym","mall","market"],"brokerage":"applies","agreement":true}'),
 -- ---- Gandhinagar: owners
 ('sanjay@relok.test','Independent 3 BHK row house in Koba',
  'Two-storey 3 BHK row house with a small garden and covered parking. Semi-furnished with wardrobes and a modular kitchen. Peaceful lane, five minutes to Koba circle.',
  26000,78000,NULL,'Apartment','Row house 22, Shree Residency, Koba','Koba','Gandhinagar',23.1485,72.6052,3,3,true,true,'Semi',1500,12,
  'Any',false,true,'Both',9,ARRAY['WiFi','Parking','Wardrobe','Geyser','Power Backup','Balcony','Dining Table'],
  '{"kind":"house","layout":"3bhk","postedBy":"owner","building":"row_house","floor":"Ground + 1","lift":false,"bills":"extra_actual","suitableFor":["families"],"nearby":["market","hospital","bus_stop"],"brokerage":"none","agreement":true}'),
 ('sanjay@relok.test','Double-sharing room for students near PDEU',
  'Two students share a large furnished room with two beds, two study tables and cupboards. Mess available next door. Bus to PDEU and GNLU stops at the lane.',
  4500,4500,NULL,'Co-Living','House 9, Raysan Village Road','Raysan','Gandhinagar',23.1575,72.6641,2,2,false,false,'Semi',NULL,3,
  'Male',false,false,'Both',20,ARRAY['WiFi','Geyser','Study Table','Wardrobe','Washing Machine'],
  '{"kind":"shared_room","postedBy":"owner","occupancy":"double","residents":{"count":2,"who":["students_boys"]},"bathroom":"shared_one","kitchen":"shared","building":"house","bills":"included","suitableFor":["students"],"nearby":["college","bus_stop","market"],"brokerage":"none","agreement":false}'),
 ('sanjay@relok.test','Boys PG in Sector 28 with unlimited meals',
  'Triple-sharing rooms, unlimited home-style vegetarian meals, filtered water and a tidy common area. Reading room open 24 hours. Ten minutes to GEC and the Sector 28 market.',
  6000,6000,NULL,'PG','Plot 114, Sector 28','Sector 28','Gandhinagar',23.2005,72.6603,5,3,false,false,'Semi',NULL,0,
  'Male',false,false,'Veg',35,ARRAY['WiFi','Geyser','Housekeeping','Washing Machine','Study Table','CCTV'],
  '{"kind":"pg","postedBy":"owner","occupancy":"triple","meals":["breakfast","lunch","dinner"],"bathroom":"common","kitchen":"meals_only","building":"house","bills":"included","suitableFor":["students"],"nearby":["college","market","bus_stop"],"brokerage":"none","agreement":false,"services":["tiffin","housekeeping","ro_water","laundry"],"servicesNote":"Meals in the rent. Laundry ₹300 a month."}'),
 ('sanjay@relok.test','Quiet room in Sector 28, photos coming soon',
  'Newly listed furnished room on the first floor of a family home. Photos will be added this week; call to see it. Prefers a working person or a student who keeps regular hours.',
  8000,16000,NULL,'Independent Room','Plot 77, Sector 28','Sector 28','Gandhinagar',23.2012,72.6595,1,1,false,false,'Semi',NULL,5,
  'Any',false,false,'Veg',0,ARRAY['WiFi','Geyser','Wardrobe'],
  '{"kind":"private_room","postedBy":"owner","residents":{"count":3,"who":["family"]},"bathroom":"shared_one","kitchen":"shared","building":"house","floor":"1st","lift":false,"bills":"included","suitableFor":["professionals","students"],"brokerage":"none","agreement":true}'),
 ('kavita@relok.test','Private room with attached bath, Sector 11',
  'Large room with its own bathroom and balcony in a gated apartment near the Secretariat. Shared kitchen with one other working professional. Metro and bus within walking distance.',
  11000,22000,600,'Independent Room','Flat 302, Shanti Apartments, Sector 11','Sector 11','Gandhinagar',23.2302,72.6498,2,2,true,true,'Full',NULL,8,
  'Any',false,false,'Both',5,ARRAY['WiFi','AC','Balcony','Parking','Washing Machine','Security','Wardrobe','Fridge'],
  '{"kind":"private_room","postedBy":"manager","residents":{"count":1,"who":["working_men"]},"bathroom":"attached","kitchen":"shared","building":"apartment","floor":"3rd","lift":true,"bills":"extra_fixed","suitableFor":["professionals"],"nearby":["bus_stop","market","hospital"],"brokerage":"none","agreement":true}'),
 ('kavita@relok.test','Women-only co-living at Infocity',
  'Single and double rooms for working women in a managed co-living space. Lounge, shared kitchen, housekeeping and 24x7 security. A short auto ride to the Infocity towers.',
  13500,13500,NULL,'Co-Living','Block D, Infocity Road, Near Infocity Circle','Infocity','Gandhinagar',23.2046,72.6345,4,3,false,true,'Full',NULL,1,
  'Female',false,false,'Both',14,ARRAY['WiFi','AC','Washing Machine','Fridge','Housekeeping','Gym','CCTV','Security','Power Backup','Wardrobe'],
  '{"kind":"coliving","postedBy":"manager","occupancy":"single","meals":["breakfast","dinner"],"bathroom":"attached","kitchen":"shared","building":"society","bills":"included","suitableFor":["professionals"],"nearby":["office_hub","market","hospital"],"brokerage":"none","agreement":true,"services":["wifi","housekeeping","security","power_backup"],"servicesNote":"Breakfast and dinner on weekdays are included."}'),
 ('harsh@relok.test','Premium 2 BHK with a pool view at GIFT City',
  'Corner 2 BHK on a high floor with a view of the central park. Modular kitchen, both bedrooms air-conditioned, clubhouse with pool and gym. Walkable to the GIFT City metro.',
  38000,114000,3500,'Apartment','Unit 2204, Gift Crest, GIFT City Road','GIFT City','Gandhinagar',23.1618,72.6848,2,2,true,true,'Full',1180,25,
  'Any',false,false,'Both',3,ARRAY['WiFi','AC','Fridge','Microwave','TV','Sofa','Gym','Swimming Pool','Parking','Security','CCTV','Power Backup','Washing Machine'],
  '{"kind":"flat","layout":"2bhk","postedBy":"owner","building":"society","floor":"22nd","lift":true,"bills":"extra_actual","suitableFor":["professionals","couples","families"],"nearby":["metro","office_hub","mall"],"brokerage":"applies","agreement":true}');

-- Tenants who live in a place and look for a flatmate (a person may have one of these at a time)
INSERT INTO more_listings VALUES
 ('ishaan@relok.test','Flatmate wanted: own room in a 2 BHK, Prahlad Nagar',
  'I live here with one flatmate. The second bedroom is free from next month. Walkable to the Prahlad Nagar garden and the SG Highway offices. We split Wi-Fi and the maid, and keep common areas clean.',
  9500,19000,500,'Independent Room','Near Prahlad Nagar Garden, Ahmedabad','Prahlad Nagar','Ahmedabad',23.0124,72.5097,2,2,true,true,'Semi',NULL,25,
  'Male',false,false,'Both',2,ARRAY['WiFi','AC','Washing Machine','Parking','Balcony','Fridge'],
  '{"kind":"private_room","postedBy":"tenant","residents":{"count":2,"who":["working_men"]},"bathroom":"shared_one","kitchen":"shared","building":"society","floor":"4th","lift":true,"bills":"extra_actual","suitableFor":["professionals"],"nearby":["office_hub","park_gym","market"],"landlordNote":"Landlord lives in another city and is responsive on WhatsApp. Agreement for 11 months, rent due on the 5th.","agreement":true,"services":["wifi","housekeeping"],"servicesNote":"Wi-Fi in the rent. Maid ₹500 a month each."}'),
 ('zoya@relok.test','Bed in a girls'' double-sharing room near CG Road',
  'One bed free in a room I share with another student. Fully furnished, attached washroom, walking distance to CG Road and Gujarat University. We keep quiet hours after 10pm.',
  4500,4500,NULL,'Co-Living','Gulbai Tekra, Navrangpura, Ahmedabad','Navrangpura','Ahmedabad',23.0399,72.5588,2,1,false,false,'Semi',NULL,5,
  'Female',false,false,'Both',3,ARRAY['WiFi','Geyser','Study Table','Wardrobe','Washing Machine'],
  '{"kind":"shared_room","postedBy":"tenant","occupancy":"double","residents":{"count":2,"who":["students_girls"]},"bathroom":"attached","kitchen":"shared","building":"apartment","floor":"2nd","lift":false,"bills":"included","suitableFor":["students"],"nearby":["college","bus_stop","market"],"landlordNote":"Aunty on the ground floor is the owner. Strict about male visitors, otherwise very kind.","agreement":false}'),
 ('aman@relok.test','Room in a vegetarian 3 BHK, Sector 11 Gandhinagar',
  'Third flatmate needed in a calm 3 BHK near the Secretariat. Strictly vegetarian kitchen, no smoking, no loud parties. Prefer a government or bank employee.',
  7500,15000,NULL,'Independent Room','Sector 11 Housing Colony, Gandhinagar','Sector 11','Gandhinagar',23.2297,72.6503,3,2,true,false,'Semi',NULL,18,
  'Male',false,false,'Veg',4,ARRAY['WiFi','Geyser','Balcony','Wardrobe','Fridge','Washing Machine'],
  '{"kind":"private_room","postedBy":"tenant","residents":{"count":2,"who":["working_men"]},"bathroom":"shared_one","kitchen":"shared","building":"apartment","floor":"2nd","lift":false,"bills":"extra_actual","suitableFor":["professionals"],"nearby":["market","bus_stop","hospital"],"landlordNote":"Government quarters leased through a relative; the owner lives abroad and his brother handles repairs.","agreement":true}'),
 ('ananya@relok.test','Pet-friendly private room in an architect''s 2 BHK',
  'Light-filled room with a balcony in my 2 BHK. I have a friendly cat and plants everywhere, so you should like animals. I work from home Mondays and Thursdays.',
  13000,26000,700,'Independent Room','Near Sindhu Bhavan Road, Bodakdev, Ahmedabad','Bodakdev','Ahmedabad',23.0398,72.5099,2,2,true,true,'Full',NULL,30,
  'Female',false,true,'Both',1,ARRAY['WiFi','AC','Balcony','Washing Machine','Parking','Fridge','Sofa','Wardrobe'],
  '{"kind":"private_room","postedBy":"tenant","residents":{"count":1,"who":["working_women"]},"bathroom":"attached","kitchen":"shared","building":"society","floor":"5th","lift":true,"bills":"extra_actual","suitableFor":["professionals"],"nearby":["office_hub","mall","park_gym"],"landlordNote":"Owner is a retired couple on the same floor. Sweet, but prefer 11-month agreement renewals.","agreement":true,"services":["wifi","housekeeping"],"servicesNote":"Wi-Fi in the rent. Cleaning twice a week, ₹300 a month each."}');

-- ---- Gandhinagar focus: places across the sectors and the suburbs around the city
INSERT INTO more_listings VALUES
 ('kavita@relok.test', 'Girls PG near the Sector 3 market, home-style meals', 'Quiet PG for women working in the Secretariat and nearby offices. Double rooms, two meals a day, geyser and a warden on site. Ten minutes walk to the Sector 3 shopping centre.', 6500, 6500, NULL, 'PG', 'Plot 41, Sector 3 Shopping Centre Road', 'Sector 3', 'Gandhinagar', 23.2, 72.65, 4, 2, false, false, 'Semi', NULL, 2, 'Female', false, false, 'Veg', 10, ARRAY['WiFi','Geyser','Housekeeping','Washing Machine','CCTV','Wardrobe'], '{"kind": "pg", "postedBy": "manager", "occupancy": "double", "meals": ["breakfast", "dinner"], "bathroom": "common", "kitchen": "meals_only", "building": "house", "bills": "included", "suitableFor": ["professionals", "students"], "nearby": ["market", "bus_stop", "hospital"], "brokerage": "none", "agreement": true}'::jsonb),
 ('kavita@relok.test', '1 BHK for government staff, Sector 5, near Sachivalaya', 'Neat first-floor 1 BHK within a short ride of the Secretariat. Fully fenced society with parking and a park. Suitable for a single officer or a couple.', 11000, 22000, 600, 'Apartment', 'Flat 14, Sector 5 Housing Board Colony', 'Sector 5', 'Gandhinagar', 23.2, 72.65, 1, 1, true, true, 'Semi', 560, 6, 'Any', false, false, 'Both', 8, ARRAY['WiFi','Geyser','Parking','Balcony','Power Backup','Security'], '{"kind": "flat", "layout": "1bhk", "postedBy": "manager", "building": "apartment", "floor": "1st", "lift": false, "bills": "included", "suitableFor": ["professionals", "couples"], "nearby": ["market", "bus_stop", "hospital"], "brokerage": "none", "agreement": true}'::jsonb),
 ('sanjay@relok.test', 'Room in a quiet house, Sector 8', 'Ground-floor room in a family house on a quiet tree-lined lane. Separate entrance, attached bathroom, and breakfast on request. Close to Sarita Udyan for morning walks.', 6500, 13000, NULL, 'Independent Room', 'House 118/2, Sector 8', 'Sector 8', 'Gandhinagar', 23.2, 72.65, 1, 1, false, true, 'Semi', NULL, 4, 'Any', false, false, 'Veg', 12, ARRAY['WiFi','Geyser','Wardrobe','Parking'], '{"kind": "private_room", "postedBy": "owner", "residents": {"count": 3, "who": ["family", "owner_lives_here"]}, "bathroom": "attached", "kitchen": "shared", "building": "house", "bills": "included", "suitableFor": ["professionals", "students"], "nearby": ["park_gym", "market", "bus_stop"], "brokerage": "none", "agreement": true, "services": ["tiffin", "laundry"], "servicesNote": "Tiffin ₹2,800 a month. Laundry ₹200 a week."}'::jsonb),
 ('kavita@relok.test', '2 BHK near Civil Hospital, Sector 12', 'Airy 2 BHK on the second floor, five minutes from the Civil Hospital and the bus stand. Good for doctors, nurses and families. Covered parking and a lift.', 17000, 34000, 800, 'Apartment', 'Flat 205, Shreeji Apartments, Sector 12', 'Sector 12', 'Gandhinagar', 23.2, 72.65, 2, 2, true, true, 'Semi', 980, 10, 'Any', false, true, 'Both', 6, ARRAY['WiFi','Geyser','Parking','Balcony','Security','Power Backup','Wardrobe'], '{"kind": "flat", "layout": "2bhk", "postedBy": "manager", "building": "apartment", "floor": "2nd", "lift": true, "bills": "extra_actual", "suitableFor": ["families", "professionals"], "nearby": ["hospital", "bus_stop", "market"], "brokerage": "applies", "agreement": true}'::jsonb),
 ('sanjay@relok.test', 'Boys PG near Gandhinagar Capital station, Sector 15', 'Triple-sharing rooms with study tables, meals and filtered water. Walk to the Gandhinagar Capital railway station and the Mahatma Mandir area.', 5500, 5500, NULL, 'PG', 'Plot 9, Sector 15', 'Sector 15', 'Gandhinagar', 23.2, 72.65, 4, 2, false, false, 'Semi', NULL, 0, 'Male', false, false, 'Veg', 22, ARRAY['WiFi','Geyser','Study Table','Housekeeping','Washing Machine'], '{"kind": "pg", "postedBy": "owner", "occupancy": "triple", "meals": ["breakfast", "lunch", "dinner"], "bathroom": "common", "kitchen": "meals_only", "building": "house", "bills": "included", "suitableFor": ["students", "professionals"], "nearby": ["railway", "bus_stop", "market"], "brokerage": "none", "agreement": false, "services": ["tiffin", "housekeeping", "ro_water"], "servicesNote": "Meals included. RO water in every corridor."}'::jsonb),
 ('harsh@relok.test', 'Furnished 1 RK in Sector 16', 'Compact furnished 1 RK for one person: bed, wardrobe, small fridge and a gas stove. Fibre internet available. Minutes from the Sector 16 market and the Vidhan Sabha.', 7500, 15000, 300, 'Apartment', 'Shop-cum-flat 6, Sector 16', 'Sector 16', 'Gandhinagar', 23.2, 72.65, 1, 1, false, false, 'Full', 300, 3, 'Any', false, false, 'Both', 5, ARRAY['WiFi','Fridge','Wardrobe','Geyser','Study Table'], '{"kind": "flat", "layout": "1rk", "postedBy": "owner", "building": "apartment", "floor": "1st", "lift": false, "bills": "extra_actual", "suitableFor": ["professionals", "students"], "nearby": ["market", "bus_stop", "hospital"], "brokerage": "none", "agreement": true}'::jsonb),
 ('sanjay@relok.test', 'Bed in a shared room for trainees, Sector 17', 'Two trainees share a furnished room with two beds and two cupboards. Wi-Fi and cleaning included. Short walk to the offices and the Sector 17 bus stop.', 3800, 3800, NULL, 'Co-Living', 'House 36, Sector 17', 'Sector 17', 'Gandhinagar', 23.2, 72.65, 2, 1, false, false, 'Semi', NULL, 1, 'Male', false, false, 'Both', 16, ARRAY['WiFi','Geyser','Study Table','Wardrobe'], '{"kind": "shared_room", "postedBy": "owner", "occupancy": "double", "residents": {"count": 2, "who": ["working_men"]}, "bathroom": "shared_one", "kitchen": "shared", "building": "house", "bills": "included", "suitableFor": ["professionals", "students"], "nearby": ["bus_stop", "market"], "brokerage": "none", "agreement": false}'::jsonb),
 ('harsh@relok.test', 'Spacious 3 BHK near Akshardham, Sector 19', 'Large 3 BHK on the fourth floor, a few minutes from the Akshardham metro station. Three balconies, lift, covered parking and a clubhouse. Good for a family or three flatmates.', 21000, 63000, 1500, 'Apartment', 'Flat 402, near Akshardham, Sector 19', 'Sector 19', 'Gandhinagar', 23.2, 72.65, 3, 3, true, true, 'Semi', 1350, 14, 'Any', false, true, 'Both', 3, ARRAY['WiFi','AC','Parking','Balcony','Security','Gym','Power Backup','Wardrobe','Geyser'], '{"kind": "flat", "layout": "3bhk", "postedBy": "owner", "building": "society", "floor": "4th", "lift": true, "bills": "extra_actual", "suitableFor": ["families", "professionals"], "nearby": ["metro", "park_gym", "market"], "brokerage": "applies", "agreement": true}'::jsonb),
 ('kavita@relok.test', 'Studio above the Sector 22 market', 'Bright furnished studio with a work corner, above a quiet row of shops. Everything within walking distance: groceries, a gym, cafes and a government hospital.', 9000, 18000, 400, 'Apartment', '2nd floor, Sector 22 Market', 'Sector 22', 'Gandhinagar', 23.2, 72.65, 1, 1, true, false, 'Full', 360, 5, 'Any', false, false, 'Both', 9, ARRAY['WiFi','AC','Fridge','Wardrobe','Study Table','Geyser'], '{"kind": "flat", "layout": "studio", "postedBy": "manager", "building": "apartment", "floor": "2nd", "lift": false, "bills": "included", "suitableFor": ["professionals", "couples"], "nearby": ["market", "hospital", "park_gym"], "brokerage": "none", "agreement": true}'::jsonb),
 ('harsh@relok.test', 'Single room with attached bath, Sector 24', 'Spacious single room in a flat shared with one working woman. Attached bathroom, balcony and a shared kitchen. Close to the Sector 24 bus stop and shops.', 8500, 17000, NULL, 'Independent Room', 'Flat 8, Sector 24', 'Sector 24', 'Gandhinagar', 23.2, 72.65, 2, 2, true, false, 'Semi', NULL, 8, 'Female', false, false, 'Veg', 11, ARRAY['WiFi','Balcony','Geyser','Wardrobe','Washing Machine','Fridge'], '{"kind": "private_room", "postedBy": "owner", "residents": {"count": 1, "who": ["working_women"]}, "bathroom": "attached", "kitchen": "shared", "building": "apartment", "floor": "1st", "lift": false, "bills": "extra_actual", "suitableFor": ["professionals"], "nearby": ["bus_stop", "market"], "brokerage": "none", "agreement": true}'::jsonb),
 ('sanjay@relok.test', 'Student hostel near the Central University of Gujarat, Sector 29', 'Hostel beds for male students: four to a room, three meals, study hall and laundry. A few minutes from the Central University of Gujarat campus.', 4800, 4800, NULL, 'Hostel', 'Plot 52, Sector 29', 'Sector 29', 'Gandhinagar', 23.2, 72.65, 6, 3, false, false, 'Semi', NULL, 0, 'Male', false, false, 'Veg', 28, ARRAY['WiFi','Geyser','Housekeeping','Study Table','Washing Machine','CCTV'], '{"kind": "hostel", "postedBy": "owner", "occupancy": "quad_plus", "meals": ["breakfast", "lunch", "dinner"], "bathroom": "common", "kitchen": "meals_only", "bills": "included", "suitableFor": ["students"], "nearby": ["college", "bus_stop", "market"], "brokerage": "none", "agreement": false, "services": ["tiffin", "laundry", "housekeeping"], "servicesNote": "All meals and weekly room cleaning included."}'::jsonb),
 ('kavita@relok.test', 'Family 2 BHK in Sector 30', 'Ground-floor 2 BHK with a small garden and an open parking space. Peaceful lane, neighbours are mostly families. Near the Sector 30 bus stop and a school.', 15000, 30000, 500, 'Apartment', 'House 70, Sector 30', 'Sector 30', 'Gandhinagar', 23.2, 72.65, 2, 2, true, true, 'Semi', 1000, 12, 'Any', false, true, 'Both', 14, ARRAY['WiFi','Parking','Geyser','Balcony','Wardrobe','Power Backup'], '{"kind": "flat", "layout": "2bhk", "postedBy": "manager", "building": "house", "floor": "Ground", "lift": false, "bills": "extra_actual", "suitableFor": ["families"], "nearby": ["bus_stop", "market", "hospital"], "brokerage": "none", "agreement": true}'::jsonb),
 ('sanjay@relok.test', 'Budget private room in Pethapur', 'Simple furnished room for working people employed in the industrial area and nearby offices. Own entrance, shared bathroom and RO water. Auto and bus stop at the corner.', 5000, 10000, NULL, 'Independent Room', 'Near Pethapur Cross Road', 'Pethapur', 'Gandhinagar', 23.2, 72.65, 1, 1, false, false, 'Semi', NULL, 2, 'Any', false, false, 'Both', 19, ARRAY['WiFi','Geyser','Wardrobe'], '{"kind": "private_room", "postedBy": "owner", "residents": {"count": 2, "who": ["working_men"]}, "bathroom": "shared_one", "kitchen": "shared", "building": "house", "bills": "included", "suitableFor": ["professionals"], "nearby": ["bus_stop", "market"], "brokerage": "none", "agreement": false}'::jsonb),
 ('harsh@relok.test', '2 BHK near the Infocity metro, Randesan', 'Modern 2 BHK a short walk from Randesan and the Infocity metro station. Gated society, gym and a children play area. Two balconies and covered parking.', 16000, 32000, 1200, 'Apartment', 'Block B-503, Randesan Road', 'Randesan', 'Gandhinagar', 23.2, 72.65, 2, 2, true, true, 'Semi', 1050, 18, 'Any', false, false, 'Both', 7, ARRAY['WiFi','AC','Parking','Gym','Security','Balcony','Power Backup','Washing Machine','CCTV'], '{"kind": "flat", "layout": "2bhk", "postedBy": "owner", "building": "society", "floor": "5th", "lift": true, "bills": "extra_actual", "suitableFor": ["professionals", "families", "couples"], "nearby": ["metro", "office_hub", "park_gym"], "brokerage": "applies", "agreement": true}'::jsonb),
 ('sanjay@relok.test', 'Rooms near the IIT Gandhinagar gate, Palaj', 'Furnished single and double rooms five minutes from the IITGN campus gate. Popular with research scholars and project staff. Quiet lane, daily tiffin available.', 8000, 16000, NULL, 'Independent Room', 'House 6, Palaj Village Road', 'Palaj', 'Gandhinagar', 23.2, 72.65, 1, 1, false, true, 'Semi', NULL, 4, 'Any', false, false, 'Both', 13, ARRAY['WiFi','Geyser','Study Table','Wardrobe','Parking'], '{"kind": "private_room", "postedBy": "owner", "residents": {"count": 2, "who": ["students_boys", "working_men"]}, "bathroom": "shared_one", "kitchen": "shared", "building": "house", "bills": "included", "suitableFor": ["students", "professionals"], "nearby": ["college", "bus_stop", "market"], "brokerage": "none", "agreement": true, "services": ["tiffin", "wifi"], "servicesNote": "Tiffin from the owner''s kitchen, ₹2,500 a month."}'::jsonb),
 ('kavita@relok.test', 'Furnished 1 BHK in Adalaj, near the stepwell', 'Fully furnished 1 BHK in a gated society five minutes from the Adalaj stepwell. Easy road access to Ahmedabad and to Gandhinagar. Gym and garden in the society.', 12000, 24000, 900, 'Apartment', 'C-204, Swaminarayan Heights, Adalaj', 'Adalaj', 'Gandhinagar', 23.2, 72.65, 1, 1, true, true, 'Full', 650, 9, 'Any', false, false, 'Both', 4, ARRAY['WiFi','AC','Fridge','Washing Machine','Parking','Gym','Security','TV','Sofa'], '{"kind": "flat", "layout": "1bhk", "postedBy": "manager", "building": "society", "floor": "2nd", "lift": true, "bills": "extra_actual", "suitableFor": ["professionals", "couples"], "nearby": ["market", "park_gym", "mall"], "brokerage": "applies", "agreement": true}'::jsonb),
 ('harsh@relok.test', '2 BHK at Zundal, halfway between the two cities', 'Semi-furnished 2 BHK on the Gandhinagar–Ahmedabad highway. Ideal for people working in either city. Society with security, parking and a bus stop at the gate.', 14500, 29000, 1000, 'Apartment', 'A-310, Orchid Residency, Zundal', 'Zundal', 'Gandhinagar', 23.2, 72.65, 2, 2, true, true, 'Semi', 1020, 15, 'Any', false, false, 'Both', 9, ARRAY['WiFi','Parking','Security','Balcony','Power Backup','Geyser','Wardrobe'], '{"kind": "flat", "layout": "2bhk", "postedBy": "owner", "building": "society", "floor": "3rd", "lift": true, "bills": "extra_actual", "suitableFor": ["professionals", "families"], "nearby": ["bus_stop", "market", "brts"], "brokerage": "none", "agreement": true}'::jsonb),
 ('sanjay@relok.test', '3 BHK row house in Ambapur', 'Independent 3 BHK row house with a front yard and terrace. Quiet colony, close to Ambapur and the Koba highway. Good for a joint family or a group of colleagues.', 18000, 54000, NULL, 'Apartment', 'Row house 14, Ambapur Colony', 'Ambapur', 'Gandhinagar', 23.2, 72.65, 3, 3, true, true, 'Semi', 1400, 20, 'Any', false, true, 'Both', 17, ARRAY['WiFi','Parking','Balcony','Geyser','Wardrobe','Power Backup'], '{"kind": "house", "layout": "3bhk", "postedBy": "owner", "building": "row_house", "floor": "Ground + 1", "lift": false, "bills": "extra_actual", "suitableFor": ["families", "professionals"], "nearby": ["bus_stop", "market"], "brokerage": "none", "agreement": true}'::jsonb),
 ('kavita@relok.test', 'Co-ed PG for Karnavati University students, Uvarsad', 'Double-sharing rooms for students of Karnavati University and nearby colleges. Meals, Wi-Fi and laundry included. Ten minutes walk to the campus.', 6000, 6000, NULL, 'PG', 'Opp. Karnavati University, Uvarsad', 'Uvarsad', 'Gandhinagar', 23.2, 72.65, 6, 3, false, false, 'Semi', NULL, 1, 'Any', false, false, 'Veg', 21, ARRAY['WiFi','Geyser','Washing Machine','Study Table','Housekeeping','CCTV'], '{"kind": "pg", "postedBy": "manager", "occupancy": "double", "meals": ["breakfast", "dinner"], "bathroom": "common", "kitchen": "meals_only", "building": "apartment", "bills": "included", "suitableFor": ["students"], "nearby": ["college", "bus_stop", "market"], "brokerage": "none", "agreement": false, "services": ["tiffin", "laundry", "housekeeping", "wifi"], "servicesNote": "Breakfast and dinner included. Weekly laundry free."}'::jsonb);

CREATE TEMP TABLE more_ids ON COMMIT DROP AS SELECT gen_random_uuid() AS id, title FROM more_listings;

INSERT INTO public.properties (id, owner_id, title, description, monthly_rent, security_deposit, maintenance_fee, property_type, address, locality, city,
  latitude, longitude, bedrooms, bathrooms, balcony, parking, furnished, size_sqft, available_from, gender_preference, smoking_allowed, pets_allowed,
  food_preference, details, status, created_at)
SELECT i.id, u.id, l.title, l.descr, l.rent, l.dep, l.maint, l.ptype::property_type, l.address, l.locality, l.city, l.lat, l.lng,
  l.beds, l.baths, l.balcony, l.parking, l.furnished::furnished_status, l.size, current_date + l.avail_in, l.gender::gender_preference,
  l.smoking, l.pets, l.food::food_preference, l.details, 'active', now() - make_interval(days => l.age_days)
FROM more_listings l
JOIN more_ids i ON i.title = l.title
JOIN public.users u ON u.email = l.owner_email;

INSERT INTO public.property_amenities (property_id, amenity_id)
SELECT i.id, a.id FROM more_listings l JOIN more_ids i ON i.title = l.title, unnest(l.amenities) n(name)
JOIN public.amenities a ON a.name = n.name
ON CONFLICT DO NOTHING;

-- ---- listing stages for variety: one already rented, one waiting for the owner to confirm
UPDATE public.properties SET status = 'paused', filled_at = now() - interval '2 days'
 WHERE title LIKE 'Double-sharing room for students near PDEU%';
UPDATE public.properties SET last_confirmed_at = now() - interval '26 days', renew_reminded_at = now() - interval '12 hours'
 WHERE title LIKE 'Single room%Ellisbridge%' OR title LIKE 'Quiet single room in an Ellisbridge%';

-- ---- Ishaan's flatmate is on Relok and agreed to be shown on the listing
INSERT INTO public.property_residents (property_id, user_id, name, occupation, move_in, status, show_on_listing)
SELECT p.id, vu.id, 'Vikram Chauhan', 'Freelance photographer', current_date - 200, 'active', true
FROM public.properties p JOIN public.users iu ON iu.id = p.owner_id AND iu.email = 'ishaan@relok.test'
JOIN public.users vu ON vu.email = 'vikram@relok.test'
WHERE p.status <> 'deleted' ON CONFLICT DO NOTHING;

-- ======================================== saved rooms and conversations for the new people
INSERT INTO public.favorites (user_id, property_id)
SELECT u.id, p.id FROM (VALUES
 ('ishaan@relok.test','Fully furnished studio near SG Highway%'),
 ('zoya@relok.test','Women students%hostel in Thaltej%'),
 ('zoya@relok.test','Girls PG in Satellite%'),
 ('hetal@relok.test','3 BHK family flat in Gota%'),
 ('hetal@relok.test','Pet-friendly private room%'),
 ('aman@relok.test','Independent 3 BHK row house in Koba%'),
 ('pooja@relok.test','Women-only co-living at Infocity%'),
 ('pooja@relok.test','Private room with attached bath, Sector 11%'),
 ('siddharth@relok.test','1 RK for one person near Nirma%'),
 ('siddharth@relok.test','Budget room near GTU%'),
 ('ananya@relok.test','4 BHK bungalow in Bopal%'),
 ('vikram@relok.test','Entire 2BHK near Vastrapur%'),
 ('tanvi@relok.test','Women-only co-living at Infocity%'),
 ('tanvi@relok.test','Quiet room in Sector 28%')
) f(email, t) JOIN public.users u ON u.email = f.email
JOIN public.properties p ON p.title LIKE f.t AND p.owner_id IN (SELECT id FROM public.users WHERE email LIKE '%@relok.test')
ON CONFLICT DO NOTHING;

CREATE TEMP TABLE c2 (id uuid DEFAULT gen_random_uuid(), key text, a text, b text, tkey text) ON COMMIT DROP;
INSERT INTO c2 (key, a, b, tkey) VALUES
 ('zoya-bhavna','zoya@relok.test','bhavna@relok.test','Women students%hostel in Thaltej%'),
 ('hetal-bhavna','hetal@relok.test','bhavna@relok.test','3 BHK family flat in Gota%'),
 ('siddharth-sanjay','siddharth@relok.test','sanjay@relok.test','Double-sharing room for students near PDEU%'),
 ('pooja-kavita','pooja@relok.test','kavita@relok.test','Women-only co-living at Infocity%'),
 ('ishaan-vikram','ishaan@relok.test','vikram@relok.test',NULL),
 ('aman-karan','aman@relok.test','karan@relok.test',NULL);

INSERT INTO public.conversations (id, property_id)
SELECT c.id, (SELECT p.id FROM public.properties p WHERE p.title LIKE c.tkey AND p.owner_id IN (SELECT id FROM public.users WHERE email LIKE '%@relok.test') LIMIT 1)
FROM c2 c;

INSERT INTO public.conversation_participants (conversation_id, user_id)
SELECT c.id, u.id FROM c2 c JOIN public.users u ON u.email IN (c.a, c.b);

CREATE TEMP TABLE m2 (chat text, sender text, body text, mins_ago int, is_read bool) ON COMMIT DROP;
INSERT INTO m2 VALUES
 ('zoya-bhavna','zoya@relok.test','Hello ma''am, is there a bed free in a 4-sharing room? I am a first-year MSc student.',3200,true),
 ('zoya-bhavna','bhavna@relok.test','Yes, two beds are free. Meals are included. You can visit with a parent any day after 4pm.',3150,true),
 ('zoya-bhavna','zoya@relok.test','Thank you! Is there a curfew and can I stay at the study hall late during exams?',3100,true),
 ('zoya-bhavna','bhavna@relok.test','Gate closes at 10:30pm. Study hall is open until midnight, no extra charge.',3060,false),
 ('hetal-bhavna','hetal@relok.test','Hi, is the Gota flat available for a group of three working women?',1800,true),
 ('hetal-bhavna','bhavna@relok.test','Yes, no issue. Rent is ₹24,000 and a 3-month deposit. Pets are allowed too.',1700,true),
 ('hetal-bhavna','hetal@relok.test','Is brokerage charged by you or only via the agent?',1650,false),
 ('siddharth-sanjay','siddharth@relok.test','Uncle, I am a GTU student. Does the room near PDEU allow cooking?',7200,true),
 ('siddharth-sanjay','sanjay@relok.test','Shared kitchen yes, but the room is already rented. I can show you a PG in Sector 28 for ₹6,000.',7100,true),
 ('pooja-kavita','pooja@relok.test','I work night shifts at a hospital. Is the co-living quiet during the day?',900,true),
 ('pooja-kavita','kavita@relok.test','Rooms are on the quiet side of the building. I can keep you on a floor with other shift workers.',860,false),
 ('ishaan-vikram','ishaan@relok.test','Bro, new flatmate is joining next month. Cool if I show him the room this Sunday?',420,true),
 ('ishaan-vikram','vikram@relok.test','Sure, I am shooting a wedding in Surat but back Sunday evening. Keep the AC remote safe.',380,true),
 ('aman-karan','aman@relok.test','Hi Karan, saw your profile. Do you know any quiet vegetarian flatshares in Sector 11?',250,true),
 ('aman-karan','karan@relok.test','I am in Infocity now, but I will ask a colleague. One of my friends has a spare room.',200,false);

INSERT INTO public.messages (conversation_id, sender_id, content, created_at, read_at)
SELECT c.id, u.id, m.body, now() - make_interval(mins => m.mins_ago),
       CASE WHEN m.is_read THEN now() - make_interval(mins => m.mins_ago - 1) END
FROM m2 m JOIN c2 c ON c.key = m.chat JOIN public.users u ON u.email = m.sender;

-- ---- Pin every Gandhinagar place at the centre of its sector or area, as the app does when a listing is posted.
-- (Centres come from lib/cities.ts, which takes them from OpenStreetMap.)
UPDATE public.properties p SET latitude = c.lat, longitude = c.lng
FROM (VALUES
  ('Sector 1', 23.203, 72.6445),
  ('Sector 2', 23.2022, 72.6371),
  ('Sector 3', 23.2043, 72.6298),
  ('Sector 4', 23.2095, 72.6231),
  ('Sector 5', 23.2182, 72.6277),
  ('Sector 6', 23.2152, 72.6356),
  ('Sector 7', 23.2107, 72.6425),
  ('Sector 8', 23.2061, 72.6508),
  ('Sector 9', 23.2138, 72.6632),
  ('Sector 10', 23.2156, 72.655),
  ('Sector 11', 23.2196, 72.6479),
  ('Sector 12', 23.2224, 72.6411),
  ('Sector 13', 23.2275, 72.6333),
  ('Sector 14', 23.2369, 72.6328),
  ('Sector 15', 23.2339, 72.639),
  ('Sector 16', 23.2304, 72.6465),
  ('Sector 17', 23.2276, 72.6537),
  ('Sector 18', 23.2168, 72.6647),
  ('Sector 19', 23.2223, 72.6695),
  ('Sector 20', 23.2283, 72.6721),
  ('Sector 21', 23.2316, 72.6645),
  ('Sector 22', 23.2358, 72.6573),
  ('Sector 23', 23.2377, 72.6509),
  ('Sector 24', 23.2421, 72.6439),
  ('Sector 25', 23.248, 72.637),
  ('Sector 26', 23.2543, 72.6406),
  ('Sector 27', 23.2514, 72.6498),
  ('Sector 28', 23.247, 72.6563),
  ('Sector 29', 23.2441, 72.6629),
  ('Sector 30', 23.2403, 72.6712),
  ('Infocity', 23.1933, 72.6349),
  ('GIFT City', 23.162, 72.687),
  ('Kudasan', 23.1704, 72.6234),
  ('Sargasan', 23.19, 72.6155),
  ('Raysan', 23.167, 72.658),
  ('Randesan', 23.1791, 72.6473),
  ('Koba', 23.145, 72.636),
  ('Ambapur', 23.1505, 72.6095),
  ('Palaj', 23.2197, 72.6946),
  ('Pethapur', 23.2659, 72.669),
  ('Vavol', 23.2276, 72.6221),
  ('Lekawada', 23.2635, 72.6942),
  ('Chiloda', 23.2267, 72.7305),
  ('Adalaj', 23.1647, 72.5821),
  ('Uvarsad', 23.2091, 72.5874),
  ('Zundal', 23.1354, 72.582),
  ('Randheja', 23.2917, 72.6381)
) c(name, lat, lng)
WHERE p.city = 'Gandhinagar' AND p.locality = c.name
  AND p.owner_id IN (SELECT id FROM public.users WHERE email LIKE '%@relok.test');

-- ------------------------------------------------------------------ verified mobile numbers (migration 027)
-- Every demo account has a verified number so it can open the app; fresh@relok.test does not, so signing in
-- as them shows the "Verify your mobile number" step. Numbers are 90000 00xxx, in a range no real phone uses here.
-- Clear first, so re-running (or extra test accounts changing the order) never collides with an old number.
UPDATE auth.users SET phone = NULL, phone_confirmed_at = NULL WHERE email LIKE '%@relok.test';
UPDATE auth.users a
   SET phone = '9190000' || lpad(n.rn::text, 5, '0'), phone_confirmed_at = now() - interval '10 days'
  FROM (SELECT id, row_number() OVER (ORDER BY email) AS rn FROM auth.users
         WHERE email LIKE '%@relok.test' AND email NOT LIKE 'e2e-%') n
 WHERE a.id = n.id AND a.email <> 'fresh@relok.test';
UPDATE auth.users SET phone = NULL, phone_confirmed_at = NULL WHERE email = 'fresh@relok.test';

-- ------------------------------------------------------------------ more about how people live (migration 027)
UPDATE public.user_preferences up
   SET workplace = d.workplace, daily_routine = d.routine, noise_tolerance = d.noise, guest_policy = d.guests,
       pets_allowed = d.pets, move_in_date = current_date + d.days
  FROM (VALUES
    ('karan@relok.test',     'Infocity',                                              'early',    2, 'rarely',    false, 20),
    ('meera@relok.test',     'Indian Institute of Technology Gandhinagar (IITGN)',    'early',    1, 'rarely',    false, 25),
    ('dev@relok.test',       'Pandit Deendayal Energy University (PDEU)',             'night',    4, 'often',     true,  10),
    ('aman@relok.test',      'GIFT City',                                             'early',    2, 'sometimes', false, 30),
    ('pooja@relok.test',     'Gandhinagar Civil Hospital',                            'shifts',   2, 'rarely',    false, 15),
    ('tanvi@relok.test',     'GIFT City',                                             'flexible', 3, 'sometimes', true,  35),
    ('riya@relok.test',      'SG Highway offices',                                    'early',    2, 'rarely',    false, 40),
    ('arjun@relok.test',     'Indian Institute of Management Ahmedabad (IIMA)',       'night',    4, 'often',     false, 12),
    ('nisha@relok.test',     'Prahlad Nagar offices',                                 'flexible', 3, 'sometimes', true,  45),
    ('tenant@relok.test',    'SG Highway offices',                                    'early',    2, 'rarely',    false, 30)
  ) d(email, workplace, routine, noise, guests, pets, days)
  JOIN public.users u ON u.email = d.email
  JOIN public.profiles pr ON pr.user_id = u.id
 WHERE up.profile_id = pr.id;

COMMIT;
