import { useState } from "react";
import { useCurrentAccount, useCurrentClient, useCurrentNetwork } from "@mysten/dapp-kit-react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Copy, Loader2, RefreshCw } from "lucide-react";
import { usePortfolio } from "../hooks/usePortfolio";
import { TokenIcon } from "../components/TokenIcon";
import { formatAmount, formatUsd, shortAddress } from "../lib/format";
import { SendSheet } from "./SendSheet";
import { ReceiveSheet } from "./ReceiveSheet";
import type { Tab } from "../App";

function useSuiNsName(address?: string) {
  const client = useCurrentClient();
  const network = useCurrentNetwork();
  return useQuery({
    queryKey: ["suins-name", network, address],
    enabled: !!address,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      if (!address) return null;
      try {
        const r = await client.core.defaultNameServiceName({ address });
        return r.data.name;
      } catch {
        return null;
      }
    },
  });
}

export function HomeView({ goTo }: { goTo: (tab: Tab) => void }) {
  const account = useCurrentAccount();
  const network = useCurrentNetwork();
  const portfolio = usePortfolio();
  const suins = useSuiNsName(account?.address);
  const [sheet, setSheet] = useState<"send" | "receive" | null>(null);

  if (!account) return null;
  const holdings = portfolio.data ?? [];
  const total = holdings.reduce((sum, h) => sum + (h.valueUsd ?? 0), 0);
  const anyPriced = holdings.some((h) => h.valueUsd != null);

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border bg-card/70 p-5 text-center backdrop-blur">
        <button
          onClick={() => navigator.clipboard?.writeText(account.address)}
          className="mx-auto mb-3 flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-xs text-muted-foreground hover:text-foreground"
          title="Copy address"
        >
          {suins.data ?? shortAddress(account.address)}
          <Copy className="h-3 w-3" />
        </button>
        <p className="text-sm text-muted-foreground">Total balance</p>
        <p className="mt-1 text-4xl font-bold tracking-tight">
          {portfolio.isPending ? <Loader2 className="mx-auto h-8 w-8 animate-spin" /> : anyPriced ? formatUsd(total) : "—"}
        </p>
        {network !== "mainnet" && <p className="mt-2 text-xs text-amber-300">You're on {network}. Switch to mainnet for real balances.</p>}

        <div className="mt-5 grid grid-cols-3 gap-3">
          <ActionButton icon={<ArrowUpRight />} label="Send" onClick={() => setSheet("send")} disabled={!holdings.length} />
          <ActionButton icon={<ArrowDownLeft />} label="Receive" onClick={() => setSheet("receive")} />
          <ActionButton icon={<ArrowLeftRight />} label="Swap" onClick={() => goTo("swap")} />
        </div>
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between px-1">
          <h2 className="font-semibold">Tokens</h2>
          <button
            onClick={() => portfolio.refetch()}
            className="rounded-full p-1.5 text-muted-foreground hover:bg-accent"
            aria-label="Refresh"
          >
            <RefreshCw className={`h-4 w-4 ${portfolio.isFetching ? "animate-spin" : ""}`} />
          </button>
        </div>

        {portfolio.error ? (
          <p className="rounded-xl border p-4 text-sm text-destructive-foreground">Couldn't load balances: {(portfolio.error as Error).message}</p>
        ) : portfolio.isPending ? (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-xl bg-card/60" />
            ))}
          </div>
        ) : holdings.length === 0 ? (
          <div className="rounded-xl border bg-card/50 p-6 text-center text-sm text-muted-foreground">
            No tokens yet. Tap <b>Receive</b> to fund your wallet with SUI.
          </div>
        ) : (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card/60">
            {holdings.map((h) => (
              <li key={h.coinType} className="flex items-center gap-3 px-4 py-3">
                <TokenIcon src={h.iconUrl} symbol={h.symbol} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{h.symbol}</p>
                  <p className="truncate text-xs text-muted-foreground">{h.priceUsd != null ? formatUsd(h.priceUsd) : h.name}</p>
                </div>
                <div className="text-right">
                  <p className="font-medium">{formatAmount(h.amount)}</p>
                  <p className="text-xs text-muted-foreground">{formatUsd(h.valueUsd)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <SendSheet open={sheet === "send"} onClose={() => setSheet(null)} holdings={holdings} />
      <ReceiveSheet open={sheet === "receive"} onClose={() => setSheet(null)} address={account.address} name={suins.data} />
    </div>
  );
}

function ActionButton({ icon, label, onClick, disabled }: { icon: React.ReactNode; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="flex flex-col items-center gap-1.5 rounded-xl bg-accent/70 py-3 text-sm font-medium hover:bg-accent disabled:opacity-40 [&_svg]:h-5 [&_svg]:w-5 [&_svg]:text-primary"
    >
      {icon}
      {label}
    </button>
  );
}
