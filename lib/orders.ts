// lib/orders.ts
// Shapes and helpers for orders and invoices (migrations 032-034). Shared by /billing, the invoice page and Admin → Orders.

export type OrderStatus = 'created' | 'paid' | 'failed' | 'expired' | 'refunded'

export interface MyOrder {
  id: string
  product_code: string
  product_name: string
  subject_id: string | null
  subject_title: string | null
  amount_paise: number
  gst_paise: number
  status: OrderStatus
  invoice_no: string | null
  created_at: string
  paid_at: string | null
  refunded_at: string | null
}

export interface AdminOrder extends MyOrder {
  user_id: string | null
  user_email: string | null
  user_name: string | null
  provider_order_id: string | null
  provider_payment_id: string | null
  failure_reason: string | null
  refund_note: string | null
}

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  created: 'Not paid',
  paid: 'Paid',
  failed: 'Failed',
  expired: 'Not paid',
  refunded: 'Refunded',
}

/**
 * GST split of a GST-inclusive amount. Relok is in Gujarat; for a buyer in Gujarat GST is CGST + SGST (half each),
 * otherwise IGST. The buyer's state is not collected yet, so invoices assume Gujarat (to confirm with the CA).
 */
export function gstSplit(amountPaise: number, gstPaise: number) {
  const half = Math.floor(gstPaise / 2)
  return { taxable: amountPaise - gstPaise, cgst: half, sgst: gstPaise - half, total: amountPaise }
}

/**
 * GST split for a company invoice (migration 043). Relok is registered in Gujarat (state code 24): a buyer whose GSTIN
 * starts with 24 pays CGST + SGST; any other state pays IGST. Without a GSTIN, Gujarat is assumed (to confirm with the CA).
 */
export function gstForBuyer(gstPaise: number, buyerGstin: string | null | undefined, sellerState = '24') {
  const intra = !buyerGstin || buyerGstin.slice(0, 2) === sellerState
  const half = Math.floor(gstPaise / 2)
  return intra ? { kind: 'intra' as const, cgst: half, sgst: gstPaise - half, igst: 0 } : { kind: 'inter' as const, cgst: 0, sgst: 0, igst: gstPaise }
}
