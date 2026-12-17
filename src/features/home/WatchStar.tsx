import { Star } from "lucide-react";
import { useWatchlist } from "../../lib/watchlist";

/** Star toggle that adds or removes a token from the watchlist. */
export function WatchStar({ coinType, className = "", size = 18 }: { coinType: string; className?: string; size?: number }) {
  const { has, toggle } = useWatchlist();
  const on = has(coinType);
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        toggle(coinType);
      }}
      aria-pressed={on}
      aria-label={on ? "Remove from watchlist" : "Add to watchlist"}
      title={on ? "Remove from watchlist" : "Add to watchlist"}
      className={`rounded-full p-1.5 transition-transform active:scale-90 ${on ? "text-amber-300" : "text-muted-foreground hover:text-foreground"} ${className}`}
    >
      <Star style={{ width: size, height: size }} className={on ? "fill-amber-300" : ""} />
    </button>
  );
}
