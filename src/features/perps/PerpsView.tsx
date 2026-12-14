import { useState } from "react";
import { useNetwork } from "../../wallet/network";
import { AftermathPerps } from "./AftermathPerps";
import { DeepBookMargin } from "./DeepBookMargin";

/** Trade tab: perpetuals on Aftermath, margin trading on DeepBook. */
export function PerpsView() {
  const { network } = useNetwork();
  const [mode, setMode] = useState<"perps" | "margin">("perps");

  if (network !== "mainnet") {
    return <p className="rounded-3xl bg-card/60 p-6 text-center text-sm text-muted-foreground">Trading runs on Sui mainnet. Switch networks in Settings.</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex gap-1 rounded-full bg-card/80 p-1">
          {(["perps", "margin"] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)} className={`rounded-full px-4 py-1.5 text-sm font-semibold ${mode === m ? "bg-accent text-foreground" : "text-muted-foreground"}`}>
              {m === "perps" ? "Perps" : "Margin"}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-muted-foreground">{mode === "perps" ? "Powered by Aftermath" : "Powered by DeepBook"}</span>
      </div>

      {mode === "perps" ? <AftermathPerps /> : <DeepBookMargin />}

      <p className="text-center text-xs text-muted-foreground">Leverage is risky — you can lose your whole margin. Trade small.</p>
      {/* Room for the sticky Long / Short bar */}
      {mode === "perps" && <div className="h-20" />}
    </div>
  );
}
