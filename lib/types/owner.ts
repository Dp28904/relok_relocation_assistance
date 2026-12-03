import type { ListingDetails } from '@/lib/listing-options'

// Shapes returned by owner_overview() (migration 023). Phone, rent, deposit and notes are only ever
// in this payload for the owner of the place: Row Level Security and the function itself guarantee it.

export interface PlaceResident {
  id: string
  name: string
  occupation: string | null
  phone: string | null
  move_in: string | null
  lease_end: string | null
  rent: number | null
  deposit_paid: number | null
  notes: string | null
  /** pending = the person asked to be listed and the owner has not answered; ended = moved out. */
  status: 'pending' | 'active' | 'ended'
  /** Has a Relok account (and so can be messaged and shown on the listing if they agree). */
  on_relok: boolean
  profile_id: string | null
  /** Whether the resident chose to be shown on the public listing. */
  shown: boolean
  requested: boolean
  created_at: string
}

export interface OwnedPlace {
  id: string
  title: string
  city: string
  locality: string | null
  status: 'active' | 'paused'
  hidden: boolean
  rent: number
  deposit: number
  type: string
  bedrooms: number
  created_at: string
  cover: string | null
  details: ListingDetails | null
  saves: number
  enquiries: number
  residents: PlaceResident[]
}

export interface OwnerOverview {
  places: OwnedPlace[]
  summary: {
    places: number
    live: number
    residents: number
    pending: number
    /** Sum of what active residents pay each month, as recorded by the owner. */
    rent_roll: number
    ending_soon: number
    lease_overdue: number
    saves: number
    enquiries: number
  }
}

export interface MyResidence {
  id: string
  property_id: string
  title: string
  city: string
  locality: string | null
  owner_name: string | null
  status: 'pending' | 'active'
  move_in: string | null
  lease_end: string | null
  show_on_listing: boolean
}
