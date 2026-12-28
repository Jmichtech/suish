import { normalizeStructTag, normalizeSuiAddress } from "@mysten/sui/utils";
import { demoReceipt, isDemoDigest } from "../demo/demo";
import { getClient, getGraphQLClient, type Network } from "../wallet/network";
import { getTxNote, type TxNote } from "./txNotes";

const SUI = normalizeStructTag("0x2::sui::SUI");
const GAS_DUST = 20_000_000n;

export type ReceiptKind = "sent" | "received" | "swap" | "stake" | "unstake" | "app";

export interface Receipt {
  digest: string;
  network: Network;
  timestampMs: number | null;
  checkpoint: string | null;
  epoch: string | null;
  success: boolean;
  error: string | null;
  sender: string;
  feePayer: string;
  /** Raw MIST. `net` is what the payer actually lost: computation + storage − rebate. */
  fee: { net: bigint; computation: bigint; storage: bigint; rebate: bigint };
  kind: ReceiptKind;
  /** This account's balance changes, gas excluded when other coins moved. */
  mine: { coinType: string; amount: bigint }[];
  /** Other addresses that received coins in this transaction. */
  recipients: { address: string; coinType: string; amount: bigint }[];
  /** Contracts called, in order, without duplicates (0x2 coin plumbing left out). */
  calls: { pkg: string; module: string; fn: string }[];
  eventCount: number;
  note: TxNote | null;
}

const big = (v: string | number | null | undefined) => {
  try {
    return BigInt(v ?? 0);
  } catch {
    return 0n;
  }
};

/** Full receipt for one transaction, seen from `me`. Tries the fullnode first, then the indexer. */
export async function fetchReceipt(digest: string, network: Network, me: string): Promise<Receipt> {
  if (isDemoDigest(digest)) return demoReceipt(digest, network, me);
  const include = { balanceChanges: true, effects: true, events: true, transaction: true } as const;
  let res;
  try {
    res = await getClient(network).core.getTransaction({ digest, include, signal: AbortSignal.timeout(12_000) });
  } catch {
    res = await getGraphQLClient(network).core.getTransaction({ digest, include, signal: AbortSignal.timeout(12_000) });
  }
  const t = res.$kind === "Transaction" ? res.Transaction : res.FailedTransaction;
  const self = normalizeSuiAddress(me);
  const sender = normalizeSuiAddress(t.sender);
  const feePayer = normalizeSuiAddress(t.transaction?.gasData.owner ?? t.sender);
  const gas = t.effects?.gasUsed;
  const fee = {
    computation: big(gas?.computationCost),
    storage: big(gas?.storageCost),
    rebate: big(gas?.storageRebate),
    net: big(gas?.computationCost) + big(gas?.storageCost) - big(gas?.storageRebate),
  };

  const changes = (t.balanceChanges ?? []).map((c) => ({ address: normalizeSuiAddress(c.address), coinType: normalizeStructTag(c.coinType), amount: big(c.amount) }));
  const mineAll = changes.filter((c) => c.address === self).map(({ coinType, amount }) => ({ coinType, amount }));
  // Take the gas out of the SUI line when I paid it, so "Sent 5 USDC" doesn't also show "−0.002 SUI".
  const paidGas = feePayer === self && fee.net > 0n;
  const mine = mineAll
    .map((c) => (paidGas && c.coinType === SUI ? { ...c, amount: c.amount + fee.net } : c))
    .filter((c) => c.amount !== 0n && !(c.coinType === SUI && c.amount < 0n && -c.amount < GAS_DUST && mineAll.length > 1 && paidGas));

  const calls: Receipt["calls"] = [];
  for (const cmd of t.transaction?.commands ?? []) {
    if (cmd.$kind !== "MoveCall") continue;
    const m = cmd.MoveCall;
    const pkg = normalizeSuiAddress(m.package);
    if (pkg === normalizeSuiAddress("0x2") && /^(coin|pay|balance|transfer)$/.test(m.module)) continue;
    if (!calls.some((c) => c.pkg === pkg && c.module === m.module && c.fn === m.function)) calls.push({ pkg, module: m.module, fn: m.function });
  }

  const ups = mine.filter((c) => c.amount > 0n);
  const downs = mine.filter((c) => c.amount < 0n);
  const isStake = calls.some((c) => c.module === "sui_system" && /add_stake/.test(c.fn));
  const isUnstake = calls.some((c) => c.module === "sui_system" && /withdraw_stake/.test(c.fn));
  let kind: ReceiptKind = "app";
  if (isStake) kind = "stake";
  else if (isUnstake) kind = "unstake";
  else if (sender !== self && ups.length) kind = "received";
  else if (ups.length && downs.length) kind = "swap";
  else if (downs.length && !ups.length) kind = changes.some((c) => c.address !== self && c.amount > 0n && downs.some((d) => d.coinType === c.coinType)) ? "sent" : "app";
  else if (ups.length && !downs.length) kind = "received";

  const sentTypes = new Set(downs.map((d) => d.coinType));
  const recipients = kind === "sent" ? changes.filter((c) => c.address !== self && c.amount > 0n && sentTypes.has(c.coinType)) : [];

  return {
    digest: t.digest,
    network,
    timestampMs: t.timestampMs,
    checkpoint: t.checkpoint,
    epoch: t.epoch,
    success: t.status.success,
    error: t.status.success ? null : (t.status.error?.message ?? "Failed"),
    sender,
    feePayer,
    fee,
    kind,
    mine,
    recipients,
    calls,
    eventCount: t.events?.length ?? 0,
    note: getTxNote(t.digest),
  };
}

/** Friendly name for a contract call when Suish didn't label the transaction itself. */
export function appName(r: Receipt): string | null {
  if (r.note?.via) return r.note.via;
  if (r.kind === "stake" || r.kind === "unstake") return "Sui staking";
  const c = r.calls[0];
  if (!c) return r.kind === "sent" || r.kind === "received" ? "Direct transfer" : null;
  const known: [RegExp, string][] = [
    [/aftermath|^router$|^perpetuals|^limit_orders|^dca/i, "Aftermath"],
    [/cetus|^router_v3|^pool_script/i, "Cetus"],
    [/deepbook|^pool$|^balance_manager|^predict/i, "DeepBook"],
    [/walrus|^system$|^blob$/i, "Walrus"],
  ];
  for (const [re, name] of known) if (re.test(c.module)) return name;
  return `${c.module}::${c.fn}`;
}
