import { useState } from "react";
import { CloudDownload, CloudUpload, Loader2, ShieldCheck } from "lucide-react";
import { useWallet } from "../WalletProvider";
import { useNetwork } from "../network";
import { usePortfolio, SUI_TYPE } from "../../hooks/usePortfolio";
import { POPULAR_TOKENS } from "../../lib/tokens";
import { loadStats, saveStats, type GameStats } from "../../features/game/stats";
import { loadBets, saveBets, type Bet } from "../../lib/predict";
import type { SyncPayload, SyncPlan } from "../../lib/walrusSync";

const WAL_TYPE = POPULAR_TOKENS[4];
const lib = () => import("../../lib/walrusSync");

function readPointer(): { savedAt: number } | null {
  try {
    return JSON.parse(localStorage.getItem("suish.walrusSync.v1") || "null");
  } catch {
    return null;
  }
}

/** Settings → Walrus Sync: encrypted backup of your Suish setup on Walrus (never keys). */
export function WalrusSync({ goTo }: { goTo?: (t: string) => void }) {
  const wallet = useWallet();
  const { network } = useNetwork();
  const portfolio = usePortfolio();
  const [plan, setPlan] = useState<SyncPlan | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pointer, setPointer] = useState(readPointer);

  const addr = wallet.active?.address;
  const wal = portfolio.data?.find((h) => h.coinType === WAL_TYPE)?.amount ?? 0;
  const sui = portfolio.data?.find((h) => h.coinType === SUI_TYPE)?.amount ?? 0;
  const mainnet = network === "mainnet";

  const buildPayload = (): SyncPayload => {
    let hideSmall: boolean | undefined;
    try {
      hideSmall = localStorage.getItem("suish.hideSmall") === "1";
    } catch {
      /* ignore */
    }
    return {
      v: 1,
      savedAt: Date.now(),
      accounts: wallet.accountLayout(),
      settings: { autoLockMinutes: wallet.autoLockMinutes, hideSmall },
      game: addr ? loadStats(addr) : undefined,
      bets: addr ? loadBets(addr) : undefined,
    };
  };

  const check = async () => {
    if (!addr) return;
    setMsg(null);
    setPlan(null);
    setStep("Encrypting and pricing (free)…");
    try {
      const { sealPayload, planSync } = await lib();
      const blob = await sealPayload(wallet.getActiveKeypair(), buildPayload());
      setPlan(await planSync(addr, blob));
    } catch (e) {
      setMsg({ ok: false, text: `Couldn't price the sync: ${e instanceof Error ? e.message.slice(0, 200) : e}` });
    } finally {
      setStep(null);
    }
  };

  const sync = async () => {
    if (!plan?.ok) return;
    setMsg(null);
    try {
      const { runSync } = await lib();
      const p = await runSync(plan, (tx) => wallet.signAndExecute(tx), setStep);
      setPointer(p);
      setPlan(null);
      setMsg({ ok: true, text: `Synced to Walrus ✓ Blob ${p.blobId.slice(0, 10)}…` });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message.slice(0, 260) : String(e) });
    } finally {
      setStep(null);
    }
  };

  const restore = async () => {
    if (!addr) return;
    setMsg(null);
    setStep("Looking for your sync on Walrus…");
    try {
      const { findLatestSync, downloadBlob, openPayload } = await lib();
      const found = await findLatestSync(addr);
      if (!found) {
        setMsg({ ok: false, text: "No Suish sync found for this account on Walrus." });
        return;
      }
      setStep("Downloading and decrypting…");
      const data = await openPayload(wallet.getActiveKeypair(), await downloadBlob(found.blobId));

      let added = 0;
      if (data.accounts?.length) added = await wallet.restoreAccountLayout(data.accounts);
      if (typeof data.settings?.autoLockMinutes === "number") wallet.setAutoLockMinutes(data.settings.autoLockMinutes);
      if (typeof data.settings?.hideSmall === "boolean") localStorage.setItem("suish.hideSmall", data.settings.hideSmall ? "1" : "0");
      if (data.game && typeof data.game === "object") {
        const cur = loadStats(addr);
        const g = data.game as Partial<GameStats>;
        saveStats(addr, {
          best: Math.max(cur.best, Number(g.best) || 0),
          games: Math.max(cur.games, Number(g.games) || 0),
          totalFlakes: Math.max(cur.totalFlakes, Number(g.totalFlakes) || 0),
          spentFlakes: Math.max(cur.spentFlakes, Number(g.spentFlakes) || 0),
          themes: Array.from(new Set([...cur.themes, ...(Array.isArray(g.themes) ? g.themes.map(String) : [])])),
          activeTheme: typeof g.activeTheme === "string" ? g.activeTheme : cur.activeTheme,
        });
      }
      if (Array.isArray(data.bets)) {
        const cur = loadBets(addr);
        const keys = new Set(cur.map((b) => b.key));
        saveBets(addr, [...cur, ...(data.bets as Bet[]).filter((b) => b && typeof b.key === "string" && !keys.has(b.key))].sort((a, b) => b.placedAt - a.placedAt));
      }
      setMsg({ ok: true, text: `Restored from Walrus (saved ${new Date(found.ts).toLocaleString()}). ${added ? `${added} account${added === 1 ? "" : "s"} added. ` : ""}Game progress, predictions and settings merged.` });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message.slice(0, 240) : String(e) });
    } finally {
      setStep(null);
    }
  };

  return (
    <section>
      <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">Walrus Sync</h2>
      <div className="space-y-3 rounded-3xl bg-card/60 p-4 text-sm border border-white/10">
        <p className="flex gap-2 text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          Back up your Suish setup to Walrus, encrypted with a key only this wallet can make: account names, game progress, predictions and settings. Never your keys or phrase. On a new device, import your phrase, then tap Restore.
        </p>
        {pointer && <p className="text-xs text-muted-foreground">Last synced from this device: {new Date(pointer.savedAt).toLocaleString()}</p>}
        {!mainnet && <p className="text-xs text-amber-300">Walrus Sync runs on mainnet. Switch network above.</p>}

        <div className="flex flex-wrap gap-2">
          <button onClick={check} disabled={!!step || !mainnet} className="flex items-center gap-2 rounded-lg bg-accent px-3 py-2 font-semibold disabled:opacity-50">
            1. Check cost (free)
          </button>
          <button onClick={sync} disabled={!!step || !mainnet || !plan?.ok} className="flex items-center gap-2 rounded-lg bg-primary px-3 py-2 font-semibold text-primary-foreground disabled:opacity-50">
            <CloudUpload className="h-4 w-4" /> 2. Sync now
          </button>
          <button onClick={restore} disabled={!!step || !mainnet} className="flex items-center gap-2 rounded-lg border px-3 py-2 font-semibold disabled:opacity-50">
            <CloudDownload className="h-4 w-4" /> Restore
          </button>
        </div>

        {step && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> {step}
          </p>
        )}

        {plan && (
          <div className={`rounded-lg border p-3 text-xs ${plan.ok ? "border-success/40 bg-success/10" : "border-destructive/40 bg-destructive/10"}`}>
            {plan.ok ? (
              <>
                <p className="font-semibold text-success">Simulation OK — nothing was charged.</p>
                <p className="mt-1">
                  Cost to sync (stored ~6 months): <b>{plan.walSpent.toFixed(4)} WAL</b> + <b>{plan.suiSpent.toFixed(4)} SUI</b> (storage, relay tip and gas for the register step), plus a small certify fee (~0.002 SUI).
                </p>
                <p className="mt-1 text-muted-foreground">
                  You have {wal.toFixed(4)} WAL · {sui.toFixed(3)} SUI
                </p>
              </>
            ) : (
              <>
                <p className="font-semibold text-destructive">Simulation failed — nothing was charged.</p>
                <p className="mt-1 break-words">{plan.error}</p>
                {/(WAL|Insufficient|balance)/i.test(plan.error ?? "") && (
                  <p className="mt-1">
                    You need a little WAL (Walrus's token) to pay for storage.{" "}
                    {goTo && (
                      <button className="text-primary underline" onClick={() => goTo(`swap?from=${encodeURIComponent(SUI_TYPE)}&to=${encodeURIComponent(WAL_TYPE)}`)}>
                        Swap some SUI to WAL
                      </button>
                    )}
                  </p>
                )}
              </>
            )}
          </div>
        )}

        {msg && <p className={`text-xs break-words ${msg.ok ? "text-success" : "text-destructive"}`}>{msg.text}</p>}
      </div>
    </section>
  );
}
