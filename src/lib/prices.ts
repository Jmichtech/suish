import { normalizeStructTag } from "@mysten/sui/utils";
import { getAftermath } from "./aftermath";

/** USD prices keyed by normalized coin type. Missing or unknown tokens are left out. */
export async function getPrices(coinTypes: string[]): Promise<Record<string, number>> {
  if (!coinTypes.length) return {};
  try {
    const prices = (await getAftermath()).Prices();
    const raw = await prices.getCoinsToPrice({ coins: coinTypes.map((t) => normalizeStructTag(t)) });
    const out: Record<string, number> = {};
    for (const [type, price] of Object.entries(raw ?? {})) {
      const n = Number(price);
      if (Number.isFinite(n) && n > 0) out[normalizeStructTag(type)] = n;
    }
    return out;
  } catch {
    return {};
  }
}

export async function getPrice(coinType: string): Promise<number | null> {
  const p = await getPrices([coinType]);
  return p[normalizeStructTag(coinType)] ?? null;
}
