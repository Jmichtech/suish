import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Gamepad2, MessageCircle, Plug, Snowflake, Target } from "lucide-react";
import { tokenInfoQuery } from "../hooks/useTokenInfo";
import { LOFI_TYPE } from "../lib/tokens";

export type YetiBadge = "chat" | "predict" | "game" | "connect";

const BADGES: Record<YetiBadge, { icon: ReactNode; ring: string }> = {
  chat: { icon: <MessageCircle />, ring: "bg-sky-400 text-sky-950" },
  predict: { icon: <Target />, ring: "bg-emerald-400 text-emerald-950" },
  game: { icon: <Gamepad2 />, ring: "bg-indigo-400 text-indigo-950" },
  connect: { icon: <Plug />, ring: "bg-amber-300 text-amber-950" },
};

/** The plain feature icon, without the yeti face (for nav menus). */
export function YetiFeatureIcon({ badge, className = "h-5 w-5" }: { badge: YetiBadge; className?: string }) {
  const Icon = { chat: MessageCircle, predict: Target, game: Gamepad2, connect: Plug }[badge];
  return <Icon className={className} />;
}

const CACHE_KEY = "suish.yetiFace";

/** Lofi the Yeti's face (the LOFI coin's own logo), loaded from its on-chain metadata and remembered on this device. */
function useYetiFace(): string | null {
  const q = useQuery(tokenInfoQuery(LOFI_TYPE));
  const live = q.data?.iconUrl ?? null;
  const [cached] = useState(() => {
    try {
      return localStorage.getItem(CACHE_KEY);
    } catch {
      return null;
    }
  });
  useEffect(() => {
    if (live && /^https:\/\//.test(live)) {
      try {
        localStorage.setItem(CACHE_KEY, live);
      } catch {
        /* private mode */
      }
    }
  }, [live]);
  const url = live ?? cached;
  if (!url) return null;
  if (url.startsWith("ipfs://")) return `https://ipfs.io/ipfs/${url.slice(7)}`;
  return url.startsWith("https://") ? url : null;
}

/**
 * The Yeti mark used for every Yeti feature (Ask Yeti, Yeti Predictions, Lofi Run):
 * the yeti's face in a frosty ring, with a small badge saying which feature it is.
 * Falls back to a snowflake if the face can't load.
 */
export function YetiMark({ size = 48, badge, className = "" }: { size?: number; badge?: YetiBadge; className?: string }) {
  const face = useYetiFace();
  const [broken, setBroken] = useState(false);
  const b = badge ? BADGES[badge] : null;
  const badgeSize = Math.max(14, Math.round(size * 0.42));

  return (
    <span className={`relative inline-flex shrink-0 ${className}`} style={{ width: size, height: size }}>
      <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-white ring-2 shadow-[0_0_18px_-4px] shadow-sky-300/50">
        {face && !broken ? (
          <img src={face} alt="" draggable={false} className="h-full w-full scale-110 object-cover" onError={() => setBroken(true)} />
        ) : (
          <Snowflake className="text-sky-500" style={{ width: size * 0.55, height: size * 0.55 }} />
        )}
      </span>
      {b && (
        <span
          className={`absolute -right-1 -bottom-1 flex items-center justify-center rounded-full ring-2 ring-background ${b.ring}`}
          style={{ width: badgeSize, height: badgeSize }}
        >
          <span className="flex [&_svg]:h-full [&_svg]:w-full [&_svg]:stroke-[2.5]" style={{ width: badgeSize * 0.6, height: badgeSize * 0.6 }}>
            {b.icon}
          </span>
        </span>
      )}
    </span>
  );
}
