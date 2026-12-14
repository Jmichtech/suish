import { walrus } from "@mysten/walrus";
import walrusWasmUrl from "@mysten/walrus-wasm/web/walrus_wasm_bg.wasm?url";
import type { Keypair } from "@mysten/sui/cryptography";
import type { Transaction } from "@mysten/sui/transactions";
import { getClient } from "../wallet/network";

/**
 * Walrus Sync — an encrypted copy of your Suish setup (account names and derivation indexes,
 * game progress, prediction history, settings) stored on Walrus mainnet.
 *
 * Never includes keys or recovery phrases. The data is encrypted with AES-GCM under a key derived
 * from a signature by the wallet's own key, so only the same wallet (e.g. after importing the
 * phrase on a new device) can read it back.
 */

const RELAY = "https://upload-relay.mainnet.walrus.space";
const AGGREGATOR = "https://aggregator.walrus-mainnet.walrus.space";
export const SYNC_EPOCHS = 13; // mainnet epochs are 2 weeks → about 6 months
const APP_TAG = "suish-sync";
const POINTER_KEY = "suish.walrusSync.v1";

let ext: ReturnType<typeof make> | null = null;
function make() {
  return getClient("mainnet").$extend(
    walrus({
      wasmUrl: walrusWasmUrl,
      // The relay's tip is 40 MIST per encoded KiB (~0.0025 SUI for a small sync); cap at 0.02 SUI.
      uploadRelay: { host: RELAY, sendTip: { max: 20_000_000 } },
    }),
  );
}
const W = () => (ext ??= make()).walrus;

// ── Encryption ──────────────────────────────────────────────────────────────

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function syncKey(kp: Keypair): Promise<CryptoKey> {
  // Ed25519 signatures are deterministic, so the same wallet always derives the same key.
  const { signature } = await kp.signPersonalMessage(enc.encode("Suish Sync encryption key v1"));
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(signature));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export interface SyncPayload {
  v: 1;
  savedAt: number;
  accounts: { index: number; name: string }[] | null;
  settings: { autoLockMinutes?: number; hideSmall?: boolean };
  game?: unknown;
  bets?: unknown;
}

export async function sealPayload(kp: Keypair, payload: SyncPayload): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await syncKey(kp), enc.encode(JSON.stringify(payload))));
  return enc.encode(JSON.stringify({ app: APP_TAG, v: 1, iv: b64(iv), data: b64(data) }));
}

export async function openPayload(kp: Keypair, bytes: Uint8Array): Promise<SyncPayload> {
  const box = JSON.parse(dec.decode(bytes));
  if (box?.app !== APP_TAG) throw new Error("That blob isn't a Suish sync file");
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(box.iv) }, await syncKey(kp), unb64(box.data));
  return JSON.parse(dec.decode(plain)) as SyncPayload;
}

// ── Writing ─────────────────────────────────────────────────────────────────

export interface SyncPlan {
  flow: ReturnType<ReturnType<typeof W>["writeBlobFlow"]>;
  registerTx: Transaction;
  blobId: string;
  ok: boolean;
  error?: string;
  /** Exact outflows from the free simulation (positive = spent). */
  walSpent: number;
  suiSpent: number;
}

const WAL_TYPE_SUFFIX = "::wal::WAL";
const SUI_TYPE_SUFFIX = "::sui::SUI";

/** Encode the blob and simulate the register transaction on mainnet. Free — nothing is signed. */
export async function planSync(owner: string, blob: Uint8Array): Promise<SyncPlan> {
  return planWrite(owner, blob, (blobId) => ({ app: APP_TAG, v: "1", ts: String(Date.now()), blobId }));
}

/**
 * Any Walrus write: encode, build the register transaction (WAL storage + relay tip) and simulate
 * it for free. `attributes` receive the blob id so they can point back to it.
 */
export async function planWrite(owner: string, blob: Uint8Array, attributes: (blobId: string) => Record<string, string>, epochs = SYNC_EPOCHS): Promise<SyncPlan> {
  const flow = W().writeBlobFlow({ blob });
  const { blobId } = await flow.encode();
  const registerTx = flow.register({ epochs, deletable: true, owner, attributes: attributes(blobId) });
  registerTx.setSender(owner);
  const client = getClient("mainnet");
  try {
    const sim = await client.core.simulateTransaction({ transaction: registerTx, include: { effects: true, balanceChanges: true } });
    const t = sim.$kind === "Transaction" ? sim.Transaction : sim.FailedTransaction;
    const spent = (suffix: string) =>
      -(t.balanceChanges ?? []).filter((b) => b.coinType.endsWith(suffix) && b.address === owner).reduce((s, b) => s + Number(b.amount), 0) / 1e9;
    const ok = sim.$kind === "Transaction" && t.status.success;
    return { flow, registerTx, blobId, ok, error: ok ? undefined : t.status.error?.message, walSpent: spent(WAL_TYPE_SUFFIX), suiSpent: spent(SUI_TYPE_SUFFIX) };
  } catch (e) {
    return { flow, registerTx, blobId, ok: false, error: e instanceof Error ? e.message : String(e), walSpent: 0, suiSpent: 0 };
  }
}

/** Register (signed) → upload via relay → certify (signed). Returns the certified blob id. */
export async function runWrite(plan: SyncPlan, signAndExecute: (tx: Transaction) => Promise<{ digest: string }>, onStep: (s: string) => void) {
  onStep("Registering on Walrus…");
  const { digest } = await signAndExecute(plan.registerTx);
  onStep("Uploading through the Walrus relay…");
  await plan.flow.upload({ digest });
  onStep("Certifying the upload…");
  await signAndExecute(plan.flow.certify());
  const blob = await plan.flow.getBlob();
  return { blobId: blob.blobId, objectId: blob.blobObjectId };
}

export const blobUrl = (blobId: string) => `${AGGREGATOR}/v1/blobs/${encodeURIComponent(blobId)}`;

export async function runSync(plan: SyncPlan, signAndExecute: (tx: Transaction) => Promise<{ digest: string }>, onStep: (s: string) => void) {
  const written = await runWrite(plan, signAndExecute, onStep);
  const pointer = { ...written, savedAt: Date.now() };
  try {
    localStorage.setItem(POINTER_KEY, JSON.stringify(pointer));
  } catch {
    /* fine */
  }
  return pointer;
}

export function lastSync(): { blobId: string; objectId: string; savedAt: number } | null {
  try {
    return JSON.parse(localStorage.getItem(POINTER_KEY) || "null");
  } catch {
    return null;
  }
}

// ── Reading ─────────────────────────────────────────────────────────────────

/** Find the newest Suish sync blob owned by `owner` (via its on-chain attributes). */
export async function findLatestSync(owner: string): Promise<{ blobId: string; ts: number } | null> {
  const client = getClient("mainnet");
  const type = await W().getBlobType();
  let best: { blobId: string; ts: number } | null = null;
  let cursor: string | null = null;
  do {
    const page: { objects: { objectId: string }[]; hasNextPage: boolean; cursor: string | null } = await client.core.listOwnedObjects({ owner, type, cursor, limit: 50 });
    for (const o of page.objects) {
      const attrs = await W()
        .readBlobAttributes({ blobObjectId: o.objectId })
        .catch(() => null);
      if (attrs?.app !== APP_TAG || !attrs.blobId) continue;
      const ts = Number(attrs.ts) || 0;
      if (!best || ts > best.ts) best = { blobId: attrs.blobId, ts };
    }
    cursor = page.hasNextPage ? page.cursor : null;
  } while (cursor);
  return best;
}

export async function downloadBlob(blobId: string): Promise<Uint8Array> {
  const res = await fetch(`${AGGREGATOR}/v1/blobs/${encodeURIComponent(blobId)}`);
  if (!res.ok) throw new Error(`Walrus aggregator returned ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}
