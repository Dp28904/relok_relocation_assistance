// lib/esign/stub.ts
// A stand-in e-sign provider for development and staging. "Signing" is a button on /agreements/[id]/sign that
// records the signature through the same database function the real webhook uses. It is NOT a legal e-signature.
// Refused on production servers (lib/test-shortcuts.ts).
import 'server-only'
import { randomUUID } from 'node:crypto'
import type { EsignProvider } from './provider'
import { testShortcutsAllowed } from '@/lib/test-shortcuts'

export const stubAllowed = () => process.env.ESIGN_PROVIDER === 'stub' && testShortcutsAllowed()

export const stubEsign: EsignProvider = {
  name: 'stub',
  async send({ agreementId }) {
    const documentId = `stub_${randomUUID()}`
    return {
      documentId,
      signUrls: { owner: `/agreements/${agreementId}/sign`, tenant: `/agreements/${agreementId}/sign` },
    }
  },
}
