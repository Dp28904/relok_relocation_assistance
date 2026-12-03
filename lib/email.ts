// lib/email.ts
// Transactional email through Resend's HTTP API (no SDK needed).
// Without RESEND_API_KEY every send is skipped and logged, so development and
// staging never email real people by accident.
import 'server-only'

export interface Email {
  to: string
  subject: string
  html: string
  text: string
}

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

export const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '')

/** Returns true when the provider accepted the email. Never throws. */
export async function sendEmail(email: Email): Promise<boolean> {
  const key = process.env.RESEND_API_KEY
  if (!key) {
    console.info(`[email] skipped (no RESEND_API_KEY): "${email.subject}"`)
    return false
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || 'Relok <notifications@relok.in>',
        to: [email.to],
        subject: email.subject,
        html: email.html,
        text: email.text,
      }),
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) {
      console.error('[email] provider rejected the email:', res.status)
      return false
    }
    return true
  } catch (err) {
    console.error('[email] send failed:', err instanceof Error ? err.message : err)
    return false
  }
}

/** "New message from Riya" email. Content is escaped; the excerpt is short on purpose. */
export function newMessageEmail(opts: { to: string; fromName: string; excerpt: string; conversationId: string }): Email {
  const base = siteUrl()
  const link = `${base}/chats?c=${encodeURIComponent(opts.conversationId)}`
  const settings = `${base}/profile#notifications`
  const excerpt = opts.excerpt.length > 160 ? `${opts.excerpt.slice(0, 157)}…` : opts.excerpt
  const name = escapeHtml(opts.fromName)

  return {
    to: opts.to,
    subject: `New message from ${opts.fromName} on Relok`,
    text: `${opts.fromName} sent you a message on Relok:\n\n"${excerpt}"\n\nReply: ${link}\n\nTurn these emails off: ${settings}`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;color:#0f172a">
  <p style="font-size:16px"><strong>${name}</strong> sent you a message on Relok:</p>
  <blockquote style="margin:12px 0;padding:12px 16px;background:#f8fafc;border-left:3px solid #128a4e;border-radius:4px">${escapeHtml(excerpt)}</blockquote>
  <p><a href="${link}" style="display:inline-block;padding:10px 18px;background:#128a4e;color:#fff;border-radius:8px;text-decoration:none">Reply on Relok</a></p>
  <p style="color:#64748b;font-size:12px">You get at most one email per conversation every 15 minutes. <a href="${settings}" style="color:#64748b">Turn these emails off</a>.</p>
</div>`,
  }
}
