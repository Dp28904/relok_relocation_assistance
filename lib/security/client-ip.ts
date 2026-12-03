// lib/security/client-ip.ts
import 'server-only'
import { headers } from 'next/headers'

/**
 * The caller's IP, for rate limiting.
 *
 * x-forwarded-for is "client, proxy1, proxy2…" and anything left of the last
 * trusted proxy can be forged by the client. We take the entry added by our
 * own proxy: the right-most one, or TRUSTED_PROXY_HOPS from the right when
 * there is more than one proxy (e.g. Cloudflare in front of a load balancer).
 * Vercel and Cloud Run set this header themselves, so 1 is correct there.
 */
export async function getClientIp(): Promise<string> {
  const h = await headers()
  const hops = Math.max(1, Number(process.env.TRUSTED_PROXY_HOPS ?? 1))

  const chain = (h.get('x-forwarded-for') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const fromChain = chain.length >= hops ? chain[chain.length - hops] : undefined

  return fromChain || h.get('x-real-ip') || 'unknown'
}
