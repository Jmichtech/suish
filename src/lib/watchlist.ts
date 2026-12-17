import { useCallback, useEffect, useState } from "react";
import { normalizeStructTag } from "@mysten/sui/utils";

/** Starred tokens (coin types), kept on this device and shared by every account. */
const KEY = "suish.watchlist.v1";
const EVENT = "suish:watchlist";

const norm = (t: string) => {
  try {
    return normalizeStructTag(t);
  } catch {
    return t;
  }
};

function read(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function useWatchlist() {
  const [list, setList] = useState<string[]>(read);
  useEffect(() => {
    const sync = () => setList(read());
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const has = useCallback((t: string) => list.includes(norm(t)), [list]);
  const toggle = useCallback((t: string) => {
    const n = norm(t);
    const cur = read();
    const next = cur.includes(n) ? cur.filter((x) => x !== n) : [n, ...cur].slice(0, 100);
    localStorage.setItem(KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return { list, has, toggle };
}
