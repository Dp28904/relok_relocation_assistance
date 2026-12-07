-- 030_chat_contact_filter.sql  (MASTER_PLAN.md step 1.3, IMPLEMENTATION_PLAN.md D7)
-- Phone numbers, email addresses and messaging-app links are hidden in chats where a deal could be
-- taken outside Relok, until the conversation is unlocked.
--
-- Why a trigger: the browser inserts chat messages straight into this table (features/chats/hooks/useChat.ts),
-- so a server action would never see them. A BEFORE INSERT trigger covers the app and direct API calls alike.
--
-- Which chats are filtered (private.conversation_filtered):
--   * any chat about a listing (conversations.property_id is set), and
--   * any chat where a participant is an owner or a broker.
--   Chats between two tenants looking for roommates are left alone: sharing a number there is normal.
--   A conversation with contact_unlocked_at set is never filtered. Only SECURITY DEFINER functions set it
--   (Phase 3: a confirmed visit or a signed agreement). Members cannot write it (no UPDATE grant on conversations).
--
-- What is hidden (private.mask_contacts), each replaced by '[contact hidden]':
--   * email addresses, including "name at gmail dot com" and "name(at)gmail(dot)com"
--   * Indian mobile numbers written with digits, with or without +91 / 0, spaces, dots, dashes or brackets
--   * mobile numbers spelled out in words ("nine eight seven ..."), alone or mixed with digits
--   * wa.me, api.whatsapp.com, chat.whatsapp.com and t.me links
-- The same rules live in lib/contact-filter.ts for the warning shown before sending; keep them in step
-- (tests/contact-filter.test.ts and supabase/tests/chat_filter_test.sql use the same examples).
--
-- The original text is not stored anywhere. messages.masked tells the sender why their text changed.

ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS contact_unlocked_at timestamptz;
ALTER TABLE public.messages     ADD COLUMN IF NOT EXISTS masked boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.conversations.contact_unlocked_at IS 'Set by booking/agreement functions only. From then on, contact details are not hidden in this chat.';
COMMENT ON COLUMN public.messages.masked IS 'True when contact details were hidden from this message (migration 030).';

-- ---------------------------------------------------------------------------
-- 1. The masking rules
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.mask_contacts(p_text text)
RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  t text := p_text;
  hidden constant text := '[contact hidden]';
  word constant text := '(zero|oh|one|two|three|four|five|six|seven|eight|nine|double|triple)';
  m text[];
  digits text;
  core text;
BEGIN
  IF t IS NULL OR t = '' THEN RETURN t; END IF;

  -- Messaging-app links.
  t := regexp_replace(t, '(https?://)?(www\.)?(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|t\.me)/\S*', hidden, 'gi');

  -- Email addresses, written normally or disguised.
  t := regexp_replace(t, '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+', hidden, 'g');
  t := regexp_replace(t,
    '[A-Za-z0-9._%+-]+\s*(\(at\)|\[at\]|\{at\}|\s+at\s+)\s*[A-Za-z0-9-]+\s*(\.|\(dot\)|\[dot\]|\{dot\}|\s+dot\s+)\s*(com|in|co|org|net|co\.in)\M',
    hidden, 'gi');

  -- Numbers in digits: a run of digits with single separators between them. Hidden only when it is an
  -- Indian mobile number (10 digits starting 6-9, optionally after 0, 91 or +91), so rents, dates and
  -- "12000 15000" are left alone.
  FOR m IN SELECT regexp_matches(t, '[(+]{0,2}\d(?:[\s.\-()]{0,2}\d){9,13}', 'g') LOOP
    digits := regexp_replace(m[1], '\D', '', 'g');
    core := CASE
      WHEN length(digits) = 10 THEN digits
      WHEN length(digits) = 11 AND left(digits, 1) = '0' THEN right(digits, 10)
      WHEN length(digits) = 12 AND left(digits, 2) = '91' THEN right(digits, 10)
      ELSE NULL END;
    IF core ~ '^[6-9]' THEN
      t := replace(t, m[1], hidden);
    END IF;
  END LOOP;

  -- Numbers spelled out, alone or mixed with digits: ten or more number words/digits in a row,
  -- at least one of them a word.
  FOR m IN SELECT regexp_matches(t, '((?:\m' || word || '\M[\s,.\-]*|\d[\s,.\-]*){10,})', 'gi') LOOP
    IF m[1] ~* '[a-z]' THEN
      t := replace(t, rtrim(m[1], E' ,.-\t\n'), hidden);
    END IF;
  END LOOP;

  RETURN rtrim(t);
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Which conversations are filtered
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.conversation_filtered(p_conversation uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.contact_unlocked_at IS NULL
     AND (c.property_id IS NOT NULL
          OR EXISTS (SELECT 1 FROM conversation_participants cp JOIN users u ON u.id = cp.user_id
                      WHERE cp.conversation_id = c.id AND u.role::text IN ('owner', 'broker')))
    FROM conversations c WHERE c.id = p_conversation
$$;

-- For the chat screen: should the "contact details will be hidden" note be shown? Participants only.
CREATE OR REPLACE FUNCTION public.chat_contact_filtered(p_conversation uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, private AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM conversation_participants WHERE conversation_id = p_conversation AND user_id = auth.uid()) THEN
    RETURN false;
  END IF;
  RETURN coalesce(private.conversation_filtered(p_conversation), false);
END;
$$;
REVOKE ALL ON FUNCTION public.chat_contact_filtered(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_contact_filtered(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. The trigger
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.messages_mask_contacts()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE cleaned text;
BEGIN
  NEW.masked := false;  -- never trust the client's value
  IF coalesce(private.conversation_filtered(NEW.conversation_id), false) THEN
    cleaned := private.mask_contacts(NEW.content);
    IF cleaned IS DISTINCT FROM NEW.content THEN
      NEW.content := cleaned;
      NEW.masked := true;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Named to run after enforce_message_rate (triggers fire in name order) and before the notification
-- trigger reads the content, so emails never carry a hidden number either.
DROP TRIGGER IF EXISTS messages_mask_contacts ON public.messages;
CREATE TRIGGER messages_mask_contacts
  BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.messages_mask_contacts();
