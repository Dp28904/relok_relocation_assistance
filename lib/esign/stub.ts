// lib/esign/stub.ts
// A stand-in e-sign provider for development and staging. "Signing" is a button on /agreements/[id]/sign that
// records the signature through the same database function the real webhook uses. It is NOT a legal e-signature.
// Refused when VERCEL_ENV is "production".
import 'server-only'
import { randomUUID } from 'node:crypto'
import type { EsignProvider } from './provider'

export const stubAllowed = () => process.env.ESIGN_PROVIDER === 'stub' && process.env.VERCEL_ENV !== 'production'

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
