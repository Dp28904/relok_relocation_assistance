import { BrandMark } from '@/components/brand/Wordmark';

/** Soft background circles, as in the brand artwork. */
export function Blobs({ compact = false }: { compact?: boolean }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <span
        className={`absolute rounded-full bg-[#FFE1DA] ${compact ? '-left-16 -top-24 size-56' : '-left-32 -top-32 size-[26rem]'}`}
      />
      <span
        className={`absolute rounded-full bg-[#FFE8CF] ${compact ? '-right-6 -top-10 size-28' : 'right-16 -top-16 size-48'}`}
      />
      <span
        className={`absolute rounded-full bg-[#DDEFEE] ${compact ? '-bottom-28 -right-20 size-56' : '-bottom-48 -right-32 size-[30rem]'}`}
      />
    </div>
  );
}

/** A small illustrated scene: a room, a match and a chat, floating over a map of sectors. */
export function Scene() {
  return (
    <div aria-hidden className="relative mx-auto h-[300px] w-full max-w-[440px] select-none">
      {/* map grid with a pin */}
      <div className="absolute inset-x-6 top-6 bottom-4 rounded-[28px] border border-white/80 bg-white/55 shadow-sm backdrop-blur-sm">
        <svg className="absolute inset-0 size-full text-[#0B1F44]/[0.07]" preserveAspectRatio="none">
          <defs>
            <pattern id="sectors" width="44" height="44" patternUnits="userSpaceOnUse">
              <path d="M44 0H0v44" fill="none" stroke="currentColor" strokeWidth="2" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#sectors)" rx="28" />
        </svg>
        <div className="absolute left-[30%] top-[58%] -translate-x-1/2 -translate-y-1/2 sm:left-1/2 sm:top-[46%]">
          <span className="absolute left-1/2 top-[78%] size-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#FF5A5F]/30 animate-[relok-ping_2.2s_ease-out_infinite]" />
          <BrandMark className="relative h-14 w-12 drop-shadow-md" />
        </div>
      </div>

      {/* room card */}
      <div className="absolute left-0 top-0 w-44 rounded-2xl bg-white p-2.5 shadow-lg ring-1 ring-black/5 animate-[relok-float_6s_ease-in-out_infinite]">
        <div className="relative h-20 overflow-hidden rounded-xl bg-gradient-to-br from-[#FFE8CF] to-[#FFD3C9]">
          <span className="absolute bottom-0 left-3 h-9 w-14 rounded-t-md bg-white/70" />
          <span className="absolute right-4 top-3 size-7 rounded-full bg-[#F9A12E]/80" />
          <span className="absolute bottom-0 right-3 h-12 w-8 rounded-t-full bg-[#06A7B5]/50" />
        </div>
        <p className="mt-2 text-[13px] font-semibold text-[#0B1F44]">Room in Sector 21</p>
        <p className="text-xs text-muted">
          <span className="font-semibold text-[#0B1F44]">₹8,500</span>/month · Furnished
        </p>
      </div>

      {/* match card */}
      <div
        className="absolute right-0 top-14 w-48 rounded-2xl bg-white p-3 shadow-lg ring-1 ring-black/5 animate-[relok-float_7s_ease-in-out_infinite]"
        style={{ animationDelay: '-2.5s' }}
      >
        <div className="flex items-center gap-2.5">
          <div className="flex -space-x-2">
            <span className="flex size-8 items-center justify-center rounded-full bg-[#06A7B5] text-xs font-semibold text-white ring-2 ring-white">
              R
            </span>
            <span className="flex size-8 items-center justify-center rounded-full bg-[#F9A12E] text-xs font-semibold text-white ring-2 ring-white">
              A
            </span>
          </div>
          <div>
            <p className="text-[15px] font-bold leading-none text-[#0B1F44]">92% match</p>
            <p className="mt-0.5 text-[11px] text-muted">You&apos;d get along</p>
          </div>
        </div>
        <div className="mt-2.5 flex flex-wrap gap-1">
          {['Early riser', 'Vegetarian', 'Tidy'].map((t) => (
            <span key={t} className="rounded-full bg-[#E3F5F6] px-2 py-0.5 text-[10px] font-medium text-[#05727C]">
              {t}
            </span>
          ))}
        </div>
      </div>

      {/* chat */}
      <div
        className="absolute bottom-0 left-8 space-y-1.5 animate-[relok-float_6.5s_ease-in-out_infinite]"
        style={{ animationDelay: '-4s' }}
      >
        <p className="w-fit rounded-2xl rounded-bl-md bg-white px-3 py-2 text-xs text-[#0B1F44] shadow-md ring-1 ring-black/5">
          Hi! Is the room still free?
        </p>
        <p className="ml-10 w-fit rounded-2xl rounded-br-md bg-[#0B1F44] px-3 py-2 text-xs text-white shadow-md">
          Yes! Come visit on Saturday 🙂
        </p>
      </div>
    </div>
  );
}
