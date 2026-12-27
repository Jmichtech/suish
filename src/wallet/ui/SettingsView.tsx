import { useState } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { normalizeStructTag } from "@mysten/sui/utils";
import { SUI_TYPE } from "../../hooks/usePortfolio";
import { tokenInfoQuery } from "../../hooks/useTokenInfo";
import { getPriceInfo } from "../../lib/prices";
import { ArrowLeftRight, Check, ChevronRight, Copy, Download, Eye, KeyRound, ListFilter, Loader2, Lock, MoreHorizontal, Pencil, Plus, ShieldAlert, Sprout, Timer, Trash2 } from "lucide-react";
import { useWallet, type AccountInfo } from "../WalletProvider";
import { useNetwork, type Network } from "../network";
import { isValidMnemonic, isValidPrivateKey } from "../keys";
import { Sheet } from "../../components/Sheet";
import { AccountAvatar } from "./AccountSwitcher";
import { formatAmount, formatUsd, shortAddress, toDecimal } from "../../lib/format";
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
          <button disabled={!password || busy} className="flex w-full items-center justify-center gap-2 rounded-full bg-primary py-3 font-semibold text-primary-foreground disabled:opacity-40">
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
        <button disabled={!ok || busy} onClick={submit} className="flex w-full items-center justify-center gap-2 rounded-full bg-primary py-3 font-semibold text-primary-foreground disabled:opacity-40">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Import
        </button>
      </div>
    </Sheet>
  );
}

/** Total value of each account: USD on mainnet (priced coins), SUI on testnet. */
function useAccountValues(addresses: string[]) {
  const { client, network } = useNetwork();
  const qc = useQueryClient();
  const results = useQueries({
    queries: addresses.map((address) => ({
      queryKey: ["account-value", network, address],
      staleTime: 60_000,
      refetchInterval: 120_000,
      queryFn: async (): Promise<{ usd: number | null; sui: number }> => {
        const balances: { coinType: string; balance: string }[] = [];
        let cursor: string | null = null;
        do {
          const page = await client.core.listBalances({ owner: address, cursor });
          balances.push(...page.balances);
          cursor = page.hasNextPage ? page.cursor : null;
        } while (cursor);
        const held = balances.map((b) => ({ coinType: normalizeStructTag(b.coinType), raw: BigInt(b.balance) })).filter((b) => b.raw > 0n);
        const sui = toDecimal(held.find((b) => b.coinType === SUI_TYPE)?.raw ?? 0n, 9);
        if (network !== "mainnet") return { usd: null, sui };
        const prices = await getPriceInfo(held.map((b) => b.coinType));
        const priced = held.filter((b) => prices[b.coinType]?.price != null);
        const infos = await Promise.all(priced.map((b) => qc.fetchQuery(tokenInfoQuery(b.coinType)).catch(() => null)));
        const usd = priced.reduce((sum, b, i) => {
          const dec = infos[i]?.decimals ?? (b.coinType === SUI_TYPE ? 9 : null);
          return dec == null ? sum : sum + toDecimal(b.raw, dec) * prices[b.coinType].price;
        }, 0);
        return { usd, sui };
      },
    })),
  });
  return Object.fromEntries(addresses.map((a, i) => [a, results[i]]));
}

function WalletRow({ account, active, value, failed, onOpen, onMenu }: { account: AccountInfo; active: boolean; value?: { usd: number | null; sui: number }; failed?: boolean; onOpen: () => void; onMenu: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <li
      role="button"
      tabIndex={0}
      aria-label={`Switch to ${account.name}`}
      onClick={onOpen}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onOpen()}
      className={`flex cursor-pointer items-center gap-3 px-4 py-3.5 hover:bg-accent/30 ${active ? "bg-primary/[0.06]" : ""}`}
    >
      <span className="relative shrink-0">
        <AccountAvatar address={account.address} size={46} />
        {active && (
          <span className="absolute -right-1 -bottom-1 flex h-5 w-5 items-center justify-center rounded-full bg-white text-background ring-2 ring-card">
            <Check className="h-3 w-3 stroke-[3]" />
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 font-semibold">
          {account.kind === "mnemonic" ? <Sprout className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> : <KeyRound className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
          <span className="truncate">{account.name}</span>
        </span>
        <button
          onClick={(e) => {
            e.stopPropagation();
            navigator.clipboard?.writeText(account.address);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }}
          aria-label="Copy address"
          className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground hover:text-foreground"
        >
          {shortAddress(account.address)}
          {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </span>
      <span className="text-right font-bold tabular-nums">
        {!value ? failed ? <span className="text-muted-foreground">—</span> : <span className="inline-block h-4 w-12 animate-pulse rounded bg-accent" /> : value.usd != null ? formatUsd(value.usd) : `${formatAmount(value.sui)} SUI`}
      </span>
      <button
        onClick={(e) => {
          e.stopPropagation();
          onMenu();
        }}
        aria-label={`More for ${account.name}`}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-background/50 text-muted-foreground hover:text-foreground"
      >
        <MoreHorizontal className="h-5 w-5" />
      </button>
    </li>
  );
}

/** Everything you can do to one wallet: switch, rename, back up, remove. */
function WalletMenu({ account, onClose, onReveal }: { account: AccountInfo | null; onClose: () => void; onReveal: (r: Reveal) => void }) {
  const wallet = useWallet();
  const [name, setName] = useState(account?.name ?? "");
  const [renaming, setRenaming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [pw, setPw] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (!account) return null;
  const active = wallet.active?.id === account.id;
  const item = "flex w-full items-center gap-3 px-4 py-3.5 text-left text-sm font-medium hover:bg-accent/40 [&>svg]:h-5 [&>svg]:w-5 [&>svg]:text-primary";

  return (
    <Sheet open title="Wallet" onClose={onClose}>
      <div className="flex items-center gap-3 pb-4">
        <AccountAvatar address={account.address} size={48} />
        <div className="min-w-0">
          <p className="truncate text-lg font-bold">{account.name}</p>
          <p className="font-mono text-xs text-muted-foreground">{shortAddress(account.address)}</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">{account.kind === "mnemonic" ? "From recovery phrase" : "Imported private key"}</p>
        </div>
      </div>

      <div className="divide-y divide-white/5 overflow-hidden rounded-2xl bg-background/40">
        {!active && (
          <button
            className={item}
            onClick={() => {
              wallet.setActive(account.id);
              onClose();
            }}
          >
            <ArrowLeftRight /> Switch to this wallet
          </button>
        )}
        {renaming ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (name.trim()) await wallet.renameAccount(account.id, name.trim());
              setRenaming(false);
            }}
            className="flex items-center gap-2 px-4 py-2.5"
          >
            <input value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={32} className="min-w-0 flex-1 rounded-xl border bg-background/60 px-3 py-2 text-sm outline-none focus:border-primary" />
            <button className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Save</button>
          </form>
        ) : (
          <button className={item} onClick={() => setRenaming(true)}>
            <Pencil /> Rename
          </button>
        )}
        {account.kind === "mnemonic" && (
          <button className={item} onClick={() => onReveal({ account, what: "phrase" })}>
            <Eye /> Show recovery phrase
          </button>
        )}
        <button className={item} onClick={() => onReveal({ account, what: "key" })}>
          <KeyRound /> Export private key
        </button>
      </div>

      <div className="mt-3 overflow-hidden rounded-2xl bg-destructive/10 ring-1 ring-destructive/30">
        {!removing ? (
          <button className={`${item} text-destructive-foreground [&>svg]:!text-destructive-foreground`} onClick={() => setRemoving(true)}>
            <Trash2 /> Remove from this device
          </button>
        ) : (
          <div className="space-y-2.5 p-4">
            <p className="text-xs text-muted-foreground">This deletes the wallet's key from this device. Back up its {account.kind === "mnemonic" ? "recovery phrase" : "private key"} first.</p>
            <input
              type="password"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              placeholder="Password to confirm"
              autoComplete="current-password"
              className="w-full rounded-xl border bg-background/60 px-3 py-2.5 text-sm outline-none focus:border-primary"
            />
            {error && <p className="text-xs text-destructive-foreground">{error}</p>}
            <div className="flex gap-2">
              <button
                disabled={!pw}
                onClick={async () => {
                  setError(null);
                  try {
                    await wallet.removeAccount(account.id, pw);
                    onClose();
                  } catch (e) {
                    setError(e instanceof Error ? e.message : "Couldn't remove");
                  } finally {
                    setPw("");
                  }
                }}
                className="flex-1 rounded-full bg-destructive py-2.5 text-sm font-semibold text-destructive-foreground disabled:opacity-50"
              >
                Remove
              </button>
              <button onClick={() => setRemoving(false)} className="flex-1 rounded-full bg-accent py-2.5 text-sm font-semibold">
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}

function AddWalletSheet({ open, onClose, onImport }: { open: boolean; onClose: () => void; onImport: () => void }) {
  const wallet = useWallet();
  const [busy, setBusy] = useState(false);
  const opt = "flex w-full items-center gap-3 rounded-2xl bg-background/40 p-4 text-left hover:bg-accent/40";
  return (
    <Sheet open={open} title="Add a wallet" onClose={onClose}>
      <div className="space-y-2">
        <button
          disabled={busy}
          className={opt}
          onClick={async () => {
            setBusy(true);
            try {
              await wallet.addAccount();
              onClose();
            } finally {
              setBusy(false);
            }
          }}
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/15 text-primary">{busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />}</span>
          <span>
            <span className="block font-semibold">Create new wallet</span>
            <span className="block text-xs text-muted-foreground">Next address from your recovery phrase. No new backup needed.</span>
          </span>
        </button>
        <button
          className={opt}
          onClick={() => {
            onClose();
            onImport();
          }}
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/15 text-primary">
            <Download className="h-5 w-5" />
          </span>
          <span>
            <span className="block font-semibold">Import a wallet</span>
            <span className="block text-xs text-muted-foreground">Bring one in with a private key or recovery phrase.</span>
          </span>
        </button>
      </div>
    </Sheet>
  );
}

export function SettingsView({ goTo }: { goTo?: (t: string) => void }) {
  const wallet = useWallet();
  const { network, setNetwork } = useNetwork();
  const [reveal, setReveal] = useState<Reveal>(null);
  const [importing, setImporting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [adding, setAdding] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [sort, setSort] = useState<"default" | "value">(() => (localStorage.getItem("suish.walletSort") === "value" ? "value" : "default"));
  const values = useAccountValues(wallet.accounts.map((a) => a.address));
  const total = wallet.accounts.reduce((s, a) => s + (values[a.address]?.data?.usd ?? 0), 0);
  const list = sort === "value" ? [...wallet.accounts].sort((a, b) => (values[b.address]?.data?.usd ?? 0) - (values[a.address]?.data?.usd ?? 0)) : wallet.accounts;
  const menuAccount = wallet.accounts.find((a) => a.id === menuFor) ?? null;

  return (
    <div className="space-y-7">
      <h1 className="text-2xl font-bold">Settings</h1>

      <section>
        <div className="mb-3 flex items-center justify-between px-1">
          <div>
            <h2 className="text-xl font-bold">Wallets</h2>
            <p className="text-xs text-muted-foreground">
              {wallet.accounts.length} on this device{network === "mainnet" && total > 0 ? ` · ${formatUsd(total)} total` : ""}
            </p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => setAdding(true)} aria-label="Add wallet" className="flex h-11 w-11 items-center justify-center rounded-full bg-card ring-1 ring-white/10 hover:bg-accent">
              <Plus className="h-5 w-5" />
            </button>
            <button
              onClick={() => {
                const next = sort === "value" ? "default" : "value";
                setSort(next);
                localStorage.setItem("suish.walletSort", next);
              }}
              aria-label={sort === "value" ? "Sort by order added" : "Sort by value"}
              title={sort === "value" ? "Sorted by value" : "Sorted by order added"}
              className={`flex h-11 w-11 items-center justify-center rounded-full ring-1 ring-white/10 hover:bg-accent ${sort === "value" ? "bg-primary/15 text-primary" : "bg-card"}`}
            >
              <ListFilter className="h-5 w-5" />
            </button>
          </div>
        </div>
        <ul className="divide-y divide-dashed divide-white/10 overflow-hidden rounded-3xl bg-card/70 ring-1 ring-white/10">
          {list.map((a) => (
            <WalletRow
              key={a.id}
              account={a}
              active={wallet.active?.id === a.id}
              value={values[a.address]?.data}
              failed={values[a.address]?.isError}
              onOpen={() => wallet.setActive(a.id)}
              onMenu={() => setMenuFor(a.id)}
            />
          ))}
        </ul>
        <p className="mt-2 px-1 text-[11px] text-muted-foreground">Tap a wallet to switch to it. ⋯ for rename, backup and remove.</p>
      </section>

      <section>
        <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">Security</h2>
        <div className="divide-y divide-white/5 overflow-hidden rounded-3xl bg-card/70 ring-1 ring-white/10">
          <label className="flex items-center gap-3 px-4 py-3.5 text-sm">
            <Timer className="h-5 w-5 text-primary" />
            <span className="flex-1 font-medium">Auto-lock</span>
            <select
              value={wallet.autoLockMinutes}
              onChange={(e) => wallet.setAutoLockMinutes(Number(e.target.value))}
              className="rounded-full bg-accent px-3 py-1.5 text-sm outline-none"
            >
              {[5, 15, 30, 60].map((m) => (
                <option key={m} value={m}>
                  After {m} min
                </option>
              ))}
              <option value={0}>Never (not recommended)</option>
            </select>
          </label>
          <button onClick={wallet.lock} className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-sm font-medium hover:bg-accent/40">
            <Lock className="h-5 w-5 text-primary" /> <span className="flex-1">Lock Suish now</span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </button>
        </div>
      </section>

      <section>
        <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">Network</h2>
        <div className="grid grid-cols-2 gap-1 rounded-full bg-card/70 p-1 ring-1 ring-white/10">
          {(["mainnet", "testnet"] as Network[]).map((n) => (
            <button key={n} onClick={() => setNetwork(n)} className={`rounded-full py-2.5 text-sm capitalize ${network === n ? "bg-primary font-semibold text-primary-foreground" : "text-muted-foreground"}`}>
              {n}
            </button>
          ))}
        </div>
      </section>

      <WalrusSync goTo={goTo} />

      <section>
        <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">Danger zone</h2>
        <div className="rounded-3xl bg-destructive/10 p-4 text-sm ring-1 ring-destructive/30">
          {!confirmReset ? (
            <button onClick={() => setConfirmReset(true)} className="flex w-full items-center gap-3 font-medium text-destructive-foreground">
              <Trash2 className="h-5 w-5" /> Reset wallet
            </button>
          ) : (
            <div className="space-y-3">
              <p className="text-muted-foreground">This deletes every wallet from this device. Only continue if you've backed up your recovery phrases and private keys.</p>
              <div className="flex gap-2">
                <button onClick={wallet.resetWallet} className="flex-1 rounded-full bg-destructive py-2.5 font-semibold text-destructive-foreground">
                  Yes, reset
                </button>
                <button onClick={() => setConfirmReset(false)} className="flex-1 rounded-full bg-accent py-2.5 font-semibold">
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <WalletMenu key={menuFor ?? "none"} account={menuAccount} onClose={() => setMenuFor(null)} onReveal={(r) => (setMenuFor(null), setReveal(r))} />
      <AddWalletSheet open={adding} onClose={() => setAdding(false)} onImport={() => setImporting(true)} />
      <RevealSheet reveal={reveal} onClose={() => setReveal(null)} />
      <ImportAccountSheet open={importing} onClose={() => setImporting(false)} />
    </div>
  );
}
