import { useState } from "react";

export function TokenIcon({ src, symbol, size = 36 }: { src: string | null; symbol: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  const style = { width: size, height: size };

  if (!src || broken) {
    return (
      <div
        style={style}
        className="flex shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-primary"
      >
        {symbol.slice(0, 3).toUpperCase()}
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={symbol}
      style={style}
      className="shrink-0 rounded-full bg-accent object-cover"
      onError={() => setBroken(true)}
    />
  );
}
