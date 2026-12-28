import { useQuery } from "@tanstack/react-query";
import { normalizeStructTag, normalizeSuiAddress } from "@mysten/sui/utils";
import { useWallet } from "../wallet/WalletProvider";
import { getGraphQLClient, useNetwork } from "../wallet/network";
import { SUI_TYPE } from "./usePortfolio";
import { demoActivity, isDemo } from "../demo/demo";

export interface ActivityItem {
  digest: string;
  timestampMs: number | null;
  success: boolean;
  kind: "sent" | "received" | "swap" | "stake" | "other";
  /** Net balance changes for this account, gas excluded where possible (raw amounts). */
  changes: { coinType: string; amount: bigint }[];
  counterparty: string | null;
}

const GAS_DUST = 20_000_000n; // ~0.02 SUI — treat smaller SUI debits as gas when other tokens moved

export function useActivity(limit = 25) {
  const { active } = useWallet();
  const { client, network } = useNetwork();

  return useQuery({
    queryKey: ["activity", network, active?.address, limit],
    enabled: !!active,
    refetchInterval: 30_000,
    retry: 1,
    queryFn: async (): Promise<ActivityItem[]> => {
      if (isDemo()) return demoActivity();
      const me = normalizeSuiAddress(active!.address);
      const opts = { filter: { affectedAddress: me }, order: "descending" as const, limit, include: { balanceChanges: true, events: true } as const };
      // Indexer (GraphQL) first; the fullnode's streaming history scan is the fallback.
      let res;
      try {
        res = await getGraphQLClient(network).core.listTransactions({ ...opts, signal: AbortSignal.timeout(15_000) });
      } catch (e) {
        console.warn("[activity] GraphQL failed, trying fullnode", e);
        res = await client.core.listTransactions({ ...opts, signal: AbortSignal.timeout(15_000) });
      }

      return res.transactions.map((r) => {
        const t = r.$kind === "Transaction" ? r.Transaction : r.FailedTransaction;
        const mine = (t.balanceChanges ?? [])
          .filter((c) => normalizeSuiAddress(c.address) === me)
          .map((c) => ({ coinType: normalizeStructTag(c.coinType), amount: BigInt(c.amount) }));
        const others = (t.balanceChanges ?? []).filter((c) => normalizeSuiAddress(c.address) !== me);
        const sentByMe = normalizeSuiAddress(t.sender) === me;

        // Hide the gas debit when something else moved.
        const nonGas = mine.filter((c) => !(sentByMe && c.coinType === SUI_TYPE && c.amount < 0n && -c.amount < GAS_DUST && mine.length > 1));
        const ups = nonGas.filter((c) => c.amount > 0n);
        const downs = nonGas.filter((c) => c.amount < 0n);
        const staked = (t.events ?? []).some((e) => /::validator::StakingRequestEvent|::validator::UnstakingRequestEvent/.test(e.eventType));

        let kind: ActivityItem["kind"] = "other";
        if (staked) kind = "stake";
        else if (!sentByMe && ups.length) kind = "received";
        else if (ups.length && downs.length) kind = "swap";
        else if (downs.length && !ups.length) kind = "sent";
        else if (ups.length) kind = "received";

        const counterparty = kind === "received" ? normalizeSuiAddress(t.sender) : kind === "sent" ? (others.find((o) => BigInt(o.amount) > 0n)?.address ?? null) : null;

        return {
          digest: t.digest,
          timestampMs: t.timestampMs,
          success: t.status.success,
          kind,
          changes: nonGas.length ? nonGas : mine,
          counterparty: counterparty ? normalizeSuiAddress(counterparty) : null,
        };
      });
    },
  });
}

export function timeAgo(ms: number | null): string {
  if (!ms) return "Pending";
  const s = Math.floor((Date.now() - ms) / 1000);
  if (s < 60) return "Just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  return new Date(ms).toLocaleDateString();
}
