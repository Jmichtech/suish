import { bcs } from "@mysten/sui/bcs";
import { isDemo } from "../demo/demo";
import { normalizeSuiAddress } from "@mysten/sui/utils";
import { Transaction, coinWithBalance } from "@mysten/sui/transactions";
import type { SuiGrpcClient } from "@mysten/sui/grpc";

export const MIN_STAKE_SUI = 1;
export const STAKED_SUI_TYPE = "0x3::staking_pool::StakedSui";

export interface ValidatorInfo {
  address: string;
  name: string;
  imageUrl: string | null;
  poolId: string;
  commission: number; // fraction, e.g. 0.02
  stakeSui: number;
  apy: number; // estimated fraction
}

export interface NetworkStaking {
  epoch: number;
  epochDurationMs: number;
  epochStartMs: number;
  totalStakeSui: number;
  baseApy: number;
  validators: ValidatorInfo[];
}

const MIST = 1e9;

/**
 * Active validators plus an estimated APY.
 * APY ≈ (stake subsidy per epoch × epochs per year) / total stake, minus each validator's commission.
 * Gas fees add a little on top, so this is a conservative estimate.
 */
export async function fetchNetworkStaking(client: SuiGrpcClient): Promise<NetworkStaking> {
  const { response } = await client.ledgerService.getEpoch({
    readMask: {
      paths: [
        "epoch",
        "start",
        "system_state.validators.active_validators",
        "system_state.validators.total_stake",
        "system_state.stake_subsidy",
        "system_state.parameters",
      ],
    },
  });
  const epoch = response.epoch;
  const ss = epoch?.systemState;
  const vs = ss?.validators;
  const totalStake = Number(vs?.totalStake ?? 0n) / MIST;
  const epochDurationMs = Number(ss?.parameters?.epochDurationMs ?? 86_400_000n);
  const subsidyPerEpoch = Number(ss?.stakeSubsidy?.currentDistributionAmount ?? 0n) / MIST;
  const epochsPerYear = (365 * 86_400_000) / epochDurationMs;
  const baseApy = totalStake > 0 ? (subsidyPerEpoch * epochsPerYear) / totalStake : 0;
  const startSeconds = Number(epoch?.start?.seconds ?? 0n);

  const validators: ValidatorInfo[] = (vs?.activeValidators ?? [])
    .filter((v) => v.address && v.stakingPool?.id)
    .map((v) => {
      const commission = Number(v.commissionRate ?? 0n) / 10_000;
      return {
        address: normalizeSuiAddress(v.address!),
        name: v.name || "Unnamed validator",
        imageUrl: v.imageUrl || null,
        poolId: normalizeSuiAddress(v.stakingPool!.id!),
        commission,
        stakeSui: Number(v.stakingPool?.suiBalance ?? 0n) / MIST,
        apy: baseApy * (1 - commission),
      };
    })
    .sort((a, b) => b.apy - a.apy || b.stakeSui - a.stakeSui);

  return {
    epoch: Number(epoch?.epoch ?? 0n),
    epochDurationMs,
    epochStartMs: startSeconds * 1000,
    totalStakeSui: totalStake,
    baseApy,
    validators,
  };
}

const StakedSuiBcs = bcs.struct("StakedSui", {
  id: bcs.Address,
  pool_id: bcs.Address,
  stake_activation_epoch: bcs.u64(),
  principal: bcs.u64(),
});

export interface StakePosition {
  objectId: string;
  poolId: string;
  activationEpoch: number;
  principalSui: number;
}

export async function fetchStakes(client: SuiGrpcClient, owner: string): Promise<StakePosition[]> {
  if (isDemo()) return [];
  const out: StakePosition[] = [];
  let cursor: string | null = null;
  do {
    const page: Awaited<ReturnType<typeof client.core.listOwnedObjects<{ content: true }>>> = await client.core.listOwnedObjects({
      owner,
      type: STAKED_SUI_TYPE,
      cursor,
      include: { content: true },
    });
    for (const obj of page.objects) {
      if (!obj.content) continue;
      const s = StakedSuiBcs.parse(obj.content);
      out.push({
        objectId: obj.objectId,
        poolId: normalizeSuiAddress(s.pool_id),
        activationEpoch: Number(s.stake_activation_epoch),
        principalSui: Number(s.principal) / MIST,
      });
    }
    cursor = page.hasNextPage ? page.cursor : null;
  } while (cursor);
  return out;
}

export function stakeTx(validator: string, amountMist: bigint): Transaction {
  const tx = new Transaction();
  tx.moveCall({
    target: "0x3::sui_system::request_add_stake",
    arguments: [tx.object.system(), coinWithBalance({ balance: amountMist }), tx.pure.address(validator)],
  });
  return tx;
}

export function unstakeTx(stakedSuiId: string): Transaction {
  const tx = new Transaction();
  tx.moveCall({
    target: "0x3::sui_system::request_withdraw_stake",
    arguments: [tx.object.system(), tx.object(stakedSuiId)],
  });
  return tx;
}

/** Rough rewards estimate: principal × APY × time active. Actual rewards are paid on unstake. */
export function estimateRewards(position: StakePosition, apy: number, currentEpoch: number, epochDurationMs: number): number {
  const epochsActive = Math.max(0, currentEpoch - position.activationEpoch);
  const years = (epochsActive * epochDurationMs) / (365 * 86_400_000);
  return position.principalSui * apy * years;
}
