/**
 * Demo mode: a practice wallet with sample money, for judges and first-time visitors.
 * Live market data (prices, quotes, charts, rounds) stays real. Only this wallet's own data is sample
 * data, and nothing is ever signed or sent: the transaction preview ends with "Demo: nothing was signed".
 * The demo key is a throwaway that lives only in this browser tab and never holds funds.
 */
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { normalizeStructTag } from "@mysten/sui/utils";
import type { TxPreview } from "../wallet/txReview";
import type { TxNote } from "../lib/txNotes";

const FLAG = "suish.demo";
const KEY = "suish.demoKey";

export function isDemo(): boolean {
  try {
    return localStorage.getItem(FLAG) === "1";
  } catch {
    return false;
  }
}

export function enterDemo() {
  try {
    localStorage.setItem(FLAG, "1");
  } catch {
    /* ignore */
  }
  location.hash = "#home";
  location.reload();
}

export function exitDemo() {
  try {
    localStorage.removeItem(FLAG);
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  location.hash = "";
  location.reload();
}

let kp: Ed25519Keypair | null = null;
export function demoKeypair(): Ed25519Keypair {
  if (kp) return kp;
  try {
    const saved = sessionStorage.getItem(KEY);
    if (saved) return (kp = Ed25519Keypair.fromSecretKey(saved));
  } catch {
    /* fall through */
  }
  kp = Ed25519Keypair.generate();
  try {
    sessionStorage.setItem(KEY, kp.getSecretKey());
  } catch {
    /* ignore */
  }
  return kp;
}

export const DEMO_ACCOUNT_ID = "demo";

// ── Sample data (real coin types, so live prices and logos load) ──────────────
export const T = {
  SUI: normalizeStructTag("0x2::sui::SUI"),
  USDC: normalizeStructTag("0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC"),
  DEEP: normalizeStructTag("0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP"),
  WAL: normalizeStructTag("0x356a26eb9e012a68958082340d4c4116e7f55615cf27affcff209cf0ae544f59::wal::WAL"),
  LOFI: normalizeStructTag("0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI"),
};

/** Decimals of the sample coins, used if on-chain metadata can't be read. */
export const KNOWN_DECIMALS: Record<string, number> = { [T.SUI]: 9, [T.USDC]: 6, [T.DEEP]: 6, [T.WAL]: 9, [T.LOFI]: 9 };

/** Raw balances for the sample wallet. */
export const DEMO_BALANCES: { coinType: string; balance: string }[] = [
  { coinType: T.SUI, balance: "41270000000" }, // 41.27 SUI
  { coinType: T.USDC, balance: "128500000" }, // 128.5 USDC
  { coinType: T.DEEP, balance: "900000000" }, // 900 DEEP
  { coinType: T.WAL, balance: "14200000000" }, // 14.2 WAL
  { coinType: T.LOFI, balance: "250000000000000" }, // 250,000 LOFI
];

const OTHER = "0x7b1e3a5c9d0f2e4a6b8c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a";

export function demoActivity() {
  const now = Date.now();
  return [
    { digest: "demo-send", timestampMs: now - 12 * 60e3, success: true, kind: "sent" as const, changes: [{ coinType: T.USDC, amount: -1_500_000n }], counterparty: OTHER },
    { digest: "demo-swap", timestampMs: now - 3600e3, success: true, kind: "swap" as const, changes: [{ coinType: T.SUI, amount: -2_000_000_000n }, { coinType: T.USDC, amount: 6_830_000n }], counterparty: null },
    { digest: "demo-recv", timestampMs: now - 5 * 3600e3, success: true, kind: "received" as const, changes: [{ coinType: T.SUI, amount: 5_000_000_000n }], counterparty: OTHER },
    { digest: "demo-stake", timestampMs: now - 26 * 3600e3, success: true, kind: "stake" as const, changes: [{ coinType: T.SUI, amount: -10_000_000_000n }], counterparty: null },
    { digest: "demo-recv2", timestampMs: now - 50 * 3600e3, success: true, kind: "received" as const, changes: [{ coinType: T.USDC, amount: 67_000_000n }], counterparty: OTHER },
  ];
}

export function isDemoDigest(d: string) {
  return d.startsWith("demo-");
}

/** A receipt for one of the sample transactions. */
export function demoReceipt(digest: string, network: "mainnet" | "testnet", me: string) {
  const a = demoActivity().find((x) => x.digest === digest) ?? demoActivity()[1];
  const fee = { net: 2_145_880n, computation: 1_000_000n, storage: 3_998_800n, rebate: 2_852_920n };
  const incoming = a.kind === "received";
  return {
    digest,
    network,
    timestampMs: a.timestampMs,
    checkpoint: "214773091",
    epoch: "1003",
    success: true,
    error: null,
    sender: incoming ? OTHER : me.toLowerCase(),
    feePayer: incoming ? OTHER : me.toLowerCase(),
    fee,
    kind: (a.kind === "swap" ? "swap" : a.kind === "sent" ? "sent" : a.kind === "stake" ? "stake" : "received") as "swap" | "sent" | "stake" | "received",
    mine: a.changes,
    recipients: a.kind === "sent" ? [{ address: OTHER, coinType: a.changes[0].coinType, amount: -a.changes[0].amount }] : [],
    calls: a.kind === "swap" ? [{ pkg: "0x33ec64e9bb369bf045ddc198c81adbf2acab424da37465d95296ee02045d2b17", module: "router", fn: "swap" }] : [],
    eventCount: a.kind === "swap" ? 6 : 1,
    note: a.kind === "swap" ? { title: "Swap", via: "Aftermath router", detail: "Route: Cetus + DeepBook" } : null,
  };
}

/** Sample perps account: one BTC long. */
export function demoPerpsAccount() {
  return {
    cap: {},
    account: {
      account: {
        totalEquityUsd: 152.34,
        availableCollateralUsd: 98.1,
        totalUnrealizedPnlUsd: 7.42,
        availableCollateral: 98.1,
        positions: [],
      },
    },
  };
}

/** Yeti Connect owner calls, answered with a sample agent and one request waiting. */
export async function demoOwnerCall(action: string): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 250));
  const now = Date.now();
  const policy = { tokens: [T.SUI, T.USDC], maxUsdPerRequest: 25, maxUsdPerDay: 100, maxSlippageBps: 100, allowSend: false, sendTo: [] };
  const agent = { id: "ak_demo", label: "My trading agent", maxSlippageBps: 100 };
  if (action === "list_keys")
    return {
      keys: [
        { id: "ak_demo", label: "My trading agent", policy, createdAt: new Date(now - 3600e3).toISOString(), expiresAt: new Date(now + 20 * 3600e3).toISOString(), lastUsedAt: new Date(now - 60e3).toISOString(), status: "active" },
      ],
    };
  if (action === "list_requests")
    return {
      symbols: { [T.SUI]: "SUI", [T.USDC]: "USDC" },
      requests: [
        {
          id: "rq_demo",
          kind: "swap",
          intent: { kind: "swap", tokenIn: T.SUI, tokenOut: T.USDC, amount: "2", decimals: 9, slippageBps: 50, reason: "SUI is up today. Taking some profit into USDC, as you asked." },
          usd: 6.84,
          status: "pending",
          digest: null,
          error: null,
          createdAt: new Date(now - 90e3).toISOString(),
          expiresAt: new Date(now + 13 * 60e3).toISOString(),
          agent,
        },
      ],
    };
  if (action === "create_key") return { id: "ak_demo2", credential: "suish_ak_DEMO-not-a-real-key", label: "Demo key", policy };
  return { ok: true };
}

export interface DemoFlow {
  /** What the screen would move, so the demo preview can show it. */
  changes?: { coinType: string; amount: bigint }[];
}

/** The preview shown in demo mode instead of a real simulation (the demo wallet holds nothing on-chain). */
export function demoPreview(opts?: { note?: TxNote; demo?: DemoFlow }): TxPreview {
  return {
    ok: true,
    changes: opts?.demo?.changes ?? [],
    feeSui: 0.0031,
    objectsOut: [],
    unexpected: [],
    strict: false,
    note: opts?.note,
    demo: true,
  };
}

// ── "Nothing was signed" notice ─────────────────────────────────────────────
type Listener = (msg: string) => void;
const listeners = new Set<Listener>();
export function onDemoNotice(l: Listener) {
  listeners.add(l);
  return () => void listeners.delete(l);
}
export function demoNotice(msg = "Demo: nothing was signed or sent. Create a wallet to do it for real.") {
  listeners.forEach((l) => l(msg));
}
