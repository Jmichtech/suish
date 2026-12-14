import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useWallet } from "../wallet/WalletProvider";
import { useNetwork } from "../wallet/network";
import { usePortfolio, SUI_TYPE } from "../hooks/usePortfolio";
import { POPULAR_TOKENS } from "../lib/tokens";
import type { SyncPlan } from "../lib/walrusSync";

const WAL_TYPE = POPULAR_TOKENS[4];
const lib = () => import("../lib/walrusSync");

/**
 * Store something on Walrus mainnet, the safe way: a free simulation shows the exact WAL/SUI cost
 * (and catches problems) before anything is signed. `label` names what's being stored.
 */
export function WalrusWriter({
  label,
  makeBlob,
  attributes,
  onDone,
  goTo,
}: {
  label: string;
  makeBlob: () => Promise<Uint8Array>;
  attributes: (blobId: string) => Record<string, string>;
  onDone: (blobId: string) => void | Promise<void>;
  goTo?: (t: string) => void;
}) {
  const wallet = useWallet();
  const { network } = useNetwork();
  const portfolio = usePortfolio();
  const [plan, setPlan] = useState<SyncPlan | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const wal = portfolio.data?.find((h) => h.coinType === WAL_TYPE)?.amount ?? 0;
  const owner = wallet.active?.address;

  if (network !== "mainnet") return <p className="text-xs text-amber-300">Walrus storage runs on mainnet. Switch network in Settings.</p>;
  if (done) return <p className="text-xs text-success">Stored on Walrus ✓</p>;

  const check = async () => {
    if (!owner) return;
    setErr(null);
    setStep("Pricing on Walrus (free)…");
    try {
      const { planWrite } = await lib();
      setPlan(await planWrite(owner, await makeBlob(), attributes));
    } catch (e) {
      setErr(e instanceof Error ? e.message.slice(0, 200) : String(e));
    } finally {
      setStep(null);
    }
  };

  const store = async () => {
    if (!plan?.ok) return;
    setErr(null);
    try {
      const { runWrite } = await lib();
      const { blobId } = await runWrite(plan, (tx) => wallet.signAndExecute(tx), setStep);
      setStep("Finishing up…");
      await onDone(blobId);
      setDone(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message.slice(0, 260) : String(e));
    } finally {
      setStep(null);
    }
  };

  return (
    <div className="space-y-2 text-xs">
      <div className="flex flex-wrap gap-2">
        <button onClick={check} disabled={!!step} className="rounded-lg bg-accent px-3 py-1.5 font-semibold disabled:opacity-50">
          Check cost (free)
        </button>
        <button onClick={store} disabled={!!step || !plan?.ok} className="rounded-lg bg-primary px-3 py-1.5 font-semibold text-primary-foreground disabled:opacity-50">
          Store {label} on Walrus
        </button>
      </div>
      {step && (
        <p className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> {step}
        </p>
      )}
      {plan &&
        (plan.ok ? (
          <p className="text-success">
            Simulation OK, nothing charged. Cost ≈ <b>{plan.walSpent.toFixed(4)} WAL</b> + <b>{(plan.suiSpent + 0.002).toFixed(4)} SUI</b> (you have {wal.toFixed(4)} WAL).
          </p>
        ) : (
          <p className="text-destructive">
            Simulation failed, nothing charged: {plan.error}{" "}
            {/(WAL|Insufficient|balance)/i.test(plan.error ?? "") && goTo && (
              <button className="text-primary underline" onClick={() => goTo(`swap?from=${encodeURIComponent(SUI_TYPE)}&to=${encodeURIComponent(WAL_TYPE)}`)}>
                Swap some SUI to WAL
              </button>
            )}
          </p>
        ))}
      {err && <p className="break-words text-destructive">{err}</p>}
    </div>
  );
}
