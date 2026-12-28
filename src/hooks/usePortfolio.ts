import { aftermathIcons } from "../lib/coinIcons";
import { useWallet } from "../wallet/WalletProvider";
import { useNetwork } from "../wallet/network";
import { useQuery } from "@tanstack/react-query";
import { normalizeStructTag } from "@mysten/sui/utils";
import { getPriceInfo } from "../lib/prices";
import { DEMO_BALANCES, KNOWN_DECIMALS, isDemo } from "../demo/demo";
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
  /** 24h price change as a fraction (0.05 = +5%). */
  change24h: number | null;
}


export function usePortfolio() {
  const { active: account } = useWallet();
  const { client, network } = useNetwork();

  return useQuery({
    queryKey: ["portfolio", network, account?.address],
    enabled: !!account,
    refetchInterval: 30_000,
    queryFn: async (): Promise<TokenHolding[]> => {
      if (!account) return [];

      const balances: { coinType: string; balance: string }[] = [];
      let cursor: string | null = null;
      if (isDemo()) balances.push(...DEMO_BALANCES);
      else do {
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

      const noIcon = nonZero.filter((_, i) => !metas[i]?.iconUrl).map((b) => b.coinType);
      const [prices, afIcons] = await Promise.all([
        network === "mainnet" ? getPriceInfo(nonZero.map((b) => b.coinType)) : Promise.resolve({} as Awaited<ReturnType<typeof getPriceInfo>>),
        network === "mainnet" && noIcon.length ? aftermathIcons(noIcon) : Promise.resolve({} as Record<string, string>),
      ]);

      const holdings = nonZero.map((b, i) => {
        const meta = metas[i];
        const decimals = meta?.decimals ?? KNOWN_DECIMALS[b.coinType] ?? (b.coinType === SUI_TYPE ? 9 : 0);
        const amount = toDecimal(b.balance, decimals);
        const priceUsd = prices[b.coinType]?.price ?? null;
        return {
          coinType: b.coinType,
          symbol: meta?.symbol || b.coinType.split("::").pop() || "?",
          name: meta?.name || "Unknown token",
          decimals,
          iconUrl: meta?.iconUrl || afIcons[b.coinType] || null,
          rawBalance: b.balance,
          amount,
          priceUsd,
          valueUsd: priceUsd != null ? amount * priceUsd : null,
          change24h: prices[b.coinType]?.change24h ?? null,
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
