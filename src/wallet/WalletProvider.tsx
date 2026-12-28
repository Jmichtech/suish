import { saveTxNote, type TxNote } from "../lib/txNotes";
import { DEMO_ACCOUNT_ID, demoKeypair, demoNotice, demoPreview, exitDemo, isDemo, type DemoFlow } from "../demo/demo";
import type { FeeLine } from "../lib/fees";
import { canReview, requestReview, simulateForReview, type TxExpect } from "./txReview";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Transaction } from "@mysten/sui/transactions";
import type { Keypair } from "@mysten/sui/cryptography";
import { decryptWithKey, encryptWithKey, newVaultKey, vaultKeyFor, type EncryptedBlob, type VaultKey } from "./crypto";
import {
  isValidMnemonic,
  keypairFor,
  keypairFromMnemonic,
  keypairFromPrivateKey,
  newMnemonic,
  normalizeMnemonic,
  randomId,
  type VaultAccount,
  type VaultData,
} from "./keys";
import { useNetwork } from "./network";
import { importDataKey, newDataKey, open as openBox, seal as sealBox } from "./privateBox";

/** Every localStorage key that holds an account's private (encrypted) app data starts with this. */
export const PRIVATE_PREFIX = "suish.private.";

const VAULT_KEY = "suish.vault.v1";
const META_KEY = "suish.meta.v1";

export interface AccountInfo {
  id: string;
  name: string;
  address: string;
  kind: VaultAccount["kind"];
}

interface Meta {
  accounts: AccountInfo[];
  activeId: string | null;
  autoLockMinutes: number;
}

export type ImportSecret = { mnemonic: string } | { privateKey: string };
export type WalletStatus = "empty" | "locked" | "unlocked";

interface WalletCtx {
  status: WalletStatus;
  accounts: AccountInfo[];
  active: AccountInfo | null;
  autoLockMinutes: number;
  createWallet: (password: string, mnemonic: string) => Promise<void>;
  importWallet: (password: string, secret: ImportSecret) => Promise<void>;
  unlock: (password: string) => Promise<boolean>;
  lock: () => void;
  addAccount: () => Promise<void>;
  importAccount: (secret: ImportSecret, name?: string) => Promise<void>;
  /** Names + derivation indexes of the accounts that share the active account's phrase (no secrets). */
  accountLayout: () => { index: number; name: string }[] | null;
  /** Re-create/rename phrase-derived accounts from a synced layout. Returns how many were added. */
  restoreAccountLayout: (layout: { index: number; name: string }[]) => Promise<number>;
  /** Requires the password: removing deletes the account's key from this device. */
  removeAccount: (id: string, password: string) => Promise<void>;
  renameAccount: (id: string, name: string) => Promise<void>;
  setActive: (id: string) => void;
  setAutoLockMinutes: (m: number) => void;
  revealMnemonic: (id: string, password: string) => Promise<string>;
  exportPrivateKey: (id: string, password: string) => Promise<string>;
  resetWallet: () => void;
  /** Encrypt app data with the vault's data key (wallet must be unlocked). */
  sealPrivate: (value: unknown) => Promise<string>;
  /** Decrypt data sealed by sealPrivate. */
  openPrivate: <T>(sealed: string) => Promise<T>;
  /** Signs and executes with the active account. Pass `{ events: true }` to get the tx events back. */
  signAndExecute: (
    tx: Transaction,
    opts?: { events?: boolean; created?: boolean; note?: TxNote; expect?: TxExpect; review?: boolean; fee?: FeeLine; demo?: DemoFlow },
  ) => Promise<{ digest: string; events?: { eventType: string; bcs: Uint8Array }[]; created?: { id: string; type: string }[] }>;
  /** The active account's keypair, for protocols that need to sign their own requests (e.g. perps). */
  getActiveKeypair: () => Keypair;
}

const Ctx = createContext<WalletCtx | null>(null);

function loadMeta(): Meta {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (raw) return { autoLockMinutes: 15, ...JSON.parse(raw) };
  } catch {
    /* fall through */
  }
  return { accounts: [], activeId: null, autoLockMinutes: 15 };
}

function loadVault(): EncryptedBlob | null {
  try {
    const raw = localStorage.getItem(VAULT_KEY);
    return raw ? (JSON.parse(raw) as EncryptedBlob) : null;
  } catch {
    return null;
  }
}

function describe(data: VaultData): AccountInfo[] {
  return data.accounts.map((a) => ({
    id: a.id,
    name: a.name,
    kind: a.kind,
    address: keypairFor(a, data).toSuiAddress(),
  }));
}

/** Build a vault entry (and maybe a new mnemonic) from user input. */
function entryFromSecret(data: VaultData, secret: ImportSecret, name: string): VaultAccount {
  if ("mnemonic" in secret) {
    const phrase = normalizeMnemonic(secret.mnemonic);
    if (!isValidMnemonic(phrase)) throw new Error("That recovery phrase isn't valid");
    const existing = Object.entries(data.mnemonics).find(([, p]) => p === phrase)?.[0];
    const mnemonicId = existing ?? randomId();
    data.mnemonics[mnemonicId] = phrase;
    const used = data.accounts.filter((a) => a.kind === "mnemonic" && a.mnemonicId === mnemonicId).map((a) => (a.kind === "mnemonic" ? a.index : -1));
    const index = used.length ? Math.max(...used) + 1 : 0;
    return { id: randomId(), name, kind: "mnemonic", mnemonicId, index };
  }
  const kp = keypairFromPrivateKey(secret.privateKey); // throws if invalid
  if (data.accounts.some((a) => a.kind === "privateKey" && keypairFromPrivateKey(a.privateKey).toSuiAddress() === kp.toSuiAddress())) {
    throw new Error("This account is already in your wallet");
  }
  return { id: randomId(), name, kind: "privateKey", privateKey: secret.privateKey.trim() };
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const { client } = useNetwork();
  const [meta, setMeta] = useState<Meta>(loadMeta);
  const [status, setStatus] = useState<WalletStatus>(() => (loadVault() ? "locked" : "empty"));
  // Secrets live only in memory while unlocked — the decrypted vault plus a non-extractable
  // AES key derived from the password (never the password itself).
  const session = useRef<{ data: VaultData; key: VaultKey } | null>(null);

  const writingVault = useRef(false);
  // Cached data key for the unlocked session; reset on lock.
  const dataKey = useRef<Promise<CryptoKey> | null>(null);

  const saveMeta = useCallback((next: Meta) => {
    localStorage.setItem(META_KEY, JSON.stringify(next));
    setMeta(next);
  }, []);

  const persist = useCallback(
    async (data: VaultData, key: VaultKey, activeId?: string | null) => {
      const blob = await encryptWithKey(data, key);
      writingVault.current = true;
      localStorage.setItem(VAULT_KEY, JSON.stringify(blob));
      writingVault.current = false;
      session.current = { data, key };
      const accounts = describe(data);
      const current = activeId ?? meta.activeId;
      saveMeta({
        ...meta,
        accounts,
        activeId: accounts.some((a) => a.id === current) ? current : (accounts[0]?.id ?? null),
      });
    },
    [meta, saveMeta],
  );

  const lock = useCallback(() => {
    session.current = null;
    dataKey.current = null;
    setStatus(loadVault() ? "locked" : "empty");
  }, []);

  // Auto-lock after inactivity. Timers are paused while a phone sleeps or a tab is in the
  // background, so also compare wall-clock time whenever the app becomes visible again.
  useEffect(() => {
    if (status !== "unlocked" || meta.autoLockMinutes <= 0) return;
    const limit = meta.autoLockMinutes * 60_000;
    let last = Date.now();
    let timer = window.setTimeout(lock, limit);
    const reset = () => {
      last = Date.now();
      window.clearTimeout(timer);
      timer = window.setTimeout(lock, limit);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - last >= limit) lock();
    };
    const events = ["pointerdown", "keydown", "scroll"];
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [status, meta.autoLockMinutes, lock]);

  // Another tab changed the vault (added/removed an account, reset): this tab's copy is stale,
  // and saving from it would overwrite those changes. Lock and reload state from storage.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === VAULT_KEY && !writingVault.current) {
        session.current = null;
        dataKey.current = null;
        setMeta(loadMeta());
        setStatus(loadVault() ? "locked" : "empty");
      } else if (e.key === META_KEY) {
        setMeta(loadMeta());
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // The data key lives in the vault; create it the first time any private data is saved.
  const getDataKey = (): Promise<CryptoKey> => {
    if (!dataKey.current) {
      dataKey.current = (async () => {
        const { data, key } = requireSession();
        if (data.dataKey) return importDataKey(data.dataKey);
        const next: VaultData = structuredClone(data);
        next.dataKey = newDataKey();
        await persist(next, key);
        return importDataKey(next.dataKey);
      })().catch((e) => {
        dataKey.current = null;
        throw e;
      });
    }
    return dataKey.current;
  };

  const requireSession = () => {
    if (!session.current) throw new Error("Wallet is locked");
    return session.current;
  };

  const verifyPassword = async (password: string): Promise<{ data: VaultData; key: VaultKey }> => {
    const blob = loadVault();
    if (!blob) throw new Error("No wallet found");
    try {
      const key = await vaultKeyFor(blob, password);
      return { data: await decryptWithKey<VaultData>(blob, key), key };
    } catch {
      throw new Error("Wrong password");
    }
  };

  const value = useMemo<WalletCtx>(() => {
    const active = meta.accounts.find((a) => a.id === meta.activeId) ?? meta.accounts[0] ?? null;

    const keypairOf = (id: string): Keypair => {
      const { data } = requireSession();
      const acct = data.accounts.find((a) => a.id === id);
      if (!acct) throw new Error("Account not found");
      return keypairFor(acct, data);
    };

    return {
      status,
      accounts: meta.accounts,
      active,
      autoLockMinutes: meta.autoLockMinutes,

      async createWallet(password, mnemonic) {
        const data: VaultData = { mnemonics: {}, accounts: [] };
        data.accounts.push(entryFromSecret(data, { mnemonic }, "Account 1"));
        await persist(data, await newVaultKey(password), data.accounts[0].id);
        setStatus("unlocked");
      },

      async importWallet(password, secret) {
        const data: VaultData = { mnemonics: {}, accounts: [] };
        data.accounts.push(entryFromSecret(data, secret, "Account 1"));
        await persist(data, await newVaultKey(password), data.accounts[0].id);
        setStatus("unlocked");
      },

      async unlock(password) {
        try {
          const { data, key } = await verifyPassword(password);
          session.current = { data, key };
          saveMeta({ ...meta, accounts: describe(data) });
          setStatus("unlocked");
          return true;
        } catch {
          return false;
        }
      },

      lock,

      async addAccount() {
        const { data, key } = requireSession();
        const mnemonicId = Object.keys(data.mnemonics)[0];
        const next: VaultData = structuredClone(data);
        const name = `Account ${next.accounts.length + 1}`;
        let entry: VaultAccount;
        if (mnemonicId) {
          entry = entryFromSecret(next, { mnemonic: next.mnemonics[mnemonicId] }, name);
        } else {
          // Imported-key-only wallet: start a fresh phrase for new accounts.
          entry = entryFromSecret(next, { mnemonic: newMnemonic() }, name);
        }
        next.accounts.push(entry);
        await persist(next, key, entry.id);
      },

      async importAccount(secret, name) {
        const { data, key } = requireSession();
        const next: VaultData = structuredClone(data);
        const entry = entryFromSecret(next, secret, name || `Imported ${next.accounts.length + 1}`);
        const addr = keypairFor(entry, next).toSuiAddress();
        if (describe(data).some((a) => a.address === addr)) throw new Error("This account is already in your wallet");
        next.accounts.push(entry);
        await persist(next, key, entry.id);
      },

      accountLayout() {
        const { data } = requireSession();
        const me = data.accounts.find((a) => a.id === active?.id);
        if (!me || me.kind !== "mnemonic") return null;
        return data.accounts
          .filter((a) => a.kind === "mnemonic" && a.mnemonicId === me.mnemonicId)
          .map((a) => ({ index: (a as { index: number }).index, name: a.name }))
          .sort((x, y) => x.index - y.index);
      },

      async restoreAccountLayout(layout) {
        const { data, key } = requireSession();
        const me = data.accounts.find((a) => a.id === active?.id);
        if (!me || me.kind !== "mnemonic") throw new Error("Restore works for accounts created from a recovery phrase");
        const next: VaultData = structuredClone(data);
        let added = 0;
        for (const { index, name } of layout) {
          if (!Number.isInteger(index) || index < 0 || index > 200) continue;
          const clean = String(name).slice(0, 40).trim() || `Account ${index + 1}`;
          const existing = next.accounts.find((a) => a.kind === "mnemonic" && a.mnemonicId === me.mnemonicId && a.index === index);
          if (existing) existing.name = clean;
          else {
            next.accounts.push({ id: randomId(), name: clean, kind: "mnemonic", mnemonicId: me.mnemonicId, index });
            added++;
          }
        }
        await persist(next, key);
        return added;
      },

      async removeAccount(id, password) {
        await verifyPassword(password);
        const gone = meta.accounts.find((a) => a.id === id);
        const { data, key } = requireSession();
        const next: VaultData = structuredClone(data);
        next.accounts = next.accounts.filter((a) => a.id !== id);
        if (next.accounts.length === 0) throw new Error("You can't remove your only account. Use Reset wallet instead.");
        // Drop recovery phrases no account uses any more.
        const used = new Set(next.accounts.flatMap((a) => (a.kind === "mnemonic" ? [a.mnemonicId] : [])));
        for (const mid of Object.keys(next.mnemonics)) if (!used.has(mid)) delete next.mnemonics[mid];
        await persist(next, key);
        // Its private data (e.g. Yeti chats) goes with it, unless another account shares the address.
        if (gone && !describe(next).some((a) => a.address === gone.address)) {
          for (const k of Object.keys(localStorage)) if (k.startsWith(PRIVATE_PREFIX) && k.endsWith(gone.address)) localStorage.removeItem(k);
        }
      },

      async renameAccount(id, name) {
        const { data, key } = requireSession();
        const next: VaultData = structuredClone(data);
        const acct = next.accounts.find((a) => a.id === id);
        if (acct) acct.name = name.trim() || acct.name;
        await persist(next, key);
      },

      setActive(id) {
        saveMeta({ ...meta, activeId: id });
      },

      setAutoLockMinutes(m) {
        saveMeta({ ...meta, autoLockMinutes: m });
      },

      async revealMnemonic(id, password) {
        const { data } = await verifyPassword(password);
        const acct = data.accounts.find((a) => a.id === id);
        if (!acct || acct.kind !== "mnemonic") throw new Error("This account was imported with a private key and has no recovery phrase");
        return data.mnemonics[acct.mnemonicId];
      },

      async exportPrivateKey(id, password) {
        const { data } = await verifyPassword(password);
        const acct = data.accounts.find((a) => a.id === id);
        if (!acct) throw new Error("Account not found");
        return acct.kind === "privateKey" ? acct.privateKey : keypairFor(acct, data).getSecretKey();
      },

      resetWallet() {
        localStorage.removeItem(VAULT_KEY);
        localStorage.removeItem(META_KEY);
        for (const k of Object.keys(localStorage)) if (k.startsWith(PRIVATE_PREFIX)) localStorage.removeItem(k);
        session.current = null;
        dataKey.current = null;
        setMeta({ accounts: [], activeId: null, autoLockMinutes: 15 });
        setStatus("empty");
      },

      async sealPrivate(value) {
        return sealBox(await getDataKey(), value);
      },

      async openPrivate<T>(sealed: string) {
        return openBox<T>(await getDataKey(), sealed);
      },

      getActiveKeypair() {
        if (!active) throw new Error("No account selected");
        return keypairOf(active.id);
      },

      async signAndExecute(tx, opts) {
        if (!active) throw new Error("No account selected");
        const signer = keypairOf(active.id);
        tx.setSenderIfNotSet(signer.toSuiAddress());
        // Preview first: simulate the exact transaction and let the user approve what it does.
        if (opts?.review !== false && canReview()) {
          const preview = await simulateForReview(client, tx, signer.toSuiAddress(), opts?.expect, opts?.note, opts?.fee);
          if (!(await requestReview(preview))) {
            const err = new Error("You cancelled the transaction.");
            err.name = "UserCancelled";
            throw err;
          }
        }
        const result = await signer.signAndExecuteTransaction({ transaction: tx, client });
        if (result.$kind === "FailedTransaction") {
          const f = result.FailedTransaction;
          const reason = f.status && !f.status.success ? f.status.error.message : "unknown reason";
          const err = new Error(`Transaction failed on-chain (${reason}). Digest: ${f.digest}`);
          (err as Error & { digest?: string }).digest = f.digest;
          if (opts?.note) saveTxNote(f.digest, opts.note);
          throw err;
        }
        const digest = result.Transaction.digest;
        if (opts?.note) saveTxNote(digest, opts.note);
        if (opts?.events || opts?.created) {
          const done = await client.core.waitForTransaction({ digest, include: { events: true, effects: true, objectTypes: true } });
          const t = done.$kind === "Transaction" ? done.Transaction : done.FailedTransaction;
          const created = (t.effects?.changedObjects ?? [])
            .filter((o) => o.idOperation === "Created" || o.outputState === "PackageWrite")
            .map((o) => ({ id: o.objectId, type: o.outputState === "PackageWrite" ? "package" : (t.objectTypes?.[o.objectId] ?? "") }));
          return { digest, events: (t.events ?? []).map((e) => ({ eventType: e.eventType, bcs: e.bcs })), created };
        }
        await client.core.waitForTransaction({ digest }).catch(() => undefined);
        return { digest };
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta, status, persist, lock, saveMeta, client]);

  // Demo mode: a sample wallet with a throwaway key. Nothing is ever signed or sent.
  const demoValue = useMemo<WalletCtx | null>(() => {
    if (!isDemo()) return null;
    const kp = demoKeypair();
    const acct: AccountInfo = { id: DEMO_ACCOUNT_ID, name: "Demo wallet", address: kp.toSuiAddress(), kind: "privateKey" };
    const notInDemo = async () => {
      throw new Error("Not available in demo mode. Create a wallet to use this.");
    };
    return {
      ...value,
      status: "unlocked",
      accounts: [acct],
      active: acct,
      autoLockMinutes: 0,
      lock: exitDemo,
      resetWallet: exitDemo,
      setActive: () => undefined,
      addAccount: notInDemo,
      importAccount: notInDemo,
      removeAccount: notInDemo,
      renameAccount: notInDemo,
      revealMnemonic: notInDemo,
      exportPrivateKey: notInDemo,
      accountLayout: () => null,
      // Sample chats stay readable in this tab only.
      sealPrivate: async (v) => JSON.stringify(v),
      openPrivate: async <T,>(sealed: string) => JSON.parse(sealed) as T,
      getActiveKeypair: () => kp,
      async signAndExecute(_tx, opts) {
        if (opts?.review !== false && canReview() && !(await requestReview(demoPreview(opts)))) {
          const err = new Error("You cancelled the transaction.");
          err.name = "UserCancelled";
          throw err;
        }
        demoNotice();
        const err = new Error("Demo: nothing was signed or sent.");
        err.name = "UserCancelled";
        throw err;
      },
    };
  }, [value]);

  return <Ctx.Provider value={demoValue ?? value}>{children}</Ctx.Provider>;
}

export function useWallet() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet must be used inside WalletProvider");
  return v;
}

/** Re-export so screens can derive an address without unlocking. */
export { keypairFromMnemonic };
