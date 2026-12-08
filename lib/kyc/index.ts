// lib/kyc/index.ts
// Identity checks (migration 045). DigiLocker through a KYC provider is planned; until it is connected, a stand-in
// (KYC_PROVIDER=stub, refused on the production deployment) lets the flow be built and tested. Either way only the
// result is stored: the name, whether it matches the profile, and the last 4 digits. Never the Aadhaar number.
import 'server-only'
import { testShortcutsAllowed } from '@/lib/test-shortcuts'

export const kycStubAllowed = () => process.env.KYC_PROVIDER === 'stub' && testShortcutsAllowed()
export const kycProvider = (): 'stub' | 'digilocker' | null => (kycStubAllowed() ? 'stub' : null)
