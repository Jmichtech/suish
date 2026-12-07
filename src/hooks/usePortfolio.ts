import { useCurrentAccount, useCurrentClient, useCurrentNetwork } from "@mysten/dapp-kit-react";
import { useQuery } from "@tanstack/react-query";
import { normalizeStructTag } from "@mysten/sui/utils";
import { getTokenPrices } from "@bluefin-exchange/bluefin7k-aggregator-sdk";
import { toDecimal } from "../lib/format";

export const SUI_TYPE = normalizeStructTag("0x2::sui::SUI");

export interface TokenHolding {
  coinType: string;
  symbol: string;
  name: string;
  decimals: number;
  iconUrl: string | null;
  rawBalance: string;
  amount: number;
  priceUsd: number | null;
  valueUsd: number | null;
}

async function fetchPrices(coinTypes: string[]): Promise<Record<string, number>> {
  try {
    const prices = await getTokenPrices(coinTypes);
    const out: Record<string, number> = {};
    for (const [type, price] of Object.entries(prices ?? {})) {
      const n = Number(price);
      if (Number.isFinite(n) && n > 0) out[normalizeStructTag(type)] = n;
    }
    return out;
  } catch {
    // Prices are best-effort; balances still render without them.
    return {};
  }
}

export function usePortfolio() {
  const account = useCurrentAccount();
  const client = useCurrentClient();
  const network = useCurrentNetwork();

  return useQuery({
    queryKey: ["portfolio", network, account?.address],
    enabled: !!account,
    refetchInterval: 30_000,
    queryFn: async (): Promise<TokenHolding[]> => {
      if (!account) return [];

      const balances: { coinType: string; balance: string }[] = [];
      let cursor: string | null = null;
      do {
        const page = await client.core.listBalances({ owner: account.address, cursor });
        balances.push(...page.balances);
        cursor = page.hasNextPage ? page.cursor : null;
      } while (cursor);

      const nonZero = balances
        .map((b) => ({ ...b, coinType: normalizeStructTag(b.coinType) }))
        .filter((b) => BigInt(b.balance) > 0n);

      const metas = await Promise.all(
        nonZero.map((b) =>
          client.core
            .getCoinMetadata({ coinType: b.coinType })
            .then((r) => r.coinMetadata)
            .catch(() => null),
        ),
      );

      const prices = network === "mainnet" ? await fetchPrices(nonZero.map((b) => b.coinType)) : {};

      const holdings = nonZero.map((b, i) => {
        const meta = metas[i];
        const decimals = meta?.decimals ?? (b.coinType === SUI_TYPE ? 9 : 0);
        const amount = toDecimal(b.balance, decimals);
        const priceUsd = prices[b.coinType] ?? null;
        return {
          coinType: b.coinType,
          symbol: meta?.symbol || b.coinType.split("::").pop() || "?",
          name: meta?.name || "Unknown token",
          decimals,
          iconUrl: meta?.iconUrl ?? null,
          rawBalance: b.balance,
          amount,
          priceUsd,
          valueUsd: priceUsd != null ? amount * priceUsd : null,
        } satisfies TokenHolding;
      });

      // SUI first, then by USD value, then by amount.
      return holdings.sort((a, b) => {
        if (a.coinType === SUI_TYPE) return -1;
        if (b.coinType === SUI_TYPE) return 1;
        return (b.valueUsd ?? -1) - (a.valueUsd ?? -1) || b.amount - a.amount;
      });
    },
  });
}
