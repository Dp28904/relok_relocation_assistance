// lib/billing.ts
// Paid listings (migration 025). Pure helpers shared by the server actions, the owner's payment
// screen and the admin's bank-statement import. The price and period come from the database
// (private.app_settings, read through my_billing()); the numbers here are only display defaults.

import { parseCsv } from '@/lib/utils/csv'

export const DEFAULT_PRICE_PAISE = 4900
export const DEFAULT_PERIOD_DAYS = 30

/** What my_billing() returns: everything the owner screens need to know about fees. */
export interface BillingConfig {
  enabled: boolean
  price_paise: number
  period_days: number
  /** True until the owner's first owner-type listing exists (deleted ones count). */
  free_slot_available: boolean
  /** The UPI ID payments go to, or null while it is not configured. */
  upi_id: string | null
  payee_name: string
  /** Online payment through the gateway is switched on (migration 032, switch 'billing_gateway'). */
  online?: boolean
}

export type PaymentStatus = 'pending' | 'submitted' | 'approved' | 'rejected' | 'expired' | 'cancelled'

/** A listing's latest payment, as owner_overview() reports it. */
export interface PlacePayment {
  id: string
  reference: string
  status: PaymentStatus
  amount_paise: number
  utr: string | null
  note: string | null
}

/** "₹49", "₹49.50", "₹65,500", "₹1,50,000" (Indian grouping). */
export function formatRupees(paise: number): string {
  const rupees = paise / 100
  const whole = Number.isInteger(rupees)
  return `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 })}`
}

/** The number a UPI app shows after paying: 12 digits. Spaces typed in are ignored. */
export const cleanUtr = (text: string) => text.replace(/\s/g, '')
export const isValidUtr = (text: string) => /^[0-9]{12}$/.test(cleanUtr(text))

/** A UPI ID like name@bank. */
export const isValidUpiId = (text: string) => /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,255}@[a-zA-Z][a-zA-Z0-9]{1,63}$/.test(text)

/**
 * The payment link every UPI app understands, with the amount and our reference in the note, so the
 * admin can recognise the payment in the bank statement. (No "tr" field: that is for verified merchants
 * and makes some apps refuse the payment.)
 */
export function upiLink(opts: { upiId: string; payeeName: string; amountPaise: number; reference: string }): string {
  const q = new URLSearchParams({
    pa: opts.upiId,
    pn: opts.payeeName,
    am: (opts.amountPaise / 100).toFixed(2),
    cu: 'INR',
    tn: opts.reference,
  })
  // URLSearchParams writes spaces as "+"; UPI apps expect %20.
  return `upi://pay?${q.toString().replace(/\+/g, '%20')}`
}

export interface BankRow {
  utr: string
  amountPaise: number
}

export interface ParsedStatement {
  rows: BankRow[]
  /** Lines that had no 12-digit reference or no money received. Never guessed at. */
  skipped: number
  error?: string
}

const AMOUNT_HEADERS = ['credit', 'deposit', 'cr amount', 'amount credited', 'amount']
const UTR = /(?<![0-9])[0-9]{12}(?![0-9])/

/** "1,234.50", "₹ 49.00", "49" → paise, or null. */
export function toPaise(text: string): number | null {
  const cleaned = text.replace(/[₹,\s]|rs\.?|inr/gi, '')
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null
  return Math.round(Number(cleaned) * 100)
}

/**
 * Reads a bank statement CSV. Banks differ, so it looks for a column called Credit / Deposit / Amount
 * for the money received, and takes the first 12-digit number anywhere in the row as the UTR (it is
 * usually inside the narration, e.g. "UPI/123456789012/…"). Rows without both are skipped, and
 * the server then only approves an exact UTR with an exact amount.
 */
export function parseBankStatement(csv: string): ParsedStatement {
  const table = parseCsv(csv)
  const headerAt = table.findIndex((r) => r.some((c) => AMOUNT_HEADERS.includes(c.trim().toLowerCase())))
  if (headerAt === -1) {
    return { rows: [], skipped: 0, error: 'Could not find the money column. Name it "Credit", "Deposit" or "Amount".' }
  }
  const header = table[headerAt].map((c) => c.trim().toLowerCase())
  const amountCol = AMOUNT_HEADERS.map((h) => header.indexOf(h)).find((i) => i !== -1)!

  const rows: BankRow[] = []
  let skipped = 0
  for (const line of table.slice(headerAt + 1)) {
    const paise = toPaise(line[amountCol] ?? '')
    const utr = line.join(' ').match(UTR)?.[0]
    if (!paise || !utr) {
      if (line.some((c) => c.trim() !== '')) skipped++
      continue
    }
    rows.push({ utr, amountPaise: paise })
  }
  return { rows, skipped }
}

/** Rows back to the smallest CSV parseBankStatement reads: 5,000 payments fit well inside one request. */
export const compactStatement = (rows: BankRow[]) =>
  ['UTR,Amount', ...rows.map((r) => `${r.utr},${(r.amountPaise / 100).toFixed(2)}`)].join('\n')
