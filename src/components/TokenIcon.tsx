import { useMemo, useState } from "react";
import { logoForCoinType } from "../lib/logos";

/**
 * Coin / asset logo. Tries the on-chain icon first, then our bundled logo for verified coin types,
 * then a neutral monogram.
 */
export function TokenIcon({ src, symbol, size = 36, coinType, fallbackSrc }: { src: string | null; symbol: string; size?: number; coinType?: string; fallbackSrc?: string | null }) {
  const sources = useMemo(() => {
    const own = logoForCoinType(coinType);
    // Our verified logo wins over on-chain metadata for coins we know (e.g. SUI has no on-chain icon).
    const list = [own, safeUrl(src), fallbackSrc ?? null].filter((x): x is string => !!x);
    return [...new Set(list)];
  }, [src, coinType, fallbackSrc]);
  const [failed, setFailed] = useState(0);
  const style = { width: size, height: size };
  const url = sources[failed];

  if (!url) {
    return (
      <div style={{ ...style, fontSize: Math.max(9, size * 0.3) }} className="flex shrink-0 items-center justify-center rounded-full bg-accent font-semibold text-foreground/80">
        {symbol.slice(0, size >= 40 ? 3 : 2).toUpperCase()}
      </div>
    );
  }
  return <img key={url} src={url} alt={symbol} style={style} loading="lazy" className="shrink-0 rounded-full bg-accent object-cover" onError={() => setFailed((n) => n + 1)} />;
}

/** Only https, ipfs (via a public gateway), data images and our own bundled logos. */
function safeUrl(u: string | null): string | null {
  if (!u) return null;
  const s = u.trim();
  if (s.startsWith("ipfs://")) return `https://ipfs.io/ipfs/${s.slice(7)}`;
  if (s.startsWith("https://") || s.startsWith("data:image/") || /^\/logos\/[A-Z0-9]+\.svg$/.test(s)) return s;
  if (s.startsWith("http://")) return "https://" + s.slice(7);
  return null;
}
