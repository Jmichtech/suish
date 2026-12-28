/**
 * Transaction preview: before anything is signed, Suish runs the exact transaction as a free
 * simulation on Sui and shows what will actually happen to the wallet: which coins leave and
 * arrive, which objects are handed to someone else, and the network fee. If the simulation fails,
 * nothing can be signed. If something leaves the wallet that the screen didn't say would, the
 * review warns (or, for agent requests, refuses outright).
 */
import type { Transaction } from "@mysten/sui/transactions";
import { normalizeStructTag, normalizeSuiAddress } from "@mysten/sui/utils";
import type { TxNote } from "../lib/txNotes";
import type { FeeLine } from "../lib/fees";

export const SUI_COIN = "0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI";

/** What the calling screen says should happen, so anything else can be flagged. */
export interface TxExpect {
  /** Coin types that are expected to leave the wallet (SUI for gas is always allowed). */
  out?: string[];
  /** True if handing owned objects (NFTs, positions) to another address is expected. */
  objects?: boolean;
  /** Refuse to sign (no override) when anything unexpected would leave. Used for agent requests. */
  strict?: boolean;
}

export interface TxPreview {
  /** Demo mode: a sample preview, nothing will be signed. */
  demo?: boolean;
  /** Simulation ran and the transaction would succeed. */
  ok: boolean;
  /** Simulation itself couldn't run (network), as opposed to the transaction failing. */
  unreachable?: boolean;
  error?: string;
  /** Net balance changes for the wallet, excluding the network fee (raw units, signed). */
  changes: { coinType: string; amount: bigint }[];
  /** Network fee in SUI (computation + storage − rebate). */
  feeSui: number;
  /** Owned objects that would end up belonging to another address. */
  objectsOut: { id: string; type: string; to: string }[];
  /** Human-readable reasons something unexpected would leave the wallet. */
  unexpected: string[];
  strict: boolean;
  note?: TxNote;
  /** Suish fee the screen added, shown as its own line. */
  fee?: FeeLine;
}

const norm = (t: string) => {
  try {
    return normalizeStructTag(t);
  } catch {
    return t;
  }
};
const isCoinObject = (type: string) => /^0x0*2::coin::Coin</.test(type);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = { core: { simulateTransaction: (o: any) => Promise<any> } };

export async function simulateForReview(client: Client, tx: Transaction, address: string, expect?: TxExpect, note?: TxNote, fee?: FeeLine): Promise<TxPreview> {
  const me = normalizeSuiAddress(address);
  const base: TxPreview = { ok: false, changes: [], feeSui: 0, objectsOut: [], unexpected: [], strict: !!expect?.strict, note, fee };
  let sim;
  try {
    sim = await client.core.simulateTransaction({ transaction: tx, include: { effects: true, balanceChanges: true, objectTypes: true } });
  } catch (e) {
    return { ...base, unreachable: true, error: e instanceof Error ? e.message : "Couldn't run the preview" };
  }
  const t = sim.$kind === "Transaction" ? sim.Transaction : sim.FailedTransaction;
  const gas = t?.effects?.gasUsed;
  const gasFee = gas ? (Number(gas.computationCost) + Number(gas.storageCost) - Number(gas.storageRebate)) / 1e9 : 0;
  if (sim.$kind !== "Transaction" || !t.status?.success) {
    return { ...base, feeSui: Math.max(0, gasFee), error: friendlyAbort(t?.status?.error?.message ?? "The transaction would fail") };
  }

  // Net change per coin for this wallet; add the fee back to SUI so the fee is shown on its own line.
  const byType = new Map<string, bigint>();
  let feeReceived = 0n;
  for (const c of (t.balanceChanges ?? []) as { coinType: string; address: string; amount: string }[]) {
    if (fee && normalizeSuiAddress(c.address) === normalizeSuiAddress(fee.to) && norm(c.coinType) === norm(fee.coinType)) feeReceived += BigInt(c.amount);
    if (normalizeSuiAddress(c.address) !== me) continue;
    const k = norm(c.coinType);
    byType.set(k, (byType.get(k) ?? 0n) + BigInt(c.amount));
  }
  const feeRaw = BigInt(Math.round(gasFee * 1e9));
  if (byType.has(SUI_COIN)) byType.set(SUI_COIN, byType.get(SUI_COIN)! + feeRaw);
  const changes = [...byType.entries()].filter(([, a]) => a !== 0n).map(([coinType, amount]) => ({ coinType, amount }));

  const types: Record<string, string> = t.objectTypes ?? {};
  const objectsOut = ((t.effects?.changedObjects ?? []) as { objectId: string; inputOwner: { $kind: string; AddressOwner?: string } | null; outputOwner: { $kind: string; AddressOwner?: string } | null }[])
    .filter((o) => o.inputOwner?.$kind === "AddressOwner" && normalizeSuiAddress(o.inputOwner.AddressOwner!) === me && o.outputOwner?.$kind === "AddressOwner" && normalizeSuiAddress(o.outputOwner.AddressOwner!) !== me)
    .map((o) => ({ id: o.objectId, type: types[o.objectId] ?? "", to: o.outputOwner!.AddressOwner! }))
    .filter((o) => !isCoinObject(o.type));

  const unexpected: string[] = [];
  if (expect?.out) {
    const allowed = new Set([SUI_COIN, ...expect.out.map(norm)]);
    for (const c of changes) if (c.amount < 0n && !allowed.has(c.coinType)) unexpected.push(`${shortType(c.coinType)} would leave your wallet`);
  }
  if (fee && fee.amount > 0n && feeReceived < fee.amount) unexpected.push("The Suish fee shown doesn't match what the transaction pays");
  if (objectsOut.length && !expect?.objects) unexpected.push(`${objectsOut.length} item${objectsOut.length > 1 ? "s" : ""} would be handed to another address`);

  return { ok: true, changes, feeSui: Math.max(0, gasFee), objectsOut, unexpected, strict: !!expect?.strict, note, fee };
}

export const shortType = (t: string) => t.split("::").pop() ?? t;

function friendlyAbort(msg: string): string {
  if (/InsufficientCoinBalance|InsufficientGas|insufficient/i.test(msg)) return "Not enough balance to cover this transaction and its network fee.";
  if (/MoveAbort/i.test(msg)) return `The transaction would fail on-chain (${msg.length > 140 ? msg.slice(0, 140) + "…" : msg}).`;
  return msg.length > 200 ? msg.slice(0, 200) + "…" : msg;
}

// ── Review requests: WalletProvider asks, the mounted <TxReviewHost/> answers ──
type Listener = (p: TxPreview, done: (approved: boolean) => void) => void;
let listener: Listener | null = null;

export function onReviewRequest(fn: Listener) {
  listener = fn;
  return () => {
    if (listener === fn) listener = null;
  };
}

/** True when a review screen is mounted to show previews. */
export const canReview = () => !!listener;

/** Ask the user to approve this preview. Resolves false if they cancel. */
export function requestReview(p: TxPreview): Promise<boolean> {
  return new Promise((resolve) => {
    if (!listener) return resolve(true);
    listener(p, resolve);
  });
}
