import { describe, expect, it, vi } from 'vitest';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn(async () => ({ data: 'v1', error: null })) }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc }) }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }));
vi.mock('@/lib/auth', async () => ({
  ...(await vi.importActual<typeof import('@/lib/auth')>('@/lib/auth')),
  getAuthUser: async () => ({ id: 'u1', role: 'admin', active: true, amr: [], aal: 'aal2', phone: '919876543210' }),
}));
vi.mock('@/lib/security/rate-limit', () => ({ enforce: async () => {} }));
vi.mock('@/lib/security/client-ip', () => ({ getClientIp: async () => '1.2.3.4' }));

import { staffSaveVendor } from '@/actions/movein.actions';

describe('switching a vendor off', () => {
  it('does not send, and so does not blank, its price, description and contacts', async () => {
    const res = await staffSaveVendor({ id: '7b0c1d9e-4b7a-4c55-9a43-0d9d3c1f2a10', name: 'Shree Movers', category: 'movers', commissionPct: 10, active: false });
    expect(res).toMatchObject({ success: true });
    expect(rpc).toHaveBeenCalledWith('staff_save_vendor', {
      p_id: '7b0c1d9e-4b7a-4c55-9a43-0d9d3c1f2a10',
      p_vendor: { name: 'Shree Movers', category: 'movers', commission_pct: 10, active: false },
    });
  });
});
