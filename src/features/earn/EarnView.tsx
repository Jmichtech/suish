import { useState } from "react";
import { useNetwork } from "../../wallet/network";
import { usePortfolio } from "../../hooks/usePortfolio";
import { formatAmount } from "../../lib/format";
import { LSTS, LiquidStaking, useLstRates } from "./LiquidStaking";
import { NativeStaking, useStakes } from "./NativeStaking";

export function EarnView() {
  const { network } = useNetwork();
  const portfolio = usePortfolio();
  const holdings = portfolio.data ?? [];
  const stakes = useStakes();
  const rates = useLstRates();
  const [tab, setTab] = useState<"liquid" | "native">(network === "mainnet" ? "liquid" : "native");

  const nativeSui = (stakes.data ?? []).reduce((s, p) => s + p.principalSui, 0);
  const liquidSui = LSTS.reduce((s, l) => {
    const h = holdings.find((x) => x.coinType === l.coinType);
    return s + (h && rates[l.coinType] ? h.amount * rates[l.coinType] : 0);
  }, 0);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Earn</h1>

      <div className="rounded-2xl border bg-card/70 p-5 text-center">
        <p className="text-sm text-muted-foreground">Total staked</p>
        <p className="mt-1 text-3xl font-bold">{formatAmount(nativeSui + liquidSui)} SUI</p>
        <div className="mt-3 flex justify-center gap-6 text-xs text-muted-foreground">
          <span>Liquid: {formatAmount(liquidSui)} SUI</span>
          <span>Native: {formatAmount(nativeSui)} SUI</span>
        </div>
      </div>

      <div className="grid grid-cols-2 rounded-xl bg-card p-1 text-sm">
        {(["liquid", "native"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`rounded-lg py-2 ${tab === t ? "bg-accent font-semibold" : "text-muted-foreground"}`}>
            {t === "liquid" ? "Liquid staking" : "Native staking"}
          </button>
        ))}
      </div>

      {tab === "liquid" ? (
        network === "mainnet" ? (
          <LiquidStaking holdings={holdings} />
        ) : (
          <p className="rounded-2xl border bg-card/60 p-6 text-center text-sm text-muted-foreground">Liquid staking runs on mainnet. Switch networks in Settings.</p>
        )
      ) : (
        <NativeStaking holdings={holdings} />
      )}
    </div>
  );
}
