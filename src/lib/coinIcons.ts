import { normalizeStructTag } from "@mysten/sui/utils";
import { getAftermath } from "./aftermath";

/**
 * Second source for coin logos: Aftermath's coin registry.
 * Many Sui coins ship no icon in their on-chain metadata; Aftermath keeps logos for the ones it lists.
 */
const cache = new Map<string, string | null>();

export async function aftermathIcons(coinTypes: string[]): Promise<Record<string, string>> {
  const types = [...new Set(coinTypes.map((t) => normalizeStructTag(t)))];
  const missing = types.filter((t) => !cache.has(t));
  if (missing.length) {
    try {
      const metas = await (await getAftermath()).Coin().getCoinMetadatas({ coins: missing });
      missing.forEach((t, i) => {
        const url = metas?.[i]?.iconUrl;
        cache.set(t, typeof url === "string" && url.trim() ? url.trim() : null);
      });
    } catch {
      // Network hiccup: try again next time, show the monogram meanwhile.
    }
  }
  const out: Record<string, string> = {};
  for (const t of types) {
    const u = cache.get(t);
    if (u) out[t] = u;
  }
  return out;
}
