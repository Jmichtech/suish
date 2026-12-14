import { useState } from "react";
import { Check, Copy, Loader2, Rocket } from "lucide-react";
import { useWallet } from "../WalletProvider";
import { useNetwork } from "../network";
import { usePortfolio, SUI_TYPE } from "../../hooks/usePortfolio";
import { useQuery } from "@tanstack/react-query";
import { badgesConfig, isBuiltInConfig, mistToSui, planPublish, publishTx, readPublish, saveLocalConfig, setupDisplayTx } from "../../lib/badges";

/** One-time: publish the Lofi Run badges Move package from this wallet (mainnet). */
export function BadgesDevSetup() {
  const wallet = useWallet();
  const { network } = useNetwork();
  const [cfg, setCfg] = useState(badgesConfig);
  const [step, setStep] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const portfolio = usePortfolio();
  const sui = portfolio.data?.find((h) => h.coinType === SUI_TYPE)?.amount ?? 0;
  const plan = useQuery({
    queryKey: ["badges-publish-plan", wallet.active?.address],
    enabled: !!wallet.active && network === "mainnet" && !badgesConfig(),
    refetchInterval: 30_000,
    queryFn: () => planPublish(wallet.active!.address),
  });
  const need = plan.data ? mistToSui(plan.data.minBudget) : null;
  const enough = need != null && sui >= need;

  if (isBuiltInConfig()) return null;

  const publish = async () => {
    if (!wallet.active) return;
    setErr(null);
    try {
      setStep("Publishing the badges contract…");
      const fresh = await planPublish(wallet.active.address);
      const res = await wallet.signAndExecute(publishTx(wallet.active.address, fresh), { created: true });
      const c = readPublish(res.created ?? []);
      saveLocalConfig(c);
      setCfg(c);
      if (c.adminCapId) {
        setStep("Setting up how wallets show badges…");
        try {
          await wallet.signAndExecute(setupDisplayTx(c));
          const done = { ...c, displaySet: true };
          saveLocalConfig(done);
          setCfg(done);
        } catch (e) {
          setErr(`Contract is live, but display setup failed: ${e instanceof Error ? e.message.slice(0, 120) : e}`);
        }
      }
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setErr(/insufficient SUI|gas selection|InsufficientGas/i.test(m) ? `Not enough SUI for gas — publishing needs about ${need?.toFixed(2) ?? "1.1"} SUI right now. (${m.slice(0, 160)})` : m.slice(0, 240));
    } finally {
      setStep(null);
    }
  };

  const ids = cfg ? `packageId: ${cfg.packageId}\nregistryId: ${cfg.registryId}` : "";

  return (
    <section>
      <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">Developer</h2>
      <div className="space-y-3 rounded-2xl border bg-card/60 p-4 text-sm">
        {!cfg ? (
          <>
            <p className="text-muted-foreground">Publish the Lofi Run badges contract to Sui mainnet from this account. One time only. Sui charges extra gas for verifying new contract code.</p>
            {plan.data ? (
              <p className="text-xs text-muted-foreground">
                Gas price now: {plan.data.gasPrice.toString()} MIST · estimated cost ≈ {mistToSui(plan.data.estimate).toFixed(3)} SUI · gas limit {mistToSui(plan.data.budget).toFixed(3)} SUI (only what's used is charged) · you have {sui.toFixed(3)} SUI
              </p>
            ) : plan.isError ? (
              <p className="text-xs text-destructive">Couldn't read the gas price: {String((plan.error as Error)?.message ?? "").slice(0, 120)}</p>
            ) : (
              <p className="text-xs text-muted-foreground">Checking the current gas price…</p>
            )}
            {plan.data && !enough && <p className="text-xs text-amber-300">You need at least {need!.toFixed(2)} SUI. Add {(need! - sui + 0.01).toFixed(2)} SUI and try again.</p>}
            <button onClick={publish} disabled={!!step || network !== "mainnet" || !enough} className="flex items-center gap-2 rounded-lg bg-primary px-3 py-2 font-semibold text-primary-foreground disabled:opacity-50">
              {step ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />} {step ?? "Publish badges contract"}
            </button>
            {network !== "mainnet" && <p className="text-xs text-amber-300">Switch to mainnet first.</p>}
          </>
        ) : (
          <>
            <p className="text-success">Badges contract is live on mainnet{cfg.displaySet ? " with wallet display" : ""}.</p>
            <pre className="overflow-x-auto rounded-lg bg-background/60 p-2 text-[11px]">{ids}</pre>
            <button
              onClick={() => {
                navigator.clipboard.writeText(ids);
                setCopied(true);
              }}
              className="flex items-center gap-2 rounded-lg bg-accent px-3 py-1.5 text-xs"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} Copy IDs (send them to the developer to make badges work for everyone)
            </button>
            {step && (
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> {step}
              </p>
            )}
          </>
        )}
        {err && <p className="text-xs text-destructive">{err}</p>}
      </div>
    </section>
  );
}
