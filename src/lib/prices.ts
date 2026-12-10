import { normalizeStructTag } from "@mysten/sui/utils";
import { getAftermath } from "./aftermath";

export interface PriceInfo {
  price: number;
  /** 24h price change as a fraction: 0.05 = +5%. Null if unknown. */
  change24h: number | null;
}

/** USD price + 24h change keyed by normalized coin type. Missing or unknown tokens are left out. */
export async function getPriceInfo(coinTypes: string[]): Promise<Record<string, PriceInfo>> {
  if (!coinTypes.length) return {};
  try {
    const prices = (await getAftermath()).Prices();
    const raw = await prices.getCoinsToPriceInfo({ coins: coinTypes.map((t) => normalizeStructTag(t)) });
    const out: Record<string, PriceInfo> = {};
    for (const [type, info] of Object.entries(raw ?? {})) {
      const price = Number(info?.price);
      const ch = Number(info?.priceChange24HoursPercentage);
      // Aftermath reports the change as a fraction (0.54 = 54%); ignore impossible values.
      if (Number.isFinite(price) && price > 0) out[normalizeStructTag(type)] = { price, change24h: Number.isFinite(ch) && ch > -1 && ch < 10 ? ch : null };
    }
    return out;
  } catch {
    return {};
  }
}

/** USD prices keyed by normalized coin type. */
export async function getPrices(coinTypes: string[]): Promise<Record<string, number>> {
  const info = await getPriceInfo(coinTypes);
  return Object.fromEntries(Object.entries(info).map(([t, i]) => [t, i.price]));
}

export async function getPrice(coinType: string): Promise<number | null> {
  const p = await getPrices([coinType]);
  return p[normalizeStructTag(coinType)] ?? null;
}
