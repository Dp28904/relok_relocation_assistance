// lib/kyc/index.ts
// Identity checks (migration 045). DigiLocker through a KYC provider is planned; until it is connected, a stand-in
// (KYC_PROVIDER=stub, refused on the production deployment) lets the flow be built and tested. Either way only the
// result is stored: the name, whether it matches the profile, and the last 4 digits. Never the Aadhaar number.
import 'server-only'

export const kycStubAllowed = () => process.env.KYC_PROVIDER === 'stub' && process.env.VERCEL_ENV !== 'production'
export const kycProvider = (): 'stub' | 'digilocker' | null => (kycStubAllowed() ? 'stub' : null)
