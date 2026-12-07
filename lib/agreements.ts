// lib/agreements.ts
// Rent agreements (migration 038): the terms, statuses and labels shared by the deal room and the document.

export type AgreementStatus = 'draft' | 'terms_locked' | 'ready' | 'signing' | 'signed' | 'cancelled'

export interface AgreementTerms {
  rent: number
  deposit: number
  maintenance?: number
  start_date: string
  months: number
  notice_days?: number
  lock_in_months?: number
  rent_due_day?: number
  escalation_pct?: number
  occupants?: number
  furnishing?: string
  extra_clauses?: string
  owner_address?: string
  tenant_address?: string
}

export const AGREEMENT_STATUS_LABEL: Record<AgreementStatus, string> = {
  draft: 'Agreeing the terms',
  terms_locked: 'Terms agreed: fee due',
  ready: 'Ready to sign',
  signing: 'Out for signing',
  signed: 'Signed',
  cancelled: 'Cancelled',
}

/** The steps shown at the top of the deal room. */
export const AGREEMENT_STEPS: { status: AgreementStatus; label: string }[] = [
  { status: 'draft', label: 'Terms' },
  { status: 'terms_locked', label: 'Fee' },
  { status: 'ready', label: 'Send to sign' },
  { status: 'signing', label: 'Sign' },
  { status: 'signed', label: 'Done' },
]

export const stepIndex = (s: AgreementStatus) => Math.max(0, AGREEMENT_STEPS.findIndex((x) => x.status === s))

/** End date: start + months - 1 day. */
export function endDate(start: string, months: number): string {
  const d = new Date(`${start}T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + months)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}
