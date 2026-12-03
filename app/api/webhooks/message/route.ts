import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { newMessageEmail, sendEmail } from '@/lib/email';
import { tryHit } from '@/lib/security/rate-limit';

export const dynamic = 'force-dynamic';

const Body = z.object({ message_id: z.string().uuid() });

/** Constant-time comparison, so the secret can't be guessed from response timing. */
function secretMatches(given: string | null): boolean {
  const expected = process.env.WEBHOOK_SECRET;
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Called by the database (trigger notify_new_message, migration 019) after a
 * chat message is saved. Emails the other person unless they turned it off,
 * their account is suspended, or they were already emailed about this
 * conversation in the last 15 minutes.
 *
 * Authenticated by the x-webhook-secret header; not reachable with a session.
 */
export async function POST(request: Request) {
  if (!secretMatches(request.headers.get('x-webhook-secret'))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'bad request' }, { status: 400 });

  const db = createAdminClient();

  const { data: message } = await db
    .from('messages')
    .select('id, conversation_id, sender_id, content')
    .eq('id', parsed.data.message_id)
    .maybeSingle();
  if (!message) return NextResponse.json({ status: 'ignored' });

  const { data: others } = await db
    .from('conversation_participants')
    .select('user_id')
    .eq('conversation_id', message.conversation_id)
    .neq('user_id', message.sender_id);
  const recipientId = others?.[0]?.user_id;
  if (!recipientId) return NextResponse.json({ status: 'ignored' });

  const [{ data: recipient }, { data: settings }, { data: sender }] = await Promise.all([
    db.from('users').select('email, is_active').eq('id', recipientId).maybeSingle(),
    db.from('notification_settings').select('email_messages').eq('user_id', recipientId).maybeSingle(),
    db.from('profiles').select('full_name').eq('user_id', message.sender_id).maybeSingle(),
  ]);

  if (!recipient?.is_active || settings?.email_messages === false || recipient.email.endsWith('@users.noemail')) {
    return NextResponse.json({ status: 'skipped' });
  }

  // At most one email per conversation every 15 minutes.
  const first = await tryHit({ key: `notify:${recipientId}:${message.conversation_id}`, max: 1, windowSeconds: 15 * 60 });
  if (!first) return NextResponse.json({ status: 'throttled' });

  const sent = await sendEmail(
    newMessageEmail({
      to: recipient.email,
      fromName: sender?.full_name ?? 'Someone',
      excerpt: message.content,
      conversationId: message.conversation_id,
    })
  );
  return NextResponse.json({ status: sent ? 'sent' : 'not_sent' });
}
