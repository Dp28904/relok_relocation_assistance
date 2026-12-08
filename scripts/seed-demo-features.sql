-- scripts/seed-demo-features.sql
-- Demo data for everything built in MASTER_PLAN.md phases 1-5, on top of seed-demo.sh (which runs this file last).
-- FOR DEVELOPMENT PROJECTS ONLY. Safe to re-run: every row it makes belongs to @relok.test accounts or is named "(demo)",
-- and is removed first.
--
--   karan  (tenant)   featured/stay listings to explore, a confirmed visit, a SIGNED agreement with Kavita (police
--                     registration submitted, move-in record confirmed), Acme employee with a move tracker, a completed
--                     movers booking, ID verified
--   aman   (tenant)   a visit request waiting for Kavita, a draft agreement, a cleaning request, an ID check for staff
--   kavita (owner)    Owner Plus plan, ID + "Owner verified", furnished stays, paid orders with invoices
--   sanjay (owner)    a featured PG, an ownership document waiting for staff
--   mehul  (broker)   verified broker on Partner Pro: one listing live with the owner's consent, one waiting
--   harsh  (HR)       account owner of "Acme Semiconductors (demo)": people, a tracker, an invoice paid and one due
--   admin             leads, orders, vendors and bookings, the verification queue, company billing

DO $$
DECLARE
  u_karan uuid; u_aman uuid; u_kavita uuid; u_sanjay uuid; u_mehul uuid; u_harsh uuid; u_admin uuid; u_pooja uuid;
  p_cocoliving uuid; p_sector7 uuid; p_studio22 uuid; p_gift uuid; p_randesan uuid; p_pg28 uuid; p_kudasan uuid;
  a_signed uuid; a_draft uuid; org uuid; m_karan uuid; c_case uuid; v_movers uuid; v_clean uuid; v_furn uuid; inv uuid;
  o uuid; ver uuid; t jsonb; conv uuid;
BEGIN
  SELECT id INTO u_karan  FROM users WHERE email = 'karan@relok.test';
  SELECT id INTO u_aman   FROM users WHERE email = 'aman@relok.test';
  SELECT id INTO u_kavita FROM users WHERE email = 'kavita@relok.test';
  SELECT id INTO u_sanjay FROM users WHERE email = 'sanjay@relok.test';
  SELECT id INTO u_mehul  FROM users WHERE email = 'mehul@relok.test';
  SELECT id INTO u_harsh  FROM users WHERE email = 'harsh@relok.test';
  SELECT id INTO u_admin  FROM users WHERE email = 'admin@relok.test';
  SELECT id INTO u_pooja  FROM users WHERE email = 'pooja@relok.test';

  -- ------------------------------------------------------------------ clean up the previous run
  DELETE FROM agreements WHERE owner_id IN (SELECT id FROM users WHERE email LIKE '%@relok.test') OR tenant_id IN (SELECT id FROM users WHERE email LIKE '%@relok.test');
  DELETE FROM service_bookings WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@relok.test');
  DELETE FROM vendors WHERE name LIKE '%(demo)';
  DELETE FROM relocation_cases WHERE employee_id IN (SELECT id FROM users WHERE email LIKE '%@relok.test') OR title LIKE '%(demo)';
  DELETE FROM relocation_requests WHERE email LIKE '%@relok.test' OR source = 'demo';
  DELETE FROM org_charges WHERE org_id IN (SELECT id FROM organizations WHERE name LIKE '%(demo)' OR name LIKE '%(test)');
  DELETE FROM org_invoices WHERE org_id IN (SELECT id FROM organizations WHERE name LIKE '%(demo)' OR name LIKE '%(test)');
  DELETE FROM organizations WHERE name LIKE '%(demo)' OR name LIKE '%(test)';
  DELETE FROM verifications WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@relok.test');
  DELETE FROM entitlements WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@relok.test');
  DELETE FROM orders WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@relok.test');

  -- ------------------------------------------------------------------ listings used below
  SELECT id INTO p_cocoliving FROM properties WHERE owner_id = u_kavita AND title = 'Women-only co-living at Infocity';
  SELECT id INTO p_sector7    FROM properties WHERE owner_id = u_kavita AND title = '1BHK flat in Gandhinagar Sector 7';
  SELECT id INTO p_studio22   FROM properties WHERE owner_id = u_kavita AND title = 'Studio above the Sector 22 market';
  SELECT id INTO p_gift       FROM properties WHERE owner_id = u_harsh  AND title = 'Premium 2 BHK with a pool view at GIFT City';
  SELECT id INTO p_randesan   FROM properties WHERE owner_id = u_harsh  AND title = '2 BHK near the Infocity metro, Randesan';
  SELECT id INTO p_pg28       FROM properties WHERE owner_id = u_sanjay AND title = 'Boys PG in Sector 28 with unlimited meals';

  -- ------------------------------------------------------------------ furnished monthly stays (step 2.3)
  INSERT INTO stay_terms (property_id, furnished_level, monthly_price, includes, wifi_mbps, power_backup, housekeeping, kitchen, min_months, max_months, gst_invoice, foreign_guests_ok) VALUES
    (p_cocoliving, 'full', 16500, ARRAY['electricity','water','wifi','maintenance','housekeeping','meals'], 100, true, 'weekly', true, 1, 11, false, true),
    (p_gift,       'full', 42000, ARRAY['electricity','water','wifi','maintenance','housekeeping','parking'], 300, true, 'twice_weekly', true, 1, 12, true, true),
    (p_randesan,   'full', 24000, ARRAY['water','wifi','maintenance'], 150, true, 'none', true, 3, NULL, true, false)
  ON CONFLICT (property_id) DO UPDATE SET monthly_price = EXCLUDED.monthly_price;

  -- ------------------------------------------------------------------ plans and featured (steps 2.2, 5.3)
  INSERT INTO entitlements (user_id, kind, subject_type, subject_id, granted_by, valid_from, valid_until) VALUES
    (u_sanjay, 'featured', 'listing', p_pg28, u_admin, now() - interval '1 day', now() + interval '6 days'),
    (u_harsh,  'featured', 'listing', p_gift, u_admin, now(), now() + interval '30 days'),
    (u_mehul,  'plan_partner_pro', 'user', u_mehul, u_admin, now(), now() + interval '90 days');

  -- Kavita bought Owner Plus and a ₹49 listing online: paid orders with invoices.
  INSERT INTO orders (user_id, product_code, subject_id, amount_paise, gst_paise, status, provider_order_id, provider_payment_id, invoice_no, created_at, paid_at)
  VALUES (u_kavita, 'plan_owner_plus_m', u_kavita, 49900, private.gst_part(49900, 1800), 'paid', 'order_demo_plan', 'pay_demo_plan', private.next_invoice_no(), now() - interval '2 days', now() - interval '2 days')
  RETURNING id INTO o;
  INSERT INTO entitlements (user_id, kind, subject_type, subject_id, source_order_id, valid_from, valid_until)
  VALUES (u_kavita, 'plan_owner_plus', 'user', u_kavita, o, now() - interval '2 days', now() + interval '28 days');
  INSERT INTO orders (user_id, product_code, subject_id, amount_paise, gst_paise, status, provider_order_id, provider_payment_id, invoice_no, created_at, paid_at)
  VALUES (u_kavita, 'featured_7d', p_cocoliving, 9900, private.gst_part(9900, 1800), 'paid', 'order_demo_feat', 'pay_demo_feat', private.next_invoice_no(), now() - interval '1 day', now() - interval '1 day')
  RETURNING id INTO o;
  INSERT INTO entitlements (user_id, kind, subject_type, subject_id, source_order_id, valid_from, valid_until)
  VALUES (u_kavita, 'featured', 'listing', p_cocoliving, o, now() - interval '1 day', now() + interval '6 days');

  -- ------------------------------------------------------------------ verification (step 5.1)
  INSERT INTO verifications (user_id, kind, status, provider, provider_ref, verified_name, name_match, masked_id_last4, decided_at) VALUES
    (u_kavita, 'identity', 'approved', 'stub', 'demo', 'Kavita Trivedi', true, '4321', now() - interval '5 days'),
    (u_karan,  'identity', 'approved', 'stub', 'demo', 'Karan Patel', true, '7788', now() - interval '3 days'),
    (u_aman,   'identity', 'pending',  'stub', 'demo', 'Amandeep Verma', false, '1122', NULL);
  INSERT INTO verifications (user_id, kind, property_id, status, provider, doc_type, reviewed_by, decided_at)
  VALUES (u_kavita, 'ownership', p_cocoliving, 'approved', 'manual', 'property_tax', u_admin, now() - interval '4 days');
  INSERT INTO verifications (user_id, kind, status, provider, doc_type, reviewed_by, decided_at)
  VALUES (u_mehul, 'broker', 'approved', 'manual', 'pan', u_admin, now() - interval '6 days');
  -- Waiting for staff (the file itself is not uploaded in the demo, so "Open file" reports it missing).
  INSERT INTO verifications (user_id, kind, property_id, status, provider, doc_type)
  VALUES (u_sanjay, 'ownership', p_pg28, 'pending', 'manual', 'electricity_bill') RETURNING id INTO ver;
  INSERT INTO verification_documents (verification_id, storage_path) VALUES (ver, u_sanjay || '/' || ver || '/33333333-3333-3333-3333-333333333333.pdf');

  -- ------------------------------------------------------------------ broker listings (step 5.2)
  UPDATE users SET role = 'broker' WHERE id = u_mehul;
  INSERT INTO properties (owner_id, title, description, monthly_rent, security_deposit, property_type, address, locality, city, bedrooms, bathrooms,
                          furnished, available_from, gender_preference, food_preference, status, posted_kind, details)
  VALUES (u_mehul, '2 BHK in Kudasan, listed for the owner (demo)', 'Semi-furnished 2 BHK, 5 minutes from Infocity. Listed by Mehul with the owner''s approval.',
          16000, 32000, 'Apartment', 'C-5 Shyam Residency, Kudasan', 'Kudasan', 'Gandhinagar', 2, 2, 'Semi', current_date + 5, 'Any', 'Both', 'active', 'owner',
          '{"postedBy": "owner"}'::jsonb)
  RETURNING id INTO p_kudasan;
  INSERT INTO listing_representations (property_id, broker_id, owner_name, owner_phone, brokerage_months, status, token_hash, confirmed_at, decided_at)
  VALUES (p_kudasan, u_mehul, 'Ramesh Patel', '+919812345678', 1, 'confirmed', private.sha('demo-consent-' || p_kudasan), now() - interval '2 days', now() - interval '2 days');
  INSERT INTO properties (owner_id, title, description, monthly_rent, security_deposit, property_type, address, locality, city, bedrooms, bathrooms,
                          furnished, available_from, gender_preference, food_preference, status, posted_kind, details)
  VALUES (u_mehul, '1 BHK in Sargasan, waiting for the owner (demo)', 'Waiting for the owner''s approval.', 11000, 22000, 'Apartment', 'B-12 Sargasan Heights',
          'Sargasan', 'Gandhinagar', 1, 1, 'Semi', current_date + 10, 'Any', 'Both', 'paused', 'owner', '{"postedBy": "owner"}'::jsonb)
  RETURNING id INTO o;
  INSERT INTO listing_representations (property_id, broker_id, owner_name, owner_phone, brokerage_months, status, token_hash, otp_hash, otp_expires_at, otp_sent_count)
  VALUES (o, u_mehul, 'Neeta Shah', '+919898989898', 0.5, 'pending', private.sha('demo-pending-' || o), private.sha('000000'), now() - interval '1 hour', 1);

  -- ------------------------------------------------------------------ visits (step 3.1)
  INSERT INTO visits (property_id, tenant_id, host_id, kind, proposed_times, starts_at, status, tenant_note, host_note) VALUES
    (p_sector7, u_karan, u_kavita, 'in_person', ARRAY[date_trunc('hour', now()) + interval '2 hours 30 minutes'], date_trunc('hour', now()) + interval '2 hours 30 minutes',
     'confirmed', 'Coming after office', 'Ring bell 2. The address shows on the listing now.'),
    (p_studio22, u_aman, u_kavita, 'in_person', ARRAY[date_trunc('day', now()) + interval '1 day 17 hours', date_trunc('day', now()) + interval '2 days 11 hours'], NULL,
     'requested', 'Evenings work best for me', NULL),
    (p_gift, u_karan, u_harsh, 'video', ARRAY[date_trunc('day', now()) + interval '2 days 19 hours'], date_trunc('day', now()) + interval '2 days 19 hours',
     'confirmed', 'I am still in Pune', NULL);
  UPDATE visits SET video_link = 'https://meet.google.com/abc-defg-hij' WHERE property_id = p_gift AND tenant_id = u_karan;

  -- ------------------------------------------------------------------ agreements (steps 3.2, 3.3)
  t := jsonb_build_object('rent', 13500, 'deposit', 13500, 'maintenance', 0, 'start_date', (current_date - 20)::text, 'months', 11, 'notice_days', 30,
                          'lock_in_months', 2, 'rent_due_day', 5, 'escalation_pct', 5, 'occupants', 1,
                          'furnishing', 'Bed, wardrobe, study table, AC, shared kitchen', 'owner_address', '7 Shanti Kunj, Sector 7, Gandhinagar 382007',
                          'tenant_address', '12 Lake View, Ring Road, Surat 395001');
  INSERT INTO agreements (property_id, owner_id, tenant_id, created_by, status, terms, terms_hash, fee_waived_by, fee_waived_note, esign_provider,
                          esign_document_id, locked_at, ready_at, signed_at, created_at)
  VALUES (p_cocoliving, u_kavita, u_karan, u_karan, 'signing', t, private.terms_hash(t), u_admin, 'Demo', 'stub', 'stub_demo_' || gen_random_uuid(),
          now() - interval '24 days', now() - interval '23 days', now() - interval '22 days', now() - interval '25 days')
  RETURNING id INTO a_signed;
  INSERT INTO agreement_parties (agreement_id, role, user_id, accepted_hash, accepted_at, signed_at, sign_ref) VALUES
    (a_signed, 'owner', u_kavita, private.terms_hash(t), now() - interval '24 days', now() - interval '22 days', 'stub'),
    (a_signed, 'tenant', u_karan, private.terms_hash(t), now() - interval '24 days', now() - interval '22 days', 'stub');
  UPDATE agreements SET status = 'signed' WHERE id = a_signed;   -- creates the police registration task
  INSERT INTO agreement_events (agreement_id, event, created_at)
  SELECT a_signed, e, now() - (n || ' days')::interval FROM (VALUES ('started', 25), ('terms_accepted', 24), ('terms_locked', 24), ('fee_waived', 23), ('sent_for_signing', 23), ('signed', 22), ('completed', 22)) AS x(e, n);
  UPDATE police_registrations SET status = 'submitted', reference = 'GJ-TEN-2026-004512', submitted_at = now() - interval '18 days' WHERE agreement_id = a_signed;
  INSERT INTO handover_reports (agreement_id, kind, created_by, readings, notes, confirmed_by, confirmed_at)
  VALUES (a_signed, 'move_in', u_karan, '{"electricity": 12345.6, "water": 678}', 'Freshly painted. One cracked kitchen tile. 2 keys handed over.', u_kavita, now() - interval '19 days');
  UPDATE conversations c SET contact_unlocked_at = now() - interval '22 days'
   WHERE EXISTS (SELECT 1 FROM conversation_participants x WHERE x.conversation_id = c.id AND x.user_id = u_kavita)
     AND EXISTS (SELECT 1 FROM conversation_participants y WHERE y.conversation_id = c.id AND y.user_id = u_karan);

  t := jsonb_build_object('rent', 9500, 'deposit', 19000, 'maintenance', 500, 'start_date', (current_date + 14)::text, 'months', 11, 'notice_days', 30,
                          'lock_in_months', 0, 'rent_due_day', 5, 'escalation_pct', 0, 'occupants', 1);
  INSERT INTO agreements (property_id, owner_id, tenant_id, created_by, status, terms, terms_hash)
  VALUES (p_studio22, u_kavita, u_aman, u_aman, 'draft', t, private.terms_hash(t)) RETURNING id INTO a_draft;
  INSERT INTO agreement_parties (agreement_id, role, user_id) VALUES (a_draft, 'owner', u_kavita), (a_draft, 'tenant', u_aman);
  INSERT INTO agreement_events (agreement_id, actor_id, event) VALUES (a_draft, u_aman, 'started');

  -- ------------------------------------------------------------------ company account (steps 4.1, 4.4)
  INSERT INTO organizations (name, gstin, billing_address, default_budget_monthly, default_stay_months, created_by)
  VALUES ('Acme Semiconductors (demo)', '24AAACA1234A1Z5', 'Plot 12, Sanand GIDC, Ahmedabad 382110', 25000, 6, u_admin) RETURNING id INTO org;
  INSERT INTO org_members (org_id, email, user_id, full_name, role, status, consented_at, joined_at) VALUES
    (org, 'harsh@relok.test', u_harsh, 'Harsh Brahmbhatt', 'org_admin', 'active', now() - interval '30 days', now() - interval '30 days');
  INSERT INTO org_members (org_id, email, user_id, full_name, role, status, budget_monthly, arrival_date, consented_at, joined_at)
  VALUES (org, 'karan@relok.test', u_karan, 'Karan Patel', 'employee', 'active', 25000, current_date - 21, now() - interval '28 days', now() - interval '28 days')
  RETURNING id INTO m_karan;
  INSERT INTO org_members (org_id, email, full_name, role, status, budget_monthly, arrival_date, invite_token_hash, invite_expires_at, invited_by)
  VALUES (org, 'pooja@relok.test', 'Pooja Rathod', 'employee', 'invited', 25000, current_date + 25, private.sha('demo-invite-pooja'), now() + interval '10 days', u_harsh);

  -- ------------------------------------------------------------------ leads and a move tracker (steps 1.4, 4.2)
  INSERT INTO relocation_requests (requester_kind, contact_name, email, phone, company, workplace, arrival_date, people, budget_monthly, stay_months, services, notes, source, status) VALUES
    ('hr', 'Ritu Mehta', 'ritu.hr@example.com', '+919876501234', 'Northwind Fabs (demo)', 'Sanand', current_date + 40, 12, 30000, 6,
     ARRAY['house_search','temporary_stay','airport_pickup','foreign_paperwork','interpreter'], '12 engineers from Taiwan, arriving in two groups.', 'demo', 'new'),
    ('employee', 'Neel Shah', 'neel.shah@example.com', '+919811122233', NULL, 'GIFT City', current_date + 18, 1, 20000, 11,
     ARRAY['house_search','movers','agreement'], 'Moving from Mumbai with a cat.', 'demo', 'contacted');
  INSERT INTO relocation_cases (title, org_id, org_member_id, employee_id, coordinator_id, arrival_date, workplace, budget_monthly, stage, created_by)
  VALUES ('Karan Patel: move to GIFT City (demo)', org, m_karan, u_karan, u_admin, current_date - 21, 'GIFT City', 25000, 'moved_in', u_admin) RETURNING id INTO c_case;
  PERFORM private.case_add_tasks(c_case, ARRAY['temporary_stay','airport_pickup','movers'], current_date - 21);
  UPDATE case_tasks SET status = 'done', done_at = now() - interval '20 days' WHERE case_id = c_case AND kind <> 'police_registration';
  UPDATE case_tasks SET status = 'doing', notes = 'Owner submitted, waiting for the police' WHERE case_id = c_case AND kind = 'police_registration';
  INSERT INTO case_comments (case_id, author_id, body, created_at) VALUES
    (c_case, u_admin, 'Case opened. Your Relok coordinator will keep this checklist up to date.', now() - interval '27 days'),
    (c_case, u_admin, 'Shortlisted 3 furnished places near Infocity and GIFT City.', now() - interval '25 days'),
    (c_case, u_karan, 'Visited two, going with the Infocity co-living.', now() - interval '24 days'),
    (c_case, u_harsh, 'Thanks, Relok. Please add the movers to our invoice.', now() - interval '20 days');

  INSERT INTO org_charges (org_id, case_id, description, amount_paise, gst_rate_bp, charge_date, created_by) VALUES
    (org, c_case, 'Relocation package: Karan Patel', 5900000, 1800, current_date - 25, u_admin),
    (org, c_case, 'Packers and movers, Pune to Gandhinagar (at cost)', 650000, 0, current_date - 21, u_admin);
  INSERT INTO org_invoices (org_id, invoice_no, period_end, subtotal_paise, gst_paise, total_paise, status, due_date, payment_ref, issued_by, issued_at, paid_at)
  VALUES (org, private.next_invoice_no(), current_date - 20, 5650000, 900000, 6550000, 'paid', current_date - 5, 'NEFT UTIB0001234', u_admin, now() - interval '20 days', now() - interval '8 days')
  RETURNING id INTO inv;
  UPDATE org_charges SET invoice_id = inv WHERE org_id = org;
  INSERT INTO org_charges (org_id, description, amount_paise, gst_rate_bp, charge_date, created_by)
  VALUES (org, 'Relocation package: Pooja Rathod (deposit)', 2000000, 1800, current_date - 1, u_admin);

  -- ------------------------------------------------------------------ move-in services (step 4.3)
  INSERT INTO vendors (name, category, cities, description, price_from, price_unit, commission_pct, contact_phone, contact_email) VALUES
    ('Shree Packers and Movers (demo)', 'movers', ARRAY['Gandhinagar','Ahmedabad'], 'Local and intercity moves, insured', 4500, 'per 1BHK move', 12, '+91 98765 11111', 'ops@shree.example'),
    ('Comfort Rentals (demo)', 'furniture', ARRAY['Gandhinagar'], 'Beds, sofas, fridges and washing machines by the month', 1200, 'per month', 10, '+91 98765 22222', 'hello@comfort.example'),
    ('Sparkle Deep Cleaning (demo)', 'cleaning', ARRAY['Gandhinagar','Ahmedabad'], 'Move-in and move-out deep cleaning', 1800, 'per 1BHK', 15, '+91 98765 33333', 'book@sparkle.example'),
    ('Airport Cabs Gandhinagar (demo)', 'airport_pickup', ARRAY['Gandhinagar'], 'Ahmedabad airport to your door, 24x7', 1100, 'per trip', 10, '+91 98765 44444', 'desk@airportcabs.example'),
    ('FibreNet (demo)', 'broadband', ARRAY['Gandhinagar'], '100-300 Mbps fibre, installed in 48 hours', 699, 'per month', 8, '+91 98765 55555', 'sales@fibrenet.example');
  SELECT id INTO v_movers FROM vendors WHERE name = 'Shree Packers and Movers (demo)';
  SELECT id INTO v_clean  FROM vendors WHERE name = 'Sparkle Deep Cleaning (demo)';
  SELECT id INTO v_furn   FROM vendors WHERE name = 'Comfort Rentals (demo)';
  INSERT INTO service_bookings (user_id, vendor_id, case_id, category, preferred_date, details, status, quoted_amount, final_amount, commission_pct, commission_paise, staff_note, created_at) VALUES
    (u_karan, v_movers, c_case, 'movers', current_date - 22, '1BHK from Pune to Gandhinagar', 'completed', 6500, 6500, 12, 78000, 'Done, no damage', now() - interval '26 days'),
    (u_karan, v_furn, c_case, 'furniture', current_date - 20, 'Study table and chair', 'confirmed', 1200, NULL, NULL, NULL, 'Delivery Tuesday', now() - interval '21 days'),
    (u_aman, v_clean, NULL, 'cleaning', current_date + 12, 'Studio in Sector 22 before I move in', 'requested', NULL, NULL, NULL, NULL, NULL, now() - interval '3 hours');
END $$;

SELECT 'demo features: ' || (SELECT count(*) FROM agreements a JOIN users u ON u.id = a.owner_id WHERE u.email LIKE '%@relok.test') || ' agreements, '
       || (SELECT count(*) FROM visits v JOIN users u ON u.id = v.tenant_id WHERE u.email LIKE '%@relok.test') || ' visits, '
       || (SELECT count(*) FROM vendors WHERE name LIKE '%(demo)') || ' vendors, '
       || (SELECT count(*) FROM relocation_requests WHERE source = 'demo') || ' leads, '
       || (SELECT count(*) FROM verifications v JOIN users u ON u.id = v.user_id WHERE u.email LIKE '%@relok.test') || ' verifications';
