import { normalizeStructTag } from "@mysten/sui/utils";
import { getAftermath } from "./aftermath";

export interface PriceInfo {
  price: number;
  /** 24h price change as a fraction: 0.05 = +5%. Null if unknown. */
  change24h: number | null;
}

/**
 * 24h % change from DefiLlama's free coins API (Aftermath's price feed reports 0 for every token).
 * Keyed by normalized coin type; values are fractions (0.05 = +5%). Missing tokens are left out.
 */
async function llamaChanges(coinTypes: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const key = (t: string) => `sui:${t === normalizeStructTag("0x2::sui::SUI") ? "0x2::sui::SUI" : t}`;
  for (let i = 0; i < coinTypes.length; i += 15) {
    const batch = coinTypes.slice(i, i + 15);
    try {
      const res = await fetch(`https://coins.llama.fi/percentage/${batch.map(key).join(",")}?period=24h`);
      if (!res.ok) continue;
      const { coins } = (await res.json()) as { coins?: Record<string, number> };
      for (const t of batch) {
        const v = coins?.[key(t)];
        if (typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1000) out[t] = v / 100;
      }
    } catch {
      /* 24h change is optional */
    }
  }
  return out;
}

/** USD price + 24h change keyed by normalized coin type. Missing or unknown tokens are left out. */
export async function getPriceInfo(coinTypes: string[]): Promise<Record<string, PriceInfo>> {
  if (!coinTypes.length) return {};
  const changes = llamaChanges(coinTypes.map((t) => normalizeStructTag(t)));
  try {
    const prices = (await getAftermath()).Prices();
    const raw = await prices.getCoinsToPriceInfo({ coins: coinTypes.map((t) => normalizeStructTag(t)) });
    const out: Record<string, PriceInfo> = {};
    for (const [type, info] of Object.entries(raw ?? {})) {
      const price = Number(info?.price);
      const ch = Number(info?.priceChange24HoursPercentage);
      // Aftermath reports the change as a fraction (0.54 = 54%); ignore impossible values.
      if (Number.isFinite(price) && price > 0) out[normalizeStructTag(type)] = { price, change24h: Number.isFinite(ch) && ch !== 0 && ch > -1 && ch < 10 ? ch : null };
    }
    const llama = await changes;
    for (const [t, c] of Object.entries(llama)) if (out[t]) out[t].change24h = c;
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
