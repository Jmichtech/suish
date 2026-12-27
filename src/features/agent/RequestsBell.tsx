/** Small, eagerly loaded part of Yeti Connect: the request poll, the header bell and the toast. */
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { normalizeStructTag } from "@mysten/sui/utils";
import { Bot, X } from "lucide-react";
import { useWallet } from "../../wallet/WalletProvider";
import { shortAddress } from "../../lib/format";
import { ownerCall, type AgentRequest } from "./api";

/** Shared poll of this wallet's agent requests (used by the page, the header bell and the toast). */
export function useAgentRequests(enabled: boolean) {
  const wallet = useWallet();
  const addr = wallet.active?.address;
  return useQuery({
    queryKey: ["agent-requests", addr],
    enabled: enabled && !!addr,
    refetchInterval: 8_000,
    queryFn: () => ownerCall<{ requests: AgentRequest[]; symbols: Record<string, string> }>(wallet.getActiveKeypair(), "list_requests"),
  });
}

export const sym = (symbols: Record<string, string>, t: string) => symbols[t] ?? symbols[safeNorm(t)] ?? t.split("::").pop();
export function safeNorm(t: string) {
  try {
    return normalizeStructTag(t);
  } catch {
    return t;
  }
}
export const describeRequest = (r: AgentRequest, symbols: Record<string, string>) =>
  r.intent.kind === "swap"
    ? `Swap ${r.intent.amount} ${sym(symbols, r.intent.tokenIn)} → ${sym(symbols, r.intent.tokenOut)}`
    : `Send ${r.intent.amount} ${sym(symbols, r.intent.coinType)} to ${shortAddress(r.intent.to)}`;

/** Header bell + a toast when a new agent request arrives. Polls only when this account uses Yeti Connect. */
export function AgentRequestsBell({ enabled, onOpen }: { enabled: boolean; onOpen: () => void }) {
  const q = useAgentRequests(enabled);
  const pending = q.data?.requests.filter((r) => r.status === "pending") ?? [];
  const seen = useRef<Set<string> | null>(null);
  const [toast, setToast] = useState<AgentRequest | null>(null);
  useEffect(() => {
    if (!q.data) return;
    if (!seen.current) {
      seen.current = new Set(pending.map((r) => r.id)); // don't toast what was already waiting
      return;
    }
    const fresh = pending.find((r) => !seen.current!.has(r.id));
    pending.forEach((r) => seen.current!.add(r.id));
    if (fresh) setToast(fresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 9000);
    return () => clearTimeout(t);
  }, [toast]);
  if (!enabled) return null;
  return (
    <>
      <button onClick={onOpen} aria-label={`Agent requests${pending.length ? ` (${pending.length} waiting)` : ""}`} title="Yeti Connect requests" className="relative flex h-10 w-10 items-center justify-center rounded-full bg-card/80 text-muted-foreground hover:text-foreground border border-white/10">
        <Bot className="h-5 w-5" />
        {pending.length > 0 && <span className="absolute -top-0.5 -right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">{pending.length}</span>}
      </button>
      {toast && (
        <div className="suish-page fixed right-4 bottom-24 z-[70] w-[min(360px,calc(100vw-2rem))] rounded-2xl border border-primary/30 bg-card/95 p-3 shadow-2xl backdrop-blur lg:bottom-6">
          <div className="flex items-start gap-2">
            <Bot className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{toast.agent.label} asks</p>
              <p className="truncate text-sm text-muted-foreground">{describeRequest(toast, q.data?.symbols ?? {})}</p>
            </div>
            <button onClick={() => setToast(null)} aria-label="Dismiss" className="rounded-full p-1 text-muted-foreground hover:bg-accent">
              <X className="h-4 w-4" />
            </button>
          </div>
          <button
            onClick={() => {
              setToast(null);
              onOpen();
            }}
            className="mt-2 w-full rounded-full bg-primary py-2 text-sm font-bold text-primary-foreground"
          >
            Review
          </button>
        </div>
      )}
    </>
  );
}
