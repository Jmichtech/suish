import { aftermathIcons } from "../lib/coinIcons";
import { useQueries } from "@tanstack/react-query";
import { normalizeStructTag } from "@mysten/sui/utils";
import { getClient } from "../wallet/network";
import { SUI_TYPE } from "./usePortfolio";

export interface TokenInfo {
  coinType: string;
  symbol: string;
  name: string;
  decimals: number;
  iconUrl: string | null;
}

// Verified fallbacks so the most-used tokens render instantly, before on-chain metadata loads.
const KNOWN: Record<string, Omit<TokenInfo, "coinType">> = {
  [normalizeStructTag("0x2::sui::SUI")]: { symbol: "SUI", name: "Sui", decimals: 9, iconUrl: null },
  [normalizeStructTag("0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC")]: { symbol: "USDC", name: "USDC", decimals: 6, iconUrl: null },
  [normalizeStructTag("0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI")]: { symbol: "LOFI", name: "LOFI", decimals: 9, iconUrl: null },
};

export function knownTokenInfo(coinType: string): TokenInfo | undefined {
  const type = normalizeStructTag(coinType);
  const k = KNOWN[type];
  return k ? { coinType: type, ...k } : undefined;
}

export async function fetchTokenInfo(coinType: string): Promise<TokenInfo | null> {
  const type = normalizeStructTag(coinType);
  try {
    const { coinMetadata } = await getClient("mainnet").core.getCoinMetadata({ coinType: type });
    if (!coinMetadata) return null;
    return {
      coinType: type,
      symbol: coinMetadata.symbol || type.split("::").pop() || "?",
      name: coinMetadata.name || "",
      decimals: coinMetadata.decimals ?? (type === SUI_TYPE ? 9 : 0),
      iconUrl: coinMetadata.iconUrl || (await aftermathIcons([type]))[type] || null,
    };
  } catch {
    return null;
  }
}

export const tokenInfoQuery = (coinType: string) => ({
  queryKey: ["token-info", normalizeStructTag(coinType)],
  queryFn: () => fetchTokenInfo(coinType),
  staleTime: Infinity,
});

/** Mainnet coin metadata for a list of coin types; unknown types resolve to null. */
export function useTokenInfos(coinTypes: string[]) {
  const results = useQueries({ queries: coinTypes.map(tokenInfoQuery) });
  const map: Record<string, TokenInfo> = {};
  coinTypes.forEach((t) => {
    const k = knownTokenInfo(t);
    if (k) map[k.coinType] = k;
  });
  results.forEach((r) => r.data && (map[r.data.coinType] = r.data));
  return { map, loading: results.some((r) => r.isPending) };
}
