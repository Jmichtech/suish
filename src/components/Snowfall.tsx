import { useMemo } from "react";

/** Light, decorative snowfall behind the app. Hidden for reduced-motion users. */
export function Snowfall({ count = 28 }: { count?: number }) {
  const flakes = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        left: (i * 37) % 100,
        size: 2 + ((i * 7) % 4),
        duration: 12 + ((i * 13) % 14),
        delay: -((i * 17) % 25),
        drift: ((i * 11) % 30) - 15,
        opacity: 0.15 + ((i * 3) % 5) / 20,
      })),
    [count],
  );

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0 overflow-hidden motion-reduce:hidden">
      {flakes.map((f, i) => (
        <span
          key={i}
          className="suish-flake absolute -top-4 rounded-full bg-white"
          style={
            {
              left: `${f.left}%`,
              width: f.size,
              height: f.size,
              opacity: f.opacity,
              animationDuration: `${f.duration}s`,
              animationDelay: `${f.delay}s`,
              "--drift": `${f.drift}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
