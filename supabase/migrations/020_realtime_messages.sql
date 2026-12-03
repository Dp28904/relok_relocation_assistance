-- 020_realtime_messages.sql
-- Live chat: the browser subscribes to INSERTs on public.messages. Row Level Security
-- still decides which rows each person receives, so this does not widen access.
-- Idempotent, and a no-op on databases without the Supabase realtime publication.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'messages'
     )
  THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
  END IF;
END $$;
