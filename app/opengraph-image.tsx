import { ImageResponse } from 'next/og';
import { BRAND, HEART_PATH, PIN_PATH } from '@/components/brand/Wordmark';

export const alt = 'Relok: find a room and a roommate you will get along with';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const circle = (s: number, color: string, pos: Record<string, number>) => (
  <div style={{ position: 'absolute', width: s, height: s, borderRadius: s, background: color, ...pos }} />
);

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: BRAND.cream,
          position: 'relative',
        }}
      >
        {circle(460, '#FFE1DA', { left: -100, top: -150 })}
        {circle(240, '#FFE8CF', { right: 140, top: -90 })}
        {circle(480, '#DDEFEE', { right: -60, bottom: -260 })}
        <svg width="600" height="243" viewBox="0 0 262 106">
          <g fill="none" strokeWidth="16" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 88V12h18a20 20 0 0 1 0 40H12M33 52l21 36" stroke={BRAND.navy} />
            <path d="M74 66l41-12A21.5 21.5 0 1 0 108 80" stroke={BRAND.teal} />
            <path d="M138 12v76" stroke={BRAND.orange} />
            <path d="M222 12v76M250 40l-26 26M234 58l18 30" stroke={BRAND.navy} />
          </g>
          <g transform="translate(149 36) scale(1.22)">
            <path d={PIN_PATH} fill={BRAND.coral} />
            <path d={HEART_PATH} fill="#fff" />
          </g>
        </svg>
        <div style={{ marginTop: 56, fontSize: 52, fontWeight: 700, color: BRAND.navy }}>
          Find a room. Find your roommate.
        </div>
        <div style={{ marginTop: 20, fontSize: 30, color: '#5B6475' }}>Made for Gandhinagar</div>
      </div>
    ),
    size
  );
}
