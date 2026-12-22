import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { agreementReminderEmail, listingPausedEmail, listingReminderEmail, sendEmail, siteUrl } from '@/lib/email';
import { secretMatches } from '@/lib/security/secret';
import { EXPIRE_DAYS, REMIND_DAYS } from '@/lib/listing-freshness';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface Due {
  id: string;
  title: string;
  email: string;
  send: boolean;
  /** Owner listing with billing on: the email asks for payment, not a free confirmation. */
  billable?: boolean;
}

/**
 * Runs once a day (vercel.json). Pauses live listings that were not confirmed for 30 days and
 * reminds owners a week earlier, then emails them. The database function does the selecting and
 * updating in one step and is safe to run twice, so a retry never double-sends.
 *
 * Vercel Cron calls this with "Authorization: Bearer <CRON_SECRET>". Anything else is refused.
 */
export async function GET(request: Request) {
  const bearer = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? null;
  if (!secretMatches(bearer, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const { data, error } = await createAdminClient().rpc('run_listing_freshness', {
    p_expire_days: EXPIRE_DAYS,
    p_remind_days: REMIND_DAYS,
  });
  if (error) {
    console.error('[cron:listing-freshness] failed:', error.message);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }

  const result = data as unknown as { expired: Due[]; reminded: Due[]; price_paise?: number };
  const jobs = [
    ...result.reminded.filter((d) => d.send).map((d) => () => sendEmail(listingReminderEmail({ to: d.email, listingTitle: d.title, listingId: d.id, days: REMIND_DAYS, pricePaise: d.billable ? result.price_paise : undefined }))),
    ...result.expired.filter((d) => d.send).map((d) => () => sendEmail(listingPausedEmail({ to: d.email, listingTitle: d.title, listingId: d.id, pricePaise: d.billable ? result.price_paise : undefined }))),
  ].slice(0, 500);

  // Ten at a time, so one slow provider call cannot hold up all the others.
  let sent = 0;
  for (let i = 0; i < jobs.length; i += 10) {
    const settled = await Promise.allSettled(jobs.slice(i, i + 10).map((run) => run()));
    sent += settled.filter((s) => s.status === 'fulfilled' && s.value).length;
  }

  // Relocation leads (migration 031): personal details are deleted 18 months after the last update unless won.
  // Runs here to stay within the cron jobs the plan allows; a failure does not fail the listing job.
  const purge = await createAdminClient().rpc('purge_old_relocation_requests');
  // Online orders nobody paid within a day are closed (migration 032).
  const expired = await createAdminClient().rpc('expire_stale_orders');
  // Featured periods that ended (migration 035): stop sorting them first.
  const unfeatured = await createAdminClient().rpc('clear_expired_featured');
  if (unfeatured.error) console.error('[cron:listing-freshness] featured clean-up failed:', unfeatured.error.message);
  if (expired.error) console.error('[cron:listing-freshness] order expiry failed:', expired.error.message);
  if (purge.error) console.error('[cron:listing-freshness] lead purge failed:', purge.error.message);

  // Verification documents (migration 045): delete files 90 days after the decision.
  const docs = await createAdminClient().rpc('purge_verification_documents');
  if (docs.error) console.error('[cron:listing-freshness] document purge failed:', docs.error.message);
  else if ((docs.data as string[] | null)?.length) {
    const paths = docs.data as string[];
    const { error } = await createAdminClient().storage.from('documents').remove(paths);
    if (error) {
      console.error('[cron:listing-freshness] removing document files failed:', error.message);
      // The function already marked them deleted; undo that so tomorrow's run tries again instead of keeping ID papers forever.
      const undo = await createAdminClient().from('verification_documents').update({ deleted_at: null }).in('storage_path', paths);
      if (undo.error) console.error('[cron:listing-freshness] could not queue the documents again:', undo.error.message);
    }
  }

  // Agreements (migration 039): renewal reminders 30 days before the end; police registration still to do.
  const reminders = await createAdminClient().rpc('run_agreement_reminders');
  let agreementEmails = 0;
  if (reminders.error) console.error('[cron:listing-freshness] agreement reminders failed:', reminders.error.message);
  else {
    const r = reminders.data as unknown as { renewals: { id: string; title: string | null; ends: string; emails: string[] | null }[]; police: { id: string; title: string | null; email: string | null }[] };
    const mails = [
      ...r.renewals.flatMap((x) => (x.emails ?? []).map((to) => agreementReminderEmail({ to, kind: 'renewal', listingTitle: x.title ?? 'your place', ends: x.ends, href: `${siteUrl()}/agreements/${x.id}` }))),
      ...r.police.filter((x) => x.email).map((x) => agreementReminderEmail({ to: x.email!, kind: 'police', listingTitle: x.title ?? 'your place', href: `${siteUrl()}/agreements/${x.id}` })),
    ].slice(0, 300);
    for (let i = 0; i < mails.length; i += 10) {
      const settled = await Promise.allSettled(mails.slice(i, i + 10).map((m) => sendEmail(m)));
      agreementEmails += settled.filter((s) => s.status === 'fulfilled' && s.value).length;
    }
  }

  return NextResponse.json({ agreementEmails, paused: result.expired.length, reminded: result.reminded.length, emailed: sent, leadsPurged: purge.data ?? 0, ordersExpired: expired.data ?? 0, featuredCleared: unfeatured.data ?? 0 });
}
