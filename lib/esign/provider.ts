// lib/esign/provider.ts
// The e-sign provider behind one small interface (IMPLEMENTATION_PLAN.md D4). Leegality is planned
// (lib/esign/leegality.ts, once sandbox keys exist); until then a stand-in (lib/esign/stub.ts) lets the whole flow
// be built and tested. The stand-in is refused on the production deployment.

export type SignerRole = 'owner' | 'tenant'

export interface Signer {
  role: SignerRole
  name: string
  email: string
}

export interface SentDocument {
  /** The provider's id for the document, stored on the agreement. */
  documentId: string
  /** Where each signer signs. */
  signUrls: Record<SignerRole, string>
}

export interface EsignProvider {
  name: 'stub' | 'leegality'
  /** Uploads the agreement (an HTML/PDF URL the provider can fetch, or the PDF itself) and invites the signers. */
  send(opts: { agreementId: string; title: string; documentUrl: string; signers: Signer[] }): Promise<SentDocument>
}
