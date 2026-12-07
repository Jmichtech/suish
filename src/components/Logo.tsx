/** Suish wordmark: a snow-trail swoosh plus the name. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <div className="flex items-center gap-2">
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
        <defs>
          <linearGradient id="suish-g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#e0f2fe" />
            <stop offset="1" stopColor="#38bdf8" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="9" fill="#0b1630" />
        <path
          d="M7 21c4.5 3 13 3 17-2.5 2-2.8.6-6-3-6.5-3.2-.4-5.6 1-9 1-2.4 0-3.6-1.4-2.6-3C10.8 7.4 14.5 6.5 19 7"
          fill="none"
          stroke="url(#suish-g)"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
      </svg>
      <span className="text-lg font-bold tracking-tight">Suish</span>
    </div>
  );
}
