// lib/relocation.ts
// Options for the /relocate request form (migration 031). Shared by the form, the server action and Admin → Leads.

export const RELOCATION_SERVICES = [
  { key: 'house_search', label: 'Find a home' },
  { key: 'temporary_stay', label: 'Furnished stay for the first weeks' },
  { key: 'agreement', label: 'Rent agreement' },
  { key: 'police_registration', label: 'Tenant police registration' },
  { key: 'movers', label: 'Packers and movers' },
  { key: 'furniture', label: 'Furniture on rent' },
  { key: 'airport_pickup', label: 'Airport pickup' },
  { key: 'school', label: 'School shortlist' },
  { key: 'foreign_paperwork', label: 'Paperwork for foreign staff' },
  { key: 'interpreter', label: 'Interpreter' },
] as const

export type RelocationService = (typeof RELOCATION_SERVICES)[number]['key']
export const RELOCATION_SERVICE_KEYS = RELOCATION_SERVICES.map((s) => s.key) as [RelocationService, ...RelocationService[]]

/** Where people work. "Other" lets them type their own. */
export const WORKPLACES = ['GIFT City', 'Infocity', 'Gandhinagar sectors', 'Sanand', 'Dholera', 'SG Highway', 'Other'] as const

export const LEAD_STATUSES = ['new', 'contacted', 'quoted', 'won', 'lost'] as const
export type LeadStatus = (typeof LEAD_STATUSES)[number]
export const LEAD_STATUS_LABEL: Record<LeadStatus, string> = {
  new: 'New',
  contacted: 'Contacted',
  quoted: 'Quoted',
  won: 'Won',
  lost: 'Lost',
}

export interface RelocationLead {
  id: string
  requester_kind: 'employee' | 'hr'
  contact_name: string
  email: string
  phone: string
  company: string | null
  workplace: string
  arrival_date: string | null
  people: number
  family_size: number | null
  budget_monthly: number | null
  stay_months: number | null
  services: string[]
  notes: string | null
  source: string | null
  status: LeadStatus
  staff_note: string | null
  created_at: string
  updated_at: string
}
