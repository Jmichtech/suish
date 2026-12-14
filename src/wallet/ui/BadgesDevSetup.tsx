import { useState } from "react";
import { Check, Copy, Loader2, Rocket } from "lucide-react";
import { useWallet } from "../WalletProvider";
import { useNetwork } from "../network";
import { usePortfolio, SUI_TYPE } from "../../hooks/usePortfolio";
import { useQuery } from "@tanstack/react-query";
import { badgesConfig, dryRunPublish, isBuiltInConfig, mistToSui, planPublish, publishTx, type DryRun, readPublish, saveLocalConfig, setupDisplayTx } from "../../lib/badges";

/** One-time: publish the Lofi Run badges Move package from this wallet (mainnet). */
export function BadgesDevSetup() {
  const wallet = useWallet();
  const { network } = useNetwork();
  const [cfg, setCfg] = useState(badgesConfig);
  const [step, setStep] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [dry, setDry] = useState<DryRun | null>(null);
  const [checking, setChecking] = useState(false);
  const portfolio = usePortfolio();
  const sui = portfolio.data?.find((h) => h.coinType === SUI_TYPE)?.amount ?? 0;
  const plan = useQuery({
    queryKey: ["badges-publish-plan", wallet.active?.address],
    enabled: !!wallet.active && network === "mainnet" && !badgesConfig(),
    refetchInterval: 30_000,
    queryFn: () => planPublish(wallet.active!.address),
  });

  if (isBuiltInConfig()) return null;

  const check = async () => {
    if (!wallet.active) return;
    setErr(null);
    setChecking(true);
    try {
      setDry(await dryRunPublish(wallet.active.address, await planPublish(wallet.active.address)));
    } catch (e) {
      setErr(`Dry run couldn't run: ${e instanceof Error ? e.message.slice(0, 200) : e}`);
    } finally {
      setChecking(false);
    }
  };

  const publish = async () => {
    if (!wallet.active || !dry?.ok) return;
    setErr(null);
    try {
      setStep("Publishing the badges contract…");
      const fresh = await planPublish(wallet.active.address);
      // Budget = what the free dry run actually used + 30%.
      const gross = dry.computationMist + dry.storageMist;
      const budget = (gross * 130n) / 100n;
      const res = await wallet.signAndExecute(publishTx(wallet.active.address, { ...fresh, budget }), { created: true });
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
      setErr(m.slice(0, 300));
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
                Gas price now: {plan.data.gasPrice.toString()} MIST · estimated cost ≈ {mistToSui(plan.data.estimate).toFixed(3)} SUI · you have {sui.toFixed(3)} SUI
              </p>
            ) : plan.isError ? (
              <p className="text-xs text-destructive">Couldn't read the gas price: {String((plan.error as Error)?.message ?? "").slice(0, 120)}</p>
            ) : (
              <p className="text-xs text-muted-foreground">Checking the current gas price…</p>
            )}

            <div className="flex flex-wrap gap-2">
              <button onClick={check} disabled={checking || !!step || network !== "mainnet"} className="flex items-center gap-2 rounded-lg bg-accent px-3 py-2 font-semibold disabled:opacity-50">
                {checking && <Loader2 className="h-4 w-4 animate-spin" />} 1. Free dry run
              </button>
              <button onClick={publish} disabled={!!step || network !== "mainnet" || !dry?.ok || (dry && Number(dry.computationMist + dry.storageMist) * 1.3 > sui * 1e9)} className="flex items-center gap-2 rounded-lg bg-primary px-3 py-2 font-semibold text-primary-foreground disabled:opacity-50">
                {step ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />} {step ?? "2. Publish"}
              </button>
            </div>
            {dry && (
              <p className={`text-xs ${dry.ok ? "text-success" : "text-destructive"}`}>
                {dry.ok
                  ? `Dry run OK — will cost ≈ ${mistToSui(dry.netMist).toFixed(4)} SUI (computation ${mistToSui(dry.computationMist).toFixed(4)}, storage ${mistToSui(dry.storageMist).toFixed(4)}). Nothing was charged.`
                  : `Dry run failed (nothing was charged): ${dry.error ?? "unknown"} · gas it would burn: ${mistToSui(dry.computationMist + dry.storageMist).toFixed(4)} SUI`}
              </p>
            )}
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
