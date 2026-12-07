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

// ---------------------------------------------------------------------------
// Emails about listings, requests, reports and appeals.
// One shared layout; every piece of user text goes through escapeHtml.
// ---------------------------------------------------------------------------

interface Layout {
  to: string
  subject: string
  /** Short paragraphs, plain text. Escaped for the HTML version. */
  lines: string[]
  button?: { label: string; href: string }
  /** Shown under the button; "Turn these emails off" is added automatically unless `transactional` is set. */
  footer?: string
  /** True for mail the person needs whatever their settings (account decisions). */
  transactional?: boolean
}

function layout(o: Layout): Email {
  const settings = `${siteUrl()}/profile#notifications`
  const foot = o.footer ?? (o.transactional ? 'You are getting this because of a request on your Relok account.' : 'You can turn these emails off in your profile settings.')
  const text = [...o.lines, o.button ? `${o.button.label}: ${o.button.href}` : '', foot, o.transactional ? '' : `Turn these emails off: ${settings}`]
    .filter(Boolean)
    .join('\n\n')
  const html = `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;color:#0f172a">
${o.lines.map((l) => `  <p style="font-size:15px;line-height:1.5">${escapeHtml(l)}</p>`).join('\n')}
${o.button ? `  <p><a href="${escapeHtml(o.button.href)}" style="display:inline-block;padding:10px 18px;background:#128a4e;color:#fff;border-radius:8px;text-decoration:none">${escapeHtml(o.button.label)}</a></p>` : ''}
  <p style="color:#64748b;font-size:12px">${escapeHtml(foot)}${o.transactional ? '' : ` <a href="${escapeHtml(settings)}" style="color:#64748b">Turn these emails off</a>.`}</p>
</div>`
  return { to: o.to, subject: o.subject, text, html }
}

/** To the owner: someone says they live at one of their places. */
export function residencyRequestEmail(opts: { to: string; personName: string; listingTitle: string }): Email {
  return layout({
    to: opts.to,
    subject: `${opts.personName} says they live at ${opts.listingTitle}`,
    lines: [
      `${opts.personName} sent a request on Relok saying they live at "${opts.listingTitle}".`,
      'Confirm it if it is right. Once you do, they decide whether to be shown on the listing. Decline it if you do not recognise them.',
    ],
    button: { label: 'Review the request', href: `${siteUrl()}/places` },
  })
}

/** To the member: the owner confirmed their request. */
export function residencyConfirmedEmail(opts: { to: string; listingTitle: string }): Email {
  return layout({
    to: opts.to,
    subject: `Confirmed: you live at ${opts.listingTitle}`,
    lines: [
      `The owner confirmed that you live at "${opts.listingTitle}".`,
      'You choose whether your first name and job are shown to people looking at the place. It is off until you agree.',
    ],
    button: { label: 'Choose what is shown', href: `${siteUrl()}/profile#living` },
  })
}

/** To the owner, a week before a listing is paused for not being confirmed. */
export function listingReminderEmail(opts: { to: string; listingTitle: string; listingId: string; days: number; pricePaise?: number }): Email {
  const fee = opts.pricePaise ? rupees(opts.pricePaise) : null
  return layout({
    to: opts.to,
    subject: fee ? `"${opts.listingTitle}" ends in ${opts.days} days` : `Is "${opts.listingTitle}" still available?`,
    lines: fee
      ? [
          `Your listing "${opts.listingTitle}" ends in about ${opts.days} days and will then be paused.`,
          `To keep it live for another 30 days, renew it for ${fee} from My places. If it is already rented, you can mark it as rented instead.`,
        ]
      : [
          `Your listing "${opts.listingTitle}" will be paused in about ${opts.days} days unless you confirm it is still available.`,
          'Out-of-date listings waste everyone\'s time, so we hide them. One tap keeps yours live for another 30 days.',
        ],
    button: fee
      ? { label: 'Renew in My places', href: `${siteUrl()}/places` }
      : { label: 'Yes, still available', href: `${siteUrl()}/rooms/${encodeURIComponent(opts.listingId)}` },
  })
}

/** To the owner, when the listing has just been paused automatically. */
export function listingPausedEmail(opts: { to: string; listingTitle: string; listingId: string; pricePaise?: number }): Email {
  const fee = opts.pricePaise ? rupees(opts.pricePaise) : null
  return layout({
    to: opts.to,
    subject: `"${opts.listingTitle}" was paused`,
    lines: fee
      ? [
          `"${opts.listingTitle}" was paused because its 30 days ended. People can no longer find it.`,
          `Renew it for ${fee} from My places and it goes live again for another 30 days. If it is rented, you can mark it as rented.`,
        ]
      : [
          `We paused "${opts.listingTitle}" because it was not confirmed for 30 days. People can no longer find it.`,
          'If it is still available, renew it and it goes live again straight away. If it is rented, you can mark it as rented.',
        ],
    button: fee
      ? { label: 'Renew in My places', href: `${siteUrl()}/places` }
      : { label: 'Renew the listing', href: `${siteUrl()}/rooms/${encodeURIComponent(opts.listingId)}` },
  })
}

/** To the person who filed a report, once it is closed. The reported person is never named. */
export function reportOutcomeEmail(opts: { to: string; about: 'listing' | 'person'; outcome: 'resolved' | 'dismissed'; note?: string | null }): Email {
  const acted = opts.outcome === 'resolved'
  return layout({
    to: opts.to,
    subject: acted ? 'We acted on your report' : 'We reviewed your report',
    lines: [
      acted
        ? `Thank you for reporting a ${opts.about}. We reviewed it and took action.`
        : `Thank you for reporting a ${opts.about}. We reviewed it and did not find enough to act on this time.`,
      ...(opts.note ? [`Note from our team: ${opts.note}`] : []),
      acted
        ? 'For privacy we cannot share what exactly was done.'
        : 'If something new happens, please report again with more detail. Every report is read.',
    ],
    button: { label: 'Safety centre', href: `${siteUrl()}/safety` },
  })
}

/** To someone who appealed a suspension. Sent whatever the notification settings, because they cannot sign in to see it. */
export function appealDecisionEmail(opts: { to: string; granted: boolean; note?: string | null }): Email {
  return layout({
    to: opts.to,
    transactional: true,
    subject: opts.granted ? 'Your Relok account is restored' : 'About your appeal',
    lines: opts.granted
      ? ['We reviewed your appeal and restored your account. You can sign in again.', ...(opts.note ? [`Note from our team: ${opts.note}`] : [])]
      : [
          'We reviewed your appeal and the suspension stays in place.',
          ...(opts.note ? [`Note from our team: ${opts.note}`] : []),
          'If you have new information, you can appeal again from the sign-in page.',
        ],
    button: opts.granted ? { label: 'Sign in', href: `${siteUrl()}/login` } : undefined,
  })
}

// ---------------------------------------------------------------------------
// Paid listings. None of these is a tax invoice.
// ---------------------------------------------------------------------------

const rupees = (paise: number) => `₹${paise % 100 === 0 ? paise / 100 : (paise / 100).toFixed(2)}`
const longDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })

/** To the owner, right after they send their UTR. */
export function paymentReceivedEmail(opts: { to: string; listingTitle: string; reference: string; amountPaise: number }): Email {
  return layout({
    to: opts.to,
    transactional: true,
    subject: `We have your payment details for "${opts.listingTitle}"`,
    lines: [
      `Thank you. We received the UPI reference for your ${rupees(opts.amountPaise)} payment (${opts.reference}) for "${opts.listingTitle}".`,
      'We check it against our bank account and make the listing live as soon as it matches, usually within a day. You will get another email then.',
    ],
    button: { label: 'See my places', href: `${siteUrl()}/places` },
  })
}

/** To the owner, when the payment is confirmed and the listing is live. */
export function paymentApprovedEmail(opts: { to: string; listingTitle: string; listingId: string; reference: string; amountPaise: number; validUntil: string }): Email {
  return layout({
    to: opts.to,
    transactional: true,
    subject: `"${opts.listingTitle}" is live`,
    lines: [
      `We confirmed your ${rupees(opts.amountPaise)} payment (${opts.reference}). "${opts.listingTitle}" is live until ${longDate(opts.validUntil)}.`,
      'We will remind you a week before it ends, so renewing is easy. Keep this email as your payment record.',
    ],
    button: { label: 'View my listing', href: `${siteUrl()}/rooms/${encodeURIComponent(opts.listingId)}` },
  })
}

/** To the owner, when we could not match the payment. */
export function paymentRejectedEmail(opts: { to: string; listingTitle: string; reference: string; note?: string | null }): Email {
  return layout({
    to: opts.to,
    transactional: true,
    subject: `We could not confirm your payment for "${opts.listingTitle}"`,
    lines: [
      `We could not match payment ${opts.reference} for "${opts.listingTitle}" in our bank account, so the listing is not live yet.`,
      ...(opts.note ? [`Note from our team: ${opts.note}`] : []),
      'If you have paid, open My places and send the 12-digit UTR again. If something looks wrong, reply to this email.',
    ],
    button: { label: 'Open My places', href: `${siteUrl()}/places` },
  })
}

/** To Relok staff: someone asked for help relocating (/relocate, migration 031). */
export function newRelocationLeadEmail(opts: {
  to: string
  name: string
  kind: 'employee' | 'hr'
  company: string | null
  workplace: string
  people: number
  arrival: string | null
  services: string[]
}): Email {
  const who = opts.kind === 'hr' ? `${opts.company ?? 'A company'} (HR / admin)` : opts.name
  const lines = [
    `From: ${opts.name}${opts.company ? `, ${opts.company}` : ''}`,
    `Workplace: ${opts.workplace}`,
    `People: ${opts.people}`,
    `Arriving: ${opts.arrival ?? 'not given'}`,
    `Wants: ${opts.services.length ? opts.services.join(', ') : 'not given'}`,
  ]
  const url = `${siteUrl()}/admin#leads`
  return {
    to: opts.to,
    subject: `New relocation lead: ${who}`,
    text: `${lines.join('\n')}\n\nOpen Admin → Leads: ${url}\n\nContact details are in the admin area, not in this email.`,
    html: `<p>${lines.map(escapeHtml).join('<br>')}</p><p><a href="${url}">Open Admin → Leads</a></p><p style="color:#666">Contact details are in the admin area, not in this email.</p>`,
  }
}

/** Visits (migration 037): one template for every update, to the other person. No address or phone in the email. */
export function visitUpdateEmail(opts: {
  to: string
  kind: 'requested' | 'confirmed' | 'declined' | 'cancelled'
  personName: string
  listingTitle: string
  when?: string | null
}): Email {
  const copy = {
    requested: [`${opts.personName} wants to visit ${opts.listingTitle}`, `${opts.personName} asked to visit "${opts.listingTitle}" and suggested some times. Pick one that works for you, or decline.`, 'Choose a time'],
    confirmed: [`Your visit to ${opts.listingTitle} is confirmed`, `${opts.personName} confirmed your visit${opts.when ? ` on ${opts.when}` : ''}. The exact address opens in Relok 3 hours before the visit.`, 'See the visit'],
    declined: [`${opts.personName} could not do your visit`, `${opts.personName} declined the visit to "${opts.listingTitle}". You can message them on Relok to find another time, or look at other places.`, 'Open Relok'],
    cancelled: [`Visit to ${opts.listingTitle} cancelled`, `${opts.personName} cancelled the visit to "${opts.listingTitle}".`, 'Open Relok'],
  }[opts.kind]
  return layout({ to: opts.to, subject: copy[0], lines: [copy[1]], button: { label: copy[2], href: `${siteUrl()}/visits` } })
}

/** Rent agreements (migration 038): one template for every update, to the other party. */
export function agreementUpdateEmail(opts: {
  to: string
  kind: 'started' | 'terms_changed' | 'accepted' | 'locked' | 'sent' | 'signed' | 'cancelled'
  personName: string
  listingTitle: string
  href: string
}): Email {
  const n = opts.personName
  const t = opts.listingTitle
  const copy = {
    started: [`${n} started a rent agreement for ${t}`, `${n} started a rent agreement for "${t}" on Relok. Check the terms, add your permanent address and accept them.`, 'Open the agreement'],
    terms_changed: [`${n} changed the agreement terms`, `${n} changed the terms of the agreement for "${t}". Please read them again: you need to accept the new version.`, 'Check the terms'],
    accepted: [`${n} accepted the agreement terms`, `${n} accepted the terms for "${t}". Accept them too and they are locked.`, 'Open the agreement'],
    locked: [`Agreement terms agreed for ${t}`, `You and ${n} agreed the terms for "${t}". The next step is the agreement fee, then signing online.`, 'Continue'],
    sent: [`Your agreement for ${t} is ready to sign`, `${n} sent the agreement for "${t}" for signing. Sign it online with your Aadhaar OTP.`, 'Sign the agreement'],
    signed: [`Agreement signed for ${t}`, `The agreement for "${t}" is signed by both of you. You can download it on Relok. You can now share phone numbers in your Relok chat.`, 'See the agreement'],
    cancelled: [`Agreement for ${t} cancelled`, `${n} cancelled the agreement for "${t}".`, 'Open Relok'],
  }[opts.kind]
  return layout({ to: opts.to, subject: copy[0], lines: [copy[1]], button: { label: copy[2], href: opts.href } })
}

/** Daily job (migration 039): the agreement ends soon, or the police registration is still to do. */
export function agreementReminderEmail(opts: { to: string; kind: 'renewal' | 'police'; listingTitle: string; href: string; ends?: string }): Email {
  return opts.kind === 'renewal'
    ? layout({
        to: opts.to,
        subject: `Your rent agreement for ${opts.listingTitle} ends soon`,
        lines: [`The agreement for "${opts.listingTitle}" ends on ${opts.ends}. If you are staying on, renew it on Relok: the terms carry over and you both sign online again.`],
        button: { label: 'Renew the agreement', href: opts.href },
      })
    : layout({
        to: opts.to,
        subject: `Tenant police registration for ${opts.listingTitle}`,
        lines: [`The tenant registration for "${opts.listingTitle}" is still marked as not done. Registering your tenant with the Gujarat Police is required. Relok has the details ready for you.`],
        button: { label: 'Open the checklist', href: opts.href },
      })
}

/** Company accounts (migration 040): an invite to join a company's Relok account. The link is single use. */
export function orgInviteEmail(opts: { to: string; orgName: string; role: 'org_admin' | 'hr' | 'employee'; link: string }): Email {
  const employee = opts.role === 'employee'
  return layout({
    to: opts.to,
    subject: employee ? `${opts.orgName} is helping you move with Relok` : `Set up ${opts.orgName}'s Relok account`,
    lines: employee
      ? [`${opts.orgName} uses Relok to help staff find a home in Gandhinagar and Ahmedabad: verified places, visits, the rent agreement and move-in.`,
         `Sign in (or create your Relok account) with this email address, ${opts.to}, then accept. Your HR team will see how your move is going (visit booked, agreement signed, moved in), never your messages or payments.`]
      : [`You have been added to ${opts.orgName}'s company account on Relok, to invite and follow the people you are relocating.`,
         `Sign in (or create your Relok account) with this email address, ${opts.to}, then accept.`],
    button: { label: 'Accept the invite', href: opts.link },
  })
}
