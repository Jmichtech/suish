import { bcs } from "@mysten/sui/bcs";
import { Transaction } from "@mysten/sui/transactions";
import { fromBase64 } from "@mysten/sui/utils";
import { getClient } from "../wallet/network";
import bytecode from "../features/game/badgesBytecode.json";

/**
 * Lofi Run badges on Sui mainnet. The Move source is in /move/badges.
 * PUBLISHED is filled in after the package is published; until then a publish done from
 * this device (Settings → Developer) is used.
 */
const PUBLISHED = { packageId: "", registryId: "" };
const LOCAL_KEY = "suish.badges.config.v1";

export interface BadgesConfig {
  packageId: string;
  registryId: string;
  adminCapId?: string;
  displaySet?: boolean;
}

export function badgesConfig(): BadgesConfig | null {
  if (PUBLISHED.packageId) return PUBLISHED;
  try {
    const c = JSON.parse(localStorage.getItem(LOCAL_KEY) || "null");
    return c?.packageId ? c : null;
  } catch {
    return null;
  }
}

export function saveLocalConfig(c: BadgesConfig) {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(c));
}

export const isBuiltInConfig = () => !!PUBLISHED.packageId;

// Explicit budgets, measured on a local network with this exact package (gas price 1000 MIST):
// publish ≈ 1.03 SUI computation + 0.03 SUI storage, display setup ≈ 0.012, claim ≈ 0.007.
// Publishing is expensive because Sui charges for verifying new bytecode. Unused gas is refunded.
const MIST = 1_000_000_000;
/** Gas units the publish used on localnet (1,031,000,000 MIST at a 1000 MIST gas price). */
const PUBLISH_GAS_UNITS = 1_031_000n;
const PUBLISH_STORAGE_MIST = 30_000_000n;
const SETUP_BUDGET = 0.05 * MIST;
const CLAIM_BUDGET = 0.02 * MIST;

export interface PublishPlan {
  gasPrice: bigint;
  /** Expected total cost and the budget we'll set (estimate + 20%), in MIST. */
  estimate: bigint;
  budget: bigint;
  /** Smallest budget worth trying (estimate + 20%). */
  minBudget: bigint;
  coins: { objectId: string; version: string; digest: string }[];
  coinTotal: bigint;
}

/**
 * Work out the publish cost from mainnet's current gas price and pick our own gas coins,
 * so the node doesn't have to guess a budget (its guess for publishes was rejecting wallets
 * that could afford the real cost).
 */
export async function planPublish(owner: string): Promise<PublishPlan> {
  const client = getClient("mainnet");
  const { referenceGasPrice } = await client.core.getReferenceGasPrice();
  const gasPrice = BigInt(referenceGasPrice);
  const estimate = PUBLISH_GAS_UNITS * gasPrice + PUBLISH_STORAGE_MIST;
  const coins: PublishPlan["coins"] = [];
  let coinTotal = 0n;
  let cursor: string | null = null;
  do {
    const page = await client.core.listCoins({ owner, cursor, limit: 50 });
    for (const c of page.objects) {
      if (coins.length < 250) {
        coins.push({ objectId: c.objectId, version: c.version, digest: c.digest });
        coinTotal += BigInt(c.balance);
      }
    }
    cursor = page.hasNextPage ? page.cursor : null;
  } while (cursor && coins.length < 250);
  // The budget is only a ceiling — the chain charges what's actually used. Mainnet has used more
  // gas than the localnet measurement before, so allow up to 1.5 SUI of the balance.
  const minBudget = (estimate * 120n) / 100n;
  const roomy = coinTotal > 20_000_000n ? coinTotal - 20_000_000n : 0n;
  const ceiling = roomy < 1_500_000_000n ? roomy : 1_500_000_000n;
  return { gasPrice, estimate, budget: ceiling > minBudget ? ceiling : minBudget, minBudget, coins, coinTotal };
}

export const mistToSui = (m: bigint) => Number(m) / MIST;

export function publishTx(sender: string, plan: PublishPlan): Transaction {
  const tx = new Transaction();
  tx.setGasPrice(plan.gasPrice);
  if (plan.coins.length && plan.coinTotal >= plan.budget) {
    tx.setGasPayment(plan.coins);
    tx.setGasBudget(plan.budget);
  } else {
    // SUI held as an address balance rather than coin objects: let the node pick, with our budget.
    tx.setGasBudget(plan.budget);
  }
  const [upgradeCap] = tx.publish({
    modules: bytecode.modules.map((m: string) => Array.from(fromBase64(m))),
    dependencies: bytecode.dependencies,
  });
  tx.transferObjects([upgradeCap], sender);
  return tx;
}

/** Pick the package, shared Registry and AdminCap out of a publish's created objects. */
export function readPublish(created: { id: string; type: string }[]): BadgesConfig {
  const packageId = created.find((o) => o.type === "package")?.id;
  const registryId = created.find((o) => o.type.endsWith("::badges::Registry"))?.id;
  const adminCapId = created.find((o) => o.type.endsWith("::badges::AdminCap"))?.id;
  if (!packageId || !registryId) throw new Error("Published, but couldn't find the package or registry in the result.");
  return { packageId, registryId, adminCapId };
}

export interface DryRun {
  ok: boolean;
  error?: string;
  /** Total charged (computation + storage − rebate), in MIST. */
  netMist: bigint;
  computationMist: bigint;
  storageMist: bigint;
}

/**
 * Simulate the publish on mainnet. Free — nothing is signed or charged. Uses the whole coin
 * balance as the budget so a gas shortfall shows up as a clear number instead of a burnt budget.
 */
export async function dryRunPublish(sender: string, plan: PublishPlan): Promise<DryRun> {
  const client = getClient("mainnet");
  const probe: PublishPlan = { ...plan, budget: plan.coinTotal > 5_000_000n ? plan.coinTotal - 5_000_000n : plan.budget };
  const tx = publishTx(sender, probe);
  tx.setSender(sender);
  const res = await client.core.simulateTransaction({ transaction: tx, include: { effects: true } });
  const t = res.$kind === "Transaction" ? res.Transaction : res.FailedTransaction;
  const g = t.effects?.gasUsed;
  const computationMist = BigInt(g?.computationCost ?? 0);
  const storageMist = BigInt(g?.storageCost ?? 0);
  const netMist = computationMist + storageMist - BigInt(g?.storageRebate ?? 0);
  const ok = res.$kind === "Transaction" && t.status.success;
  return { ok, error: t.status.success ? undefined : t.status.error.message, netMist, computationMist, storageMist };
}

export function setupDisplayTx(c: BadgesConfig): Transaction {
  const tx = new Transaction();
  tx.setGasBudget(SETUP_BUDGET);
  tx.moveCall({ target: `${c.packageId}::badges::setup_display`, arguments: [tx.object(c.adminCapId!), tx.object("0xd")] });
  return tx;
}

export function claimTx(c: BadgesConfig, kind: number, score: number): Transaction {
  const tx = new Transaction();
  tx.setGasBudget(CLAIM_BUDGET);
  tx.moveCall({ target: `${c.packageId}::badges::claim`, arguments: [tx.object(c.registryId), tx.pure.u8(kind), tx.pure.u64(BigInt(Math.floor(score)))] });
  return tx;
}

const BadgeBcs = bcs.struct("Badge", {
  id: bcs.Address,
  kind: bcs.u8(),
  name: bcs.string(),
  description: bcs.string(),
  image_url: bcs.string(),
  score: bcs.u64(),
});

export interface OwnedBadge {
  objectId: string;
  kind: number;
  name: string;
  imageUrl: string;
  score: number;
}

export async function fetchBadges(c: BadgesConfig, owner: string): Promise<OwnedBadge[]> {
  const client = getClient("mainnet");
  const res = await client.core.listOwnedObjects({ owner, type: `${c.packageId}::badges::Badge`, include: { content: true } });
  return res.objects
    .filter((o) => o.content)
    .map((o) => {
      const b = BadgeBcs.parse(o.content!);
      return { objectId: o.objectId, kind: b.kind, name: b.name, imageUrl: b.image_url, score: Number(b.score) };
    });
}
