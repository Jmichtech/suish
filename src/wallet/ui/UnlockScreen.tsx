import { useState } from "react";
import { Loader2, Lock } from "lucide-react";
import { useWallet } from "../WalletProvider";
import { shortAddress } from "../../lib/format";

export function UnlockScreen() {
  const wallet = useWallet();
  const [password, setPassword] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const ok = await wallet.unlock(password);
    setBusy(false);
    if (!ok) {
      setError(true);
      setPassword("");
    }
  }

  return (
    <div className="mx-auto flex max-w-sm flex-col items-center py-12 text-center">
      <div className="relative mb-5">
        <img src="/brand/suish-coin.svg" width={84} height={84} alt="Suish" className="drop-shadow-[0_8px_30px_rgba(56,189,248,0.4)]" />
        <span className="absolute -right-1 -bottom-1 flex h-8 w-8 items-center justify-center rounded-full bg-card text-primary ring-4 ring-background">
          <Lock className="h-4 w-4" />
        </span>
      </div>
      <h1 className="text-2xl font-bold">Welcome back</h1>
      {wallet.active && (
        <p className="mt-1 text-sm text-muted-foreground">
          {wallet.active.name} · {shortAddress(wallet.active.address)}
        </p>
      )}
      <form onSubmit={submit} className="mt-8 w-full space-y-3">
        <input
          type="password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setError(false);
          }}
          placeholder="Password"
          autoFocus
          className="w-full rounded-xl border bg-background/50 px-3 py-3 outline-none focus:border-primary"
        />
        {error && <p className="text-sm text-destructive-foreground">Wrong password</p>}
        <button disabled={!password || busy} className="flex w-full items-center justify-center gap-2 rounded-full bg-primary py-3 font-semibold text-primary-foreground disabled:opacity-40">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Unlock
        </button>
      </form>

      <div className="mt-10 text-xs text-muted-foreground">
        {!confirmReset ? (
          <button onClick={() => setConfirmReset(true)} className="underline">
            Forgot password?
          </button>
        ) : (
          <div className="space-y-2 rounded-xl border p-3">
            <p>Resetting removes the wallet from this device. You'll need your recovery phrase or private keys to get it back.</p>
            <div className="flex justify-center gap-3">
              <button onClick={() => setConfirmReset(false)} className="rounded-lg border px-3 py-1.5">
                Cancel
              </button>
              <button onClick={wallet.resetWallet} className="rounded-lg bg-destructive px-3 py-1.5 text-destructive-foreground">
                Reset wallet
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
