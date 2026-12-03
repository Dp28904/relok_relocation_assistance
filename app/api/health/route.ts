import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

/**
 * Liveness and readiness probe for uptime monitors, load balancers and the
 * Docker HEALTHCHECK. Returns 200 when the app can reach its database,
 * 503 otherwise. Reveals nothing about the system beyond ok/not ok.
 *
 *   GET /api/health        → { status: "ok" }
 *   GET /api/health?deep=1 → also times the database round trip
 */
export async function GET(request: Request) {
  const deep = new URL(request.url).searchParams.has('deep');
  const started = Date.now();

  try {
    // One cheap query through the service role (bypasses login and RLS).
    const { error } = await createAdminClient().from('amenities').select('id', { head: true, count: 'exact' }).limit(1);
    if (error) throw error;
    return NextResponse.json(
      { status: 'ok', ...(deep && { dbMs: Date.now() - started }) },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ status: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
