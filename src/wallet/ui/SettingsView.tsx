import { useState } from "react";
import { Check, Copy, Download, Eye, KeyRound, Loader2, Lock, Pencil, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { useWallet, type AccountInfo } from "../WalletProvider";
import { useNetwork, type Network } from "../network";
import { isValidMnemonic, isValidPrivateKey } from "../keys";
import { Sheet } from "../../components/Sheet";
import { AccountAvatar } from "./AccountSwitcher";
import { shortAddress } from "../../lib/format";
import { copySecret } from "../../lib/clipboard";
import { WalrusSync } from "./WalrusSync";

type Reveal = { account: AccountInfo; what: "phrase" | "key" } | null;

function RevealSheet({ reveal, onClose }: { reveal: Reveal; onClose: () => void }) {
  const wallet = useWallet();
  const [password, setPassword] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function close() {
    setPassword("");
    setSecret(null);
    setVisible(false);
    setError(null);
    onClose();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reveal) return;
    setBusy(true);
    setError(null);
    try {
      const s = reveal.what === "phrase" ? await wallet.revealMnemonic(reveal.account.id, password) : await wallet.exportPrivateKey(reveal.account.id, password);
      setSecret(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't reveal");
    } finally {
      setBusy(false);
    }
  }

  const title = reveal?.what === "phrase" ? "Recovery phrase" : "Private key";
  return (
    <Sheet open={!!reveal} title={title} onClose={close}>
      <div className="mb-4 flex items-start gap-2 rounded-xl bg-amber-500/15 p-3 text-xs text-amber-200">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
        Anyone with your {title.toLowerCase()} has full control of {reveal?.what === "phrase" ? "every account made from it" : "this account"}. Never share it or paste it into websites.
      </div>
      {!secret ? (
        <form onSubmit={submit} className="space-y-3">
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
            autoFocus
            className="w-full rounded-xl border bg-background/50 px-3 py-3 outline-none focus:border-primary"
          />
          {error && <p className="text-sm text-destructive-foreground">{error}</p>}
          <button disabled={!password || busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 font-semibold text-primary-foreground disabled:opacity-40">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Reveal
          </button>
        </form>
      ) : (
        <div className="space-y-3">
          <button
            onClick={() => setVisible(true)}
            className={`w-full rounded-xl border bg-background/50 p-4 text-left font-mono text-sm break-all transition ${visible ? "" : "select-none blur-sm"}`}
          >
            {secret}
          </button>
          {!visible && <p className="text-center text-xs text-muted-foreground">Tap to reveal — make sure nobody is watching.</p>}
          <button
            onClick={() => {
              copySecret(secret);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl border py-3 font-semibold"
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy"}
          </button>
        </div>
      )}
    </Sheet>
  );
}

function ImportAccountSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const wallet = useWallet();
  const [mode, setMode] = useState<"phrase" | "key">("key");
  const [secret, setSecret] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ok = mode === "phrase" ? isValidMnemonic(secret) : isValidPrivateKey(secret);

  function close() {
    setSecret("");
    setName("");
    setError(null);
    onClose();
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await wallet.importAccount(mode === "phrase" ? { mnemonic: secret } : { privateKey: secret }, name);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} title="Import account" onClose={close}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 rounded-xl bg-background/50 p-1 text-sm">
          {(["key", "phrase"] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)} className={`rounded-lg py-2 ${mode === m ? "bg-accent font-semibold" : "text-muted-foreground"}`}>
              {m === "phrase" ? "Recovery phrase" : "Private key"}
            </button>
          ))}
        </div>
        <textarea
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          rows={3}
          placeholder={mode === "phrase" ? "12 or 24 words" : "suiprivkey1…"}
          className="w-full resize-none rounded-xl border bg-background/50 p-3 font-mono text-sm outline-none focus:border-primary"
          spellCheck={false}
          autoComplete="off"
        />
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Account name (optional)"
          className="w-full rounded-xl border bg-background/50 px-3 py-3 outline-none focus:border-primary"
        />
        {secret && !ok && <p className="text-xs text-destructive-foreground">Not valid</p>}
        {error && <p className="text-sm text-destructive-foreground">{error}</p>}
        <button disabled={!ok || busy} onClick={submit} className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 font-semibold text-primary-foreground disabled:opacity-40">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Import
        </button>
      </div>
    </Sheet>
  );
}

function AccountRow({ account, onReveal }: { account: AccountInfo; onReveal: (r: Reveal) => void }) {
  const wallet = useWallet();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(account.name);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removePw, setRemovePw] = useState("");
  const [error, setError] = useState<string | null>(null);

  return (
    <li className="space-y-3 p-4">
      <div className="flex items-center gap-3">
        <AccountAvatar address={account.address} size={36} />
        <div className="min-w-0 flex-1">
          {editing ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await wallet.renameAccount(account.id, name);
                setEditing(false);
              }}
              className="flex gap-2"
            >
              <input value={name} onChange={(e) => setName(e.target.value)} autoFocus className="w-full rounded-lg border bg-background/50 px-2 py-1 text-sm outline-none" />
              <button className="text-sm text-primary">Save</button>
            </form>
          ) : (
            <p className="flex items-center gap-1.5 font-medium">
              {account.name}
              <button onClick={() => setEditing(true)} aria-label="Rename" className="text-muted-foreground hover:text-foreground">
                <Pencil className="h-3.5 w-3.5" />
              </button>
            </p>
          )}
          <button onClick={() => navigator.clipboard?.writeText(account.address)} className="font-mono text-xs text-muted-foreground hover:text-foreground">
            {shortAddress(account.address)} <Copy className="inline h-3 w-3" />
          </button>
        </div>
        <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] text-muted-foreground">{account.kind === "mnemonic" ? "Phrase" : "Imported key"}</span>
      </div>
      <div className="flex flex-wrap gap-2 text-xs">
        {account.kind === "mnemonic" && (
          <button onClick={() => onReveal({ account, what: "phrase" })} className="flex items-center gap-1 rounded-lg border px-2.5 py-1.5 hover:bg-accent">
            <Eye className="h-3.5 w-3.5" /> Recovery phrase
          </button>
        )}
        <button onClick={() => onReveal({ account, what: "key" })} className="flex items-center gap-1 rounded-lg border px-2.5 py-1.5 hover:bg-accent">
          <KeyRound className="h-3.5 w-3.5" /> Export private key
        </button>
        {!confirmRemove ? (
          <button onClick={() => setConfirmRemove(true)} className="flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-destructive-foreground hover:bg-destructive/30">
            <Trash2 className="h-3.5 w-3.5" /> Remove
          </button>
        ) : (
          <span className="flex w-full flex-wrap items-center gap-2">
            <input
              type="password"
              value={removePw}
              onChange={(e) => setRemovePw(e.target.value)}
              placeholder="Password to confirm"
              autoComplete="current-password"
              className="min-w-0 flex-1 rounded-lg border bg-background/60 px-2.5 py-1.5 text-xs outline-none focus:border-primary"
            />
            <button
              disabled={!removePw}
              onClick={async () => {
                setError(null);
                try {
                  await wallet.removeAccount(account.id, removePw);
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Couldn't remove");
                } finally {
                  setRemovePw("");
                }
              }}
              className="rounded-lg bg-destructive px-2.5 py-1.5 text-destructive-foreground disabled:opacity-50"
            >
              Remove
            </button>
            <button
              onClick={() => {
                setConfirmRemove(false);
                setRemovePw("");
              }}
              className="text-muted-foreground"
            >
              Cancel
            </button>
          </span>
        )}
      </div>
      {confirmRemove && <p className="text-xs text-muted-foreground">Make sure you've backed up this account's key or phrase — removing it deletes it from this device.</p>}
      {error && <p className="text-xs text-destructive-foreground">{error}</p>}
    </li>
  );
}

export function SettingsView({ goTo }: { goTo?: (t: string) => void }) {
  const wallet = useWallet();
  const { network, setNetwork } = useNetwork();
  const [reveal, setReveal] = useState<Reveal>(null);
  const [importing, setImporting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [adding, setAdding] = useState(false);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Settings</h1>

      <section>
        <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">Accounts</h2>
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card/60">
          {wallet.accounts.map((a) => (
            <AccountRow key={a.id} account={a} onReveal={setReveal} />
          ))}
        </ul>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <button
            disabled={adding}
            onClick={async () => {
              setAdding(true);
              try {
                await wallet.addAccount();
              } finally {
                setAdding(false);
              }
            }}
            className="flex items-center justify-center gap-2 rounded-xl border bg-card py-3 text-sm font-medium disabled:opacity-50"
          >
            <Plus className="h-4 w-4 text-primary" /> {adding ? "Adding…" : "New account"}
          </button>
          <button onClick={() => setImporting(true)} className="flex items-center justify-center gap-2 rounded-xl border bg-card py-3 text-sm font-medium">
            <Download className="h-4 w-4 text-primary" /> Import account
          </button>
        </div>
      </section>

      <section>
        <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">Security</h2>
        <div className="divide-y rounded-2xl border bg-card/60">
          <label className="flex items-center justify-between p-4 text-sm">
            Auto-lock after
            <select
              value={wallet.autoLockMinutes}
              onChange={(e) => wallet.setAutoLockMinutes(Number(e.target.value))}
              className="rounded-lg border bg-background/50 px-2 py-1 outline-none"
            >
              {[5, 15, 30, 60].map((m) => (
                <option key={m} value={m}>
                  {m} minutes
                </option>
              ))}
              <option value={0}>Never (not recommended)</option>
            </select>
          </label>
          <button onClick={wallet.lock} className="flex w-full items-center gap-2 p-4 text-left text-sm hover:bg-accent/50">
            <Lock className="h-4 w-4 text-primary" /> Lock Suish now
          </button>
        </div>
      </section>

      <section>
        <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">Network</h2>
        <div className="grid grid-cols-2 gap-2 rounded-2xl border bg-card/60 p-1.5">
          {(["mainnet", "testnet"] as Network[]).map((n) => (
            <button key={n} onClick={() => setNetwork(n)} className={`rounded-xl py-2.5 text-sm capitalize ${network === n ? "bg-accent font-semibold" : "text-muted-foreground"}`}>
              {n}
            </button>
          ))}
        </div>
      </section>

      <WalrusSync goTo={goTo} />

      <section>
        <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">Danger zone</h2>
        <div className="rounded-2xl border border-destructive/60 bg-card/60 p-4 text-sm">
          {!confirmReset ? (
            <button onClick={() => setConfirmReset(true)} className="flex items-center gap-2 text-destructive-foreground">
              <Trash2 className="h-4 w-4" /> Reset wallet
            </button>
          ) : (
            <div className="space-y-3">
              <p className="text-muted-foreground">This deletes every account from this device. Only continue if you've backed up your recovery phrases and private keys.</p>
              <div className="flex gap-3">
                <button onClick={wallet.resetWallet} className="rounded-lg bg-destructive px-3 py-1.5 text-destructive-foreground">
                  Yes, reset
                </button>
                <button onClick={() => setConfirmReset(false)} className="rounded-lg border px-3 py-1.5">
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <RevealSheet reveal={reveal} onClose={() => setReveal(null)} />
      <ImportAccountSheet open={importing} onClose={() => setImporting(false)} />
    </div>
  );
}
