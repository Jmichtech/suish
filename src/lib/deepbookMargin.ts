import { DeepBookClient, mainnetPools, type MarginManagerState } from "@mysten/deepbook-v3";
import { Transaction } from "@mysten/sui/transactions";
import { getClient } from "../wallet/network";

/** DeepBook pools we offer for margin (filtered at runtime to those with margin enabled). */
export const CANDIDATE_POOLS = ["SUI_USDC", "DEEP_USDC", "WAL_USDC"] as const;
export type PoolKey = (typeof CANDIDATE_POOLS)[number];
export const MAX_LEVERAGE = 5; // DeepBook margin allows roughly up to 5x on major pools

const STORE = "suish.marginManagers.v1"; // { [owner]: { [poolKey]: managerId } }

function readStore(): Record<string, Record<string, string>> {
  try {
    return JSON.parse(localStorage.getItem(STORE) || "{}");
  } catch {
    return {};
  }
}
function saveManager(owner: string, poolKey: string, id: string) {
  const s = readStore();
  s[owner] = { ...(s[owner] ?? {}), [poolKey]: id };
  try {
    localStorage.setItem(STORE, JSON.stringify(s));
  } catch {
    /* storage unavailable — managers are rediscovered on-chain */
  }
}

/** Build a DeepBook client that knows this owner's margin managers (keyed by pool). */
export function dbClient(owner: string, managers: Record<string, string> = {}) {
  return new DeepBookClient({
    client: getClient("mainnet"),
    network: "mainnet",
    address: owner,
    marginManagers: Object.fromEntries(Object.entries(managers).map(([poolKey, id]) => [poolKey, { address: id, poolKey }])),
  });
}

export async function enabledPools(owner: string): Promise<PoolKey[]> {
  const db = dbClient(owner);
  const results = await Promise.allSettled(CANDIDATE_POOLS.map((k) => db.isPoolEnabledForMargin(k)));
  if (results.every((r) => r.status === "rejected")) throw new Error("Couldn't reach DeepBook");
  return CANDIDATE_POOLS.filter((_, i) => results[i].status === "fulfilled" && (results[i] as PromiseFulfilledResult<boolean>).value);
}

/** Find the owner's margin managers: cached ids first, then match any others to a pool on-chain. */
export async function discoverManagers(owner: string, pools: PoolKey[]): Promise<Record<string, string>> {
  const known = { ...(readStore()[owner] ?? {}) };
  const ids = await dbClient(owner).getMarginManagerIdsForOwner(owner).catch(() => [] as string[]);
  const unknown = ids.filter((id) => !Object.values(known).includes(id));
  for (const id of unknown) {
    for (const poolKey of pools) {
      if (known[poolKey]) continue;
      try {
        const poolId = await dbClient(owner, { [poolKey]: id }).getMarginManagerDeepbookPool(poolKey);
        if (poolId === mainnetPools[poolKey].address) {
          known[poolKey] = id;
          saveManager(owner, poolKey, id);
          break;
        }
      } catch {
        /* not this pool */
      }
    }
  }
  // Only keep managers the owner still has.
  return Object.fromEntries(Object.entries(known).filter(([, id]) => ids.length === 0 || ids.includes(id)));
}

export interface MarginPosition {
  poolKey: PoolKey;
  managerId: string;
  state: MarginManagerState;
  base: number; // net base (assets − debt); >0 long, <0 short
  equityQuote: number;
  price: number;
  riskRatio: number;
}

export async function fetchPositions(owner: string, managers: Record<string, string>): Promise<MarginPosition[]> {
  const db = dbClient(owner, managers);
  const out: MarginPosition[] = [];
  for (const [poolKey, managerId] of Object.entries(managers)) {
    try {
      const state = await db.getMarginManagerState(poolKey);
      const price = await db.midPrice(poolKey).catch(() => 0);
      const base = Number(state.baseAsset) - Number(state.baseDebt);
      const quote = Number(state.quoteAsset) - Number(state.quoteDebt);
      out.push({ poolKey: poolKey as PoolKey, managerId, state, base, equityQuote: base * price + quote, price, riskRatio: state.riskRatio });
    } catch {
      /* skip unreadable manager */
    }
  }
  return out;
}

export async function poolInfo(owner: string, poolKey: PoolKey) {
  const db = dbClient(owner);
  const [price, book] = await Promise.all([db.midPrice(poolKey), db.poolBookParams(poolKey)]);
  return { price, lotSize: book.lotSize, minSize: book.minSize };
}

/** Step 1 (once per pool): create a margin account funded with quote (USDC) collateral. */
export function openManagerTx(owner: string, poolKey: PoolKey, collateralQuote: number): Transaction {
  const db = dbClient(owner);
  const tx = new Transaction();
  const { manager, initializer } = db.marginManager.newMarginManagerWithInitializer(poolKey)(tx);
  const quoteCoin = mainnetPools[poolKey].quoteCoin;
  tx.add(db.marginManager.depositDuringInitialization({ manager, poolKey, coinType: quoteCoin, amount: collateralQuote }));
  tx.add(db.marginManager.shareMarginManager(poolKey, manager, initializer));
  return tx;
}

export function rememberManager(owner: string, poolKey: PoolKey, id: string) {
  saveManager(owner, poolKey, id);
}

const roundLot = (qty: number, lot: number) => Math.floor(qty / lot) * lot;

/**
 * Open or add to a leveraged position in one transaction.
 * Long: borrow quote and buy base. Short: borrow base and sell it.
 */
export function openPositionTx(inputs: {
  owner: string;
  managers: Record<string, string>;
  poolKey: PoolKey;
  long: boolean;
  addCollateralQuote: number;
  equityQuote: number; // margin the position is sized from
  leverage: number;
  price: number;
  lotSize: number;
  minSize: number;
}): Transaction {
  const { owner, managers, poolKey, long, leverage, price, lotSize, minSize } = inputs;
  const db = dbClient(owner, managers);
  const tx = new Transaction();
  if (inputs.addCollateralQuote > 0) tx.add(db.marginManager.depositQuote({ managerKey: poolKey, amount: inputs.addCollateralQuote }));

  const notionalQuote = inputs.equityQuote * leverage;
  const qty = roundLot(notionalQuote / price, lotSize);
  if (qty < minSize) throw new Error(`Minimum size is ${minSize} ${mainnetPools[poolKey].baseCoin}`);

  if (long) {
    const borrow = Math.max(0, notionalQuote - inputs.equityQuote) * 1.01; // small buffer for fees
    if (borrow > 0) tx.add(db.marginManager.borrowQuote(poolKey, borrow));
  } else {
    tx.add(db.marginManager.borrowBase(poolKey, qty));
  }
  tx.add(db.poolProxy.placeMarketOrder({ poolKey, marginManagerKey: poolKey, clientOrderId: String(Date.now()), quantity: qty, isBid: long, payWithDeep: false }));
  return tx;
}

/** Close the position: trade back and repay the loan. Funds stay in the margin account until withdrawn. */
export function closePositionTx(inputs: { owner: string; managers: Record<string, string>; position: MarginPosition; lotSize: number }): Transaction {
  const { owner, managers, position, lotSize } = inputs;
  const db = dbClient(owner, managers);
  const tx = new Transaction();
  const key = position.poolKey;
  const longPos = position.base > 0;
  const qty = roundLot(Math.abs(longPos ? Number(position.state.baseAsset) : Number(position.state.baseDebt) * 1.002), lotSize);
  if (qty > 0) {
    tx.add(db.poolProxy.placeReduceOnlyMarketOrderAndRepayLoan({ poolKey: key, marginManagerKey: key, clientOrderId: String(Date.now()), quantity: qty, isBid: !longPos, payWithDeep: false }));
  }
  // The "AndRepayLoan" order repays the loan from the trade proceeds.
  return tx;
}

export function withdrawAllTx(inputs: { owner: string; managers: Record<string, string>; position: MarginPosition }): Transaction {
  const { owner, managers, position } = inputs;
  const db = dbClient(owner, managers);
  const tx = new Transaction();
  const key = position.poolKey;
  const quote = Number(position.state.quoteAsset) - Number(position.state.quoteDebt);
  const base = Number(position.state.baseAsset) - Number(position.state.baseDebt);
  if (quote > 0) tx.transferObjects([tx.add(db.marginManager.withdrawQuote(key, quote * 0.999))], owner);
  if (base > 0) tx.transferObjects([tx.add(db.marginManager.withdrawBase(key, base * 0.999))], owner);
  return tx;
}

export const poolBase = (k: PoolKey) => mainnetPools[k].baseCoin;
export const poolQuote = (k: PoolKey) => mainnetPools[k].quoteCoin;

export function friendlyMarginError(e: unknown): string {
  const msg = (e as { message?: string })?.message || "Something went wrong";
  if (/MoveAbort/i.test(msg) && /risk|borrow/i.test(msg)) return "DeepBook rejected the trade (risk limit). Try lower leverage or more collateral.";
  if (/MoveAbort/i.test(msg)) return "DeepBook rejected the transaction. Try a smaller size or lower leverage.";
  return msg;
}
