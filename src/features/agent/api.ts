/**
 * Yeti Connect, wallet side: owner calls to /api/agent, each signed by the active Sui key
 * (signing a personal message is local and free; nothing goes on-chain).
 */
import { demoOwnerCall, isDemo } from "../../demo/demo";
import type { Keypair } from "@mysten/sui/cryptography";
import { api } from "../../lib/api";

export const MCP_URL = "https://suish.vercel.app/api/mcp";

export interface AgentPolicy {
  tokens: string[];
  maxUsdPerRequest: number;
  maxUsdPerDay: number;
  maxSlippageBps: number;
  allowSend: boolean;
  sendTo: string[];
}

export interface AgentKey {
  id: string;
  label: string;
  policy: AgentPolicy;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  status: "active" | "expired" | "revoked";
}

export type AgentIntent =
  | { kind: "swap"; tokenIn: string; tokenOut: string; amount: string; decimals: number; slippageBps: number; reason?: string }
  | { kind: "send"; coinType: string; to: string; amount: string; decimals: number; reason?: string };

export interface AgentRequest {
  id: string;
  kind: "swap" | "send";
  intent: AgentIntent;
  usd: number;
  status: "pending" | "executed" | "rejected" | "failed" | "expired";
  digest: string | null;
  error: string | null;
  createdAt: string;
  expiresAt: string;
  agent: { id: string; label: string; maxSlippageBps: number };
}

const sha256 = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, "0")).join("");
/** Must match server/agentCore.ts ownerMessage. */
const ownerMessage = (action: string, address: string, time: number, payloadHash: string) => `Suish · Yeti Connect\naction: ${action}\naddress: ${address}\ntime: ${time}\npayload: ${payloadHash}`;

export async function ownerCall<T>(keypair: Keypair, action: string, payload: Record<string, unknown> = {}): Promise<T> {
  if (isDemo()) return (await demoOwnerCall(action)) as T;
  const address = keypair.toSuiAddress();
  const time = Date.now();
  const body = JSON.stringify(payload);
  const { signature } = await keypair.signPersonalMessage(new TextEncoder().encode(ownerMessage(action, address, time, await sha256(body))));
  const res = await fetch(api("/api/agent"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, address, time, payload: body, signature }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`);
  return data as T;
}

/** Remember locally whether this account uses Yeti Connect, so the inbox only polls when needed. */
const FLAG = (addr: string) => `suish.agentKeys.${addr}`;
export const usesConnect = (addr: string) => {
  if (isDemo()) return true;
  try {
    return localStorage.getItem(FLAG(addr)) === "1";
  } catch {
    return false;
  }
};
export const setUsesConnect = (addr: string, on: boolean) => {
  try {
    if (on) localStorage.setItem(FLAG(addr), "1");
    else localStorage.removeItem(FLAG(addr));
  } catch {
    /* ignore */
  }
};
