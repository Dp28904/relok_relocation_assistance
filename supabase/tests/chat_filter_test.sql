-- Tests for migration 030: contact details are hidden in chats where a deal could leave Relok.
\set ON_ERROR_STOP 1
\set T '''99999999-0000-0000-0000-000000000301'''
\set U '''99999999-0000-0000-0000-000000000302'''
\set O '''99999999-0000-0000-0000-000000000303'''
-- The same examples as tests/contact-filter.test.ts (path relative to the repo root, where run.sh runs).
\set cases `cat tests/fixtures-contact.json`

CREATE OR REPLACE FUNCTION pg_temp.expect_error(label text, sql text, contains text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE sql;
  RAISE NOTICE 'FAIL  % (no error raised)', label;
EXCEPTION WHEN OTHERS THEN
  IF contains IS NULL OR SQLERRM ILIKE '%' || contains || '%' THEN
    RAISE NOTICE 'PASS  % → [%] %', label, SQLSTATE, SQLERRM;
  ELSE
    RAISE NOTICE 'FAIL  % → unexpected [%] %', label, SQLSTATE, SQLERRM;
  END IF;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.check(label text, ok boolean) RETURNS void
LANGUAGE plpgsql AS $$ BEGIN RAISE NOTICE '%  %', CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END, label; END $$;
CREATE OR REPLACE FUNCTION pg_temp.as_user(u uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', u::text, false) $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;

-- ---------------------------------------------------------------- the rules, on the shared examples
SELECT pg_temp.check('rules: ' || (c ->> 0), private.mask_contacts(c ->> 0) = (c ->> 1))
  FROM jsonb_array_elements(:'cases'::jsonb) c;

-- ---------------------------------------------------------------- people and chats
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  (:T, 't30@example.com', '{"full_name":"Tara Tenant"}'),
  (:U, 'u30@example.com', '{"full_name":"Uma Tenant"}'),
  (:O, 'o30@example.com', '{"full_name":"Om Owner"}');
UPDATE public.users SET role = 'owner' WHERE id = :O;
SELECT set_config('request.jwt.claim.sub', '', false);
INSERT INTO properties (owner_id, title, description, monthly_rent, security_deposit, property_type, address, locality, city,
                        bedrooms, bathrooms, furnished, available_from, gender_preference, food_preference)
VALUES (:O, 'Chat filter flat', 'x', 12000, 12000, 'Apartment', 'B-14 Sector 21', 'Sector 21', 'Gandhinagar', 2, 2, 'Full', current_date, 'Any', 'Both');
UPDATE properties SET status = 'active' WHERE title = 'Chat filter flat';
SELECT id AS pid FROM properties WHERE title = 'Chat filter flat' \gset

SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT public.start_conversation(listing_id => :'pid') AS c_listing \gset
SELECT public.start_conversation(other_user_id => :U) AS c_roommates \gset
SELECT public.start_conversation(other_user_id => :O) AS c_owner \gset

-- About a listing: hidden.
INSERT INTO messages (conversation_id, sender_id, content, masked) VALUES (:'c_listing', :T, 'Call me on 98765 43210', false);
SELECT pg_temp.check('listing chat: the number is hidden and the message is marked',
  (SELECT content = 'Call me on [contact hidden]' AND masked FROM messages WHERE conversation_id = :'c_listing' ORDER BY created_at DESC LIMIT 1));
INSERT INTO messages (conversation_id, sender_id, content, masked) VALUES (:'c_listing', :T, 'Is the flat still free? Rent 12000?', true);
SELECT pg_temp.check('listing chat: a normal message is untouched, and the client cannot mark it masked',
  (SELECT content = 'Is the flat still free? Rent 12000?' AND NOT masked FROM messages WHERE conversation_id = :'c_listing' ORDER BY created_at DESC LIMIT 1));
SELECT pg_temp.check('the screen is told this chat is filtered', public.chat_contact_filtered(:'c_listing'));

-- Two tenants looking for roommates: left alone.
INSERT INTO messages (conversation_id, sender_id, content) VALUES (:'c_roommates', :T, 'my number 9876543210');
SELECT pg_temp.check('roommate chat between tenants: numbers are not hidden',
  (SELECT content = 'my number 9876543210' AND NOT masked FROM messages WHERE conversation_id = :'c_roommates' ORDER BY created_at DESC LIMIT 1));
SELECT pg_temp.check('the screen is told this chat is not filtered', NOT public.chat_contact_filtered(:'c_roommates'));

-- With an owner, even without a listing: hidden.
INSERT INTO messages (conversation_id, sender_id, content) VALUES (:'c_owner', :T, 'email me riya at gmail dot com');
SELECT pg_temp.check('chat with an owner: email hidden',
  (SELECT content = 'email me [contact hidden]' AND masked FROM messages WHERE conversation_id = :'c_owner' ORDER BY created_at DESC LIMIT 1));

-- Members cannot unlock a chat themselves.
SELECT pg_temp.expect_error('a member cannot unlock a chat', format('UPDATE conversations SET contact_unlocked_at = now() WHERE id = %L', :'c_listing'), 'permission denied');
RESET ROLE;

-- Unlocked by the system (Phase 3: confirmed visit or signed agreement): no longer hidden.
UPDATE conversations SET contact_unlocked_at = now() WHERE id = :'c_listing';
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
INSERT INTO messages (conversation_id, sender_id, content) VALUES (:'c_listing', :O, 'Sure, 9876543210');
SELECT pg_temp.check('unlocked chat: numbers can be shared',
  (SELECT content = 'Sure, 9876543210' AND NOT masked FROM messages WHERE conversation_id = :'c_listing' ORDER BY created_at DESC LIMIT 1));
SELECT pg_temp.check('a non-participant learns nothing about a chat', NOT public.chat_contact_filtered(:'c_roommates'));
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
