// lib/phone.ts
// Indian mobile numbers. Relok verifies one number per member with a code sent by SMS (Supabase Auth).
// Stored the way Supabase stores it: country code and number, digits only ("919876543210").
// Pure functions, safe for client and server code.

/**
 * "98765 43210", "+91 98765-43210", "09876543210", "919876543210" → "919876543210".
 * Null when it is not a valid Indian mobile number (10 digits starting with 6, 7, 8 or 9).
 */
export function normalizeIndianMobile(input: string | null | undefined): string | null {
  let digits = (input ?? '').replace(/[\s\-().]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (!/^\d+$/.test(digits)) return null;
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? `91${digits}` : null;
}

/** "919876543210" → "+91 98765 43210" */
export function formatPhone(stored: string | null | undefined): string {
  const d = (stored ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) return `+91 ${d.slice(2, 7)} ${d.slice(7)}`;
  return stored ?? '';
}

/** "919876543210" → "+91 ••••• ••210", for places where the whole number need not show. */
export function maskPhone(stored: string | null | undefined): string {
  const d = (stored ?? '').replace(/\D/g, '');
  return d.length >= 4 ? `+91 ••••• ••${d.slice(-3)}` : '';
}

/** A 6-digit code, as typed (spaces allowed). */
export const isOtp = (code: string) => /^\d{6}$/.test(code.replace(/\s/g, ''));
