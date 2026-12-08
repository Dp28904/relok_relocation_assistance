// lib/notify/sms.ts
// Text messages to people who may not have a Relok account (the owner approving a broker listing, migration 046).
// Indian SMS needs TRAI DLT registration of the sender ID and templates; WhatsApp needs approved Business API templates.
// Until one is set up (SMS_PROVIDER), nothing is sent and sending is refused, EXCEPT in development with
// SMS_PROVIDER=log, which writes the message to the server log. Never shown to the person who asked for it.
import 'server-only'
import { testShortcutsAllowed } from '@/lib/test-shortcuts'

export function smsReady(): boolean {
  return process.env.SMS_PROVIDER === 'log' && testShortcutsAllowed()
}

/** Sends the consent link and code to the owner's mobile. Throws when no provider is set up. */
export async function sendOwnerConsent(opts: { phone: string; ownerName: string; broker: string; link: string; code: string }): Promise<void> {
  const text = `Relok: ${opts.broker} wants to list your property. Check the details and approve with code ${opts.code} (10 min): ${opts.link}`
  if (smsReady()) {
    console.info(`[sms:log] to ${opts.phone.slice(0, 3)}••••${opts.phone.slice(-4)}: ${text}`)
    return
  }
  throw new Error('Text messages to owners are being set up. Please try again later.')
}
