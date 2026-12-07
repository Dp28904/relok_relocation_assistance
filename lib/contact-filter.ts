// lib/contact-filter.ts
// The same rules as private.mask_contacts() in supabase/migrations/030_chat_contact_filter.sql.
// The database is what actually hides contact details; this copy only lets the chat box warn
// BEFORE sending ("your number will be hidden"). Keep the two in step: tests/contact-filter.test.ts
// and supabase/tests/chat_filter_test.sql use the same examples.

export const CONTACT_HIDDEN = '[contact hidden]'

const WORD = '(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|double|triple)'

const LINK = /(https?:\/\/)?(www\.)?(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|t\.me)\/\S*/gi
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+/g
const EMAIL_DISGUISED =
  /[A-Za-z0-9._%+-]+\s*(\(at\)|\[at\]|\{at\}|\s+at\s+)\s*[A-Za-z0-9-]+\s*(\.|\(dot\)|\[dot\]|\{dot\}|\s+dot\s+)\s*(com|in|co|org|net|co\.in)\b/gi
const DIGITS = /[(+]{0,2}\d(?:[\s.\-()]{0,2}\d){9,13}/g
const SPELLED = new RegExp(`(?:\\b${WORD}\\b[\\s,.\\-]*|\\d[\\s,.\\-]*){10,}`, 'gi')

/** An Indian mobile number: 10 digits starting 6-9, optionally after 0, 91 or +91. */
function isMobile(run: string): boolean {
  const d = run.replace(/\D/g, '')
  const core =
    d.length === 10 ? d : d.length === 11 && d.startsWith('0') ? d.slice(1) : d.length === 12 && d.startsWith('91') ? d.slice(2) : null
  return !!core && /^[6-9]/.test(core)
}

/** The text as it will be stored in a filtered chat. */
export function maskContacts(text: string): string {
  let t = text
  if (!t) return t
  t = t.replace(LINK, CONTACT_HIDDEN)
  t = t.replace(EMAIL, CONTACT_HIDDEN)
  t = t.replace(EMAIL_DISGUISED, CONTACT_HIDDEN)
  t = t.replace(DIGITS, (run) => (isMobile(run) ? CONTACT_HIDDEN : run))
  t = t.replace(SPELLED, (run) => {
    if (!/[a-z]/i.test(run)) return run
    const trail = run.match(/[\s,.\-]*$/)?.[0] ?? ''
    return CONTACT_HIDDEN + trail
  })
  return t.trimEnd()
}

/** True when sending this text in a filtered chat would hide part of it. */
export function hasContactDetails(text: string): boolean {
  return maskContacts(text) !== text.trimEnd()
}
