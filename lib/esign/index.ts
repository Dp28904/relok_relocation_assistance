// lib/esign/index.ts
// Which e-sign provider this server uses (ESIGN_PROVIDER), or null when none is set up.
import 'server-only'
import type { EsignProvider } from './provider'
import { stubAllowed, stubEsign } from './stub'

export function esignProvider(): EsignProvider | null {
  if (stubAllowed()) return stubEsign
  // 'leegality': lib/esign/leegality.ts, once the sandbox keys and the lawyer-approved template are in.
  return null
}
