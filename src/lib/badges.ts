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

// Explicit budgets: without one the node's automatic estimate can demand far more SUI than the
// transaction really uses (seen on publish with <1 SUI in the wallet). Unused gas is refunded.
const MIST = 1_000_000_000;
const PUBLISH_BUDGET = 0.2 * MIST;
const SETUP_BUDGET = 0.05 * MIST;
const CLAIM_BUDGET = 0.02 * MIST;

export function publishTx(sender: string): Transaction {
  const tx = new Transaction();
  tx.setGasBudget(PUBLISH_BUDGET);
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
