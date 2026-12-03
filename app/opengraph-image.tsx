import { ImageResponse } from 'next/og';

export const alt = 'Relok: find a room and a roommate you will get along with';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: 96, background: '#ffffff', color: '#0F172A' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <div style={{ width: 72, height: 72, borderRadius: 18, background: '#128A4E', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 44, fontWeight: 700 }}>R</div>
          <div style={{ fontSize: 52, fontWeight: 700 }}>Relok</div>
        </div>
        <div style={{ marginTop: 48, fontSize: 68, fontWeight: 700, lineHeight: 1.1 }}>Find a room, and a roommate you&apos;ll get along with.</div>
        <div style={{ marginTop: 32, fontSize: 32, color: '#64748B' }}>Ahmedabad · Gandhinagar</div>
      </div>
    ),
    size
  );
}
