// lib/validators/listing-details.ts
// Server-side check for properties.details. Built from the same option lists
// the form uses, so the two can never disagree. Unknown keys are dropped.
import { z } from 'zod'
import { NO_CONTACTS_MESSAGE, noContactDetails } from '@/lib/validators/common'
import {
  BATHROOM, BILLS, BROKERAGE, BUILDING, KINDS, KITCHEN, LAYOUTS, MEALS, NEARBY, OCCUPANCY, POSTED_BY, RESIDENTS, SERVICES, SUITABLE_FOR,
} from '@/lib/listing-options'

const oneOf = (list: readonly { key: string }[]) => z.enum(list.map((o) => o.key) as [string, ...string[]])
const manyOf = (list: readonly { key: string }[]) => z.array(oneOf(list)).max(list.length)

export const ListingDetailsSchema = z.object({
  kind: oneOf(KINDS).optional(),
  layout: oneOf(LAYOUTS).optional(),
  postedBy: oneOf(POSTED_BY).optional(),
  occupancy: oneOf(OCCUPANCY).optional(),
  residents: z
    .object({ count: z.number().int().min(0).max(50).optional(), who: manyOf(RESIDENTS) })
    .optional(),
  suitableFor: manyOf(SUITABLE_FOR).optional(),
  bathroom: oneOf(BATHROOM).optional(),
  kitchen: oneOf(KITCHEN).optional(),
  meals: manyOf(MEALS).optional(),
  building: oneOf(BUILDING).optional(),
  // Free text: any characters, short.
  floor: z.string().transform((s) => s.replace(/\u0000/g, '').trim().slice(0, 40)).refine(noContactDetails, NO_CONTACTS_MESSAGE).optional(),
  lift: z.boolean().optional(),
  bills: oneOf(BILLS).optional(),
  nearby: manyOf(NEARBY).optional(),
  brokerage: oneOf(BROKERAGE).optional(),
  agreement: z.boolean().optional(),
  services: manyOf(SERVICES).optional(),
  servicesNote: z.string().transform((s) => s.replace(/\u0000/g, '').trim().slice(0, 300)).refine(noContactDetails, NO_CONTACTS_MESSAGE).optional(),
  landlordNote: z.string().transform((s) => s.replace(/\u0000/g, '').trim().slice(0, 500)).refine(noContactDetails, NO_CONTACTS_MESSAGE).optional(),
})

export type ListingDetailsInput = z.infer<typeof ListingDetailsSchema>
