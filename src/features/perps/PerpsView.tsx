import { useState } from "react";
import { useNetwork } from "../../wallet/network";
import { AftermathPerps } from "./AftermathPerps";
import { DeepBookMargin } from "./DeepBookMargin";

/** Trade tab: perpetuals on Aftermath, margin trading on DeepBook. */
export function PerpsView() {
  const { network } = useNetwork();
  const [mode, setMode] = useState<"perps" | "margin">("perps");

  if (network !== "mainnet") {
    return <p className="rounded-2xl border bg-card/60 p-6 text-center text-sm text-muted-foreground">Trading runs on Sui mainnet. Switch networks in Settings.</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between">
        <h1 className="text-2xl font-bold">Trade</h1>
        <span className="text-xs text-muted-foreground">{mode === "perps" ? "Powered by Aftermath" : "Powered by DeepBook"}</span>
      </div>

      <div className="grid grid-cols-2 rounded-xl bg-card p-1 text-sm">
        {(["perps", "margin"] as const).map((m) => (
          <button key={m} onClick={() => setMode(m)} className={`rounded-lg py-2 ${mode === m ? "bg-accent font-semibold" : "text-muted-foreground"}`}>
            {m === "perps" ? "Perps" : "Margin"}
          </button>
        ))}
      </div>

      {mode === "perps" ? <AftermathPerps /> : <DeepBookMargin />}

      <p className="text-center text-xs text-muted-foreground">Leverage is risky — you can lose your whole margin. Trade small.</p>
    </div>
  );
}
