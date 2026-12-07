"use client";

/* All chat state in one place. Reads and sends go straight from the browser to Supabase
   (Row Level Security decides who can see what), and new messages arrive over realtime.

   Loading is two queries however many conversations there are:
     1. conversations + their listing + participants + the latest messages
     2. the other person's profile for each */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { MAX_MESSAGE_LENGTH, type ChatMessage, type ChatThread } from '../types';

const MESSAGES_PER_THREAD = 50;
const first = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

interface MessageRow {
  id: string;
  sender_id: string;
  content: string;
  created_at: string;
  read_at: string | null;
  masked?: boolean;
}

const toMessage = (m: MessageRow, me: string): ChatMessage => ({
  id: m.id,
  mine: m.sender_id === me,
  text: m.content,
  createdAt: m.created_at,
  state: 'sent',
  read: !!m.read_at,
  masked: !!m.masked,
});

export function useChat(requestedId: string | null) {
  const supabase = useMemo(() => createClient(), []);
  const [me, setMe] = useState<string | null>(null);
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [sendError, setSendError] = useState('');
  const activeRef = useRef<string | null>(null);
  const meRef = useRef<string | null>(null);
  const threadsRef = useRef<ChatThread[]>([]);
  useEffect(() => {
    threadsRef.current = threads;
  }, [threads]);

  const markRead = useCallback(
    (conversationId: string) => {
      supabase.rpc('mark_messages_read', { conv_id: conversationId }).then(() => {});
      setThreads((all) =>
        all.map((t) =>
          t.id === conversationId ? { ...t, messages: t.messages.map((m) => (m.mine ? m : { ...m, read: true })) } : t
        )
      );
    },
    [supabase]
  );

  const load = useCallback(async () => {
    const { data: session } = await supabase.auth.getSession(); // local read, no network
    const uid = session.session?.user.id;
    if (!uid) return setStatus('error');
    setMe(uid);
    meRef.current = uid;

    const { data: convs, error } = await supabase
      .from('conversations')
      .select(
        `id, last_message_at,
         properties(id, title, monthly_rent, locality),
         conversation_participants(user_id),
         messages(id, sender_id, content, created_at, read_at, masked)`
      )
      .order('last_message_at', { ascending: false, nullsFirst: false })
      .order('created_at', { referencedTable: 'messages', ascending: false })
      .limit(MESSAGES_PER_THREAD, { referencedTable: 'messages' });
    if (error) return setStatus('error');

    const partnerOf = new Map<string, string>();
    for (const c of convs ?? []) {
      const other = c.conversation_participants.find((p) => p.user_id !== uid);
      if (other) partnerOf.set(c.id, other.user_id);
    }

    const { data: profiles } = partnerOf.size
      ? await supabase
          .from('profiles')
          .select('id, user_id, full_name, avatar_url, occupation, city')
          .in('user_id', [...new Set(partnerOf.values())])
      : { data: [] };
    const profileOf = new Map((profiles ?? []).map((p) => [p.user_id, p]));

    const next: ChatThread[] = [];
    for (const c of convs ?? []) {
      const partner = profileOf.get(partnerOf.get(c.id) ?? '');
      if (!partner) continue;
      const listing = first(c.properties);
      next.push({
        id: c.id,
        lastAt: c.last_message_at,
        partner: {
          userId: partner.user_id,
          profileId: partner.id,
          name: partner.full_name,
          avatarUrl: partner.avatar_url,
          occupation: partner.occupation,
          city: partner.city,
        },
        listing: listing
          ? { id: listing.id, title: listing.title, rent: listing.monthly_rent, locality: listing.locality }
          : null,
        // Fetched newest-first to apply the limit; shown oldest-first.
        messages: [...c.messages].reverse().map((m) => toMessage(m, uid)),
      });
    }
    setThreads(next);
    setStatus('ready');
  }, [supabase]);

  useEffect(() => {
    load().catch(() => setStatus('error'));
  }, [load]);

  // Open the chat from ?c=<id> once the list is in, otherwise nothing is selected.
  useEffect(() => {
    if (status !== 'ready' || activeRef.current) return;
    if (requestedId && threads.some((t) => t.id === requestedId)) {
      activeRef.current = requestedId;
      setActiveId(requestedId);
      markRead(requestedId);
    }
  }, [status, requestedId, threads, markRead]);

  // Live messages. Row Level Security filters what this person is allowed to receive.
  useEffect(() => {
    const channel = supabase
      .channel('chat-messages')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
        const row = payload.new as MessageRow & { conversation_id: string };
        const uid = meRef.current;
        if (!uid) return;
        const known = threadsRef.current.some((t) => t.id === row.conversation_id);
        setThreads((all) => {
          const next = all.map((t) => {
            if (t.id !== row.conversation_id) return t;
            if (t.messages.some((m) => m.id === row.id)) return t; // my own message, already shown
            return { ...t, lastAt: row.created_at, messages: [...t.messages, toMessage(row, uid)] };
          });
          return next.sort((a, b) => (b.lastAt ?? '').localeCompare(a.lastAt ?? ''));
        });
        if (!known) load(); // someone started a new conversation with me
        else if (row.sender_id !== uid && activeRef.current === row.conversation_id) markRead(row.conversation_id);
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, load, markRead]);

  const select = useCallback(
    (id: string | null) => {
      activeRef.current = id;
      setActiveId(id);
      setSendError('');
      if (id) markRead(id);
    },
    [markRead]
  );

  const patchMessage = (conversationId: string, tempId: string, patch: Partial<ChatMessage>) =>
    setThreads((all) =>
      all.map((t) =>
        t.id === conversationId ? { ...t, messages: t.messages.map((m) => (m.id === tempId ? { ...m, ...patch } : m)) } : t
      )
    );

  const deliver = useCallback(
    async (conversationId: string, tempId: string, text: string) => {
      const uid = meRef.current;
      if (!uid) return;
      const { data, error } = await supabase
        .from('messages')
        .insert({ conversation_id: conversationId, sender_id: uid, content: text })
        .select('id, created_at, content, masked')
        .single();

      if (error) {
        patchMessage(conversationId, tempId, { state: 'failed' });
        setSendError(
          error.code === '42501'
            ? "This message couldn't be delivered. They may have blocked you."
            : error.message.includes('too quickly')
              ? 'You are sending messages too fast. Wait a moment and try again.'
              : 'Message not sent. Check your connection and try again.'
        );
        return;
      }
      setSendError('');
      // The realtime echo may already have added the real row; keep only one copy.
      setThreads((all) =>
        all.map((t) => {
          if (t.id !== conversationId) return t;
          const real = t.messages.some((m) => m.id === data.id);
          const messages = real
            ? t.messages.filter((m) => m.id !== tempId)
            : t.messages.map((m) =>
                m.id === tempId
                  ? // The server may have hidden contact details: show what was actually stored.
                    { ...m, id: data.id, text: data.content, masked: data.masked, createdAt: data.created_at, state: 'sent' as const }
                  : m
              );
          return { ...t, lastAt: data.created_at, messages };
        })
      );
    },
    [supabase]
  );

  const send = useCallback(
    async (text: string) => {
      const conversationId = activeRef.current;
      const body = text.trim();
      if (!conversationId || !body || body.length > MAX_MESSAGE_LENGTH) return;
      const tempId = `tmp-${crypto.randomUUID()}`;
      setThreads((all) =>
        all.map((t) =>
          t.id === conversationId
            ? { ...t, messages: [...t.messages, { id: tempId, mine: true, text: body, createdAt: new Date().toISOString(), state: 'sending', read: false }] }
            : t
        )
      );
      await deliver(conversationId, tempId, body);
    },
    [deliver]
  );

  const retry = useCallback(
    async (messageId: string) => {
      const conversationId = activeRef.current;
      const text = threads.find((t) => t.id === conversationId)?.messages.find((m) => m.id === messageId)?.text;
      if (!conversationId || !text) return;
      patchMessage(conversationId, messageId, { state: 'sending' });
      await deliver(conversationId, messageId, text);
    },
    [threads, deliver]
  );

  const remove = useCallback((id: string) => {
    setThreads((all) => all.filter((t) => t.id !== id));
    if (activeRef.current === id) {
      activeRef.current = null;
      setActiveId(null);
    }
  }, []);

  // Whether contact details are hidden in the open chat (about a listing, or with an owner or broker,
  // and not yet unlocked). Only used to warn before sending; the database does the hiding.
  const [filtered, setFiltered] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (!activeId || activeId in filtered) return;
    supabase.rpc('chat_contact_filtered', { p_conversation: activeId }).then(({ data }) => {
      setFiltered((f) => ({ ...f, [activeId]: data === true }));
    });
  }, [supabase, activeId, filtered]);

  const active = threads.find((t) => t.id === activeId) ?? null;
  const contactFiltered = activeId ? filtered[activeId] === true : false;
  return { me, threads, active, select, send, retry, remove, status, sendError, contactFiltered, reload: load };
}
