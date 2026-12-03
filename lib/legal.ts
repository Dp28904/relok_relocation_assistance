// lib/legal.ts
// Who the legal pages say you are. Set these in the environment before launch
// (see .env.example); the defaults are placeholders.
export const LEGAL = {
  product: 'Relok',
  company: process.env.NEXT_PUBLIC_COMPANY_NAME || 'Relok',
  address: process.env.NEXT_PUBLIC_COMPANY_ADDRESS || 'Ahmedabad, Gujarat, India',
  supportEmail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'support@relok.in',
  safetyEmail: process.env.NEXT_PUBLIC_SAFETY_EMAIL || 'safety@relok.in',
  /** Grievance officer under the IT Rules: name and email must be real before launch. */
  grievanceOfficer: process.env.NEXT_PUBLIC_GRIEVANCE_OFFICER || 'Grievance Officer',
  grievanceEmail: process.env.NEXT_PUBLIC_GRIEVANCE_EMAIL || 'grievance@relok.in',
  lastUpdated: '3 December 2026',
} as const;
