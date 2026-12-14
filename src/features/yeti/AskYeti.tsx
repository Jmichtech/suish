import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, ArrowUpRight, Loader2, RotateCcw, SendHorizontal, Snowflake, Sparkles } from "lucide-react";
import { useWallet } from "../../wallet/WalletProvider";
import { useNetwork } from "../../wallet/network";
import { usePortfolio } from "../../hooks/usePortfolio";
import { useStakes } from "../earn/NativeStaking";
import { swapLink } from "../HomeView";
import { formatAmount } from "../../lib/format";
import type { PerpetualsAccount } from "../../lib/aftermathPerps";
import { fetchMarketContext, parseReply, symbolToType, walletContext, type YetiAction } from "./context";
import { api } from "../../lib/api";

type ChatMsg = { role: "user" | "assistant"; content: string };

const STORE = "suish.yeti.chat.v1";
const SUGGESTIONS = [
  "What's in my wallet?",
  "Swap half my SUI to USDC",
  "Liquid or native staking — which fits me?",
  "SUI price on DeepBook vs spot?",
  "Explain perps vs margin simply",
  "Buy some $LOFI",
];

function loadChat(address: string): ChatMsg[] {
  try {
    const all = JSON.parse(sessionStorage.getItem(STORE) || "{}");
    return Array.isArray(all[address]) ? all[address] : [];
  } catch {
    return [];
  }
}
function saveChat(address: string, msgs: ChatMsg[]) {
  try {
    const all = JSON.parse(sessionStorage.getItem(STORE) || "{}");
    all[address] = msgs.slice(-30);
    sessionStorage.setItem(STORE, JSON.stringify(all));
  } catch {
    /* storage unavailable — chat just won't survive a reload */
  }
}

export function AskYeti({ goTo }: { goTo: (t: string) => void }) {
  const { active } = useWallet();
  const { network } = useNetwork();
  const queryClient = useQueryClient();
  const portfolio = usePortfolio();
  const stakes = useStakes();
  const address = active?.address ?? "";

  const [messages, setMessages] = useState<ChatMsg[]>(() => loadChat(address));
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    saveChat(address, messages);
  }, [address, messages]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, pending]);

  const market = useQuery({
    queryKey: ["yeti-market", address],
    enabled: !!address && network === "mainnet",
    staleTime: 60_000,
    queryFn: () => fetchMarketContext(address),
  });

  const holdings = useMemo(() => portfolio.data ?? [], [portfolio.data]);

  const buildContext = () => {
    const perps = queryClient.getQueryData<{ account: PerpetualsAccount | null }>(["af-account", address]);
    const stakedSui = (stakes.data ?? []).reduce((s, p) => s + p.principalSui, 0);
    const wallet = walletContext({
      network,
      address,
      holdings,
      stakedSui,
      perpsEquityUsd: perps?.account ? perps.account.account.totalEquityUsd : null,
    });
    const note = network === "mainnet" ? "" : "\nNote: on testnet, swaps/trade/prices are mainnet-only features.";
    return [wallet, market.data].filter(Boolean).join("\n") + note;
  };

  const send = async (text: string) => {
    const content = text.trim();
    if (!content || pending) return;
    const next: ChatMsg[] = [...messages, { role: "user", content }];
    setMessages(next);
    setInput("");
    setError(null);
    setPending(true);
    try {
      const res = await fetch(api("/api/yeti"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: next.slice(-16), context: buildContext() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.reply) {
        throw new Error(
          data.error === "not_configured"
            ? "Yeti isn't switched on yet — the AI key hasn't been added to the server."
            : res.status === 404
              ? "Yeti's server isn't reachable here (it runs on the deployed site)."
              : data.error || "Yeti couldn't answer. Try again.",
        );
      }
      setMessages([...next, { role: "assistant", content: data.reply }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Yeti couldn't answer. Try again.");
    } finally {
      setPending(false);
    }
  };

  const runAction = (a: YetiAction) => {
    if (a.type === "open") return goTo(a.tab);
    if (a.type === "swap") {
      const from = symbolToType(a.from, holdings);
      const to = symbolToType(a.to, holdings);
      if (!from || !to) return setError(`I don't know the token ${!from ? a.from : a.to}. Pick it in Swap instead.`);
      return goTo(swapLink(from, to) + (a.amount ? `&amount=${a.amount}` : ""));
    }
    const token = symbolToType(a.token, holdings);
    if (!token) return setError(`I don't know the token ${a.token}.`);
    const q = new URLSearchParams({ send: token, to: a.to, ...(a.amount ? { amount: a.amount } : {}) });
    goTo(`home?${q.toString()}`);
  };

  const actionLabel = (a: YetiAction) =>
    a.type === "swap"
      ? `Swap ${a.amount ? `${formatAmount(Number(a.amount))} ` : ""}${a.from} → ${a.to}`
      : a.type === "send"
        ? `Send ${a.amount ? `${formatAmount(Number(a.amount))} ` : ""}${a.token} to ${a.to.length > 16 ? `${a.to.slice(0, 6)}…${a.to.slice(-4)}` : a.to}`
        : `Open ${a.tab[0].toUpperCase()}${a.tab.slice(1)}`;

  return (
    <div className="flex min-h-[calc(100vh-11rem)] flex-col">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-2xl bg-primary/15 p-2.5 text-primary">
            <Snowflake className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-semibold">Ask Yeti</h1>
            <p className="text-xs text-muted-foreground">Your wallet, in plain words. You always sign.</p>
          </div>
        </div>
        {messages.length > 0 && (
          <button onClick={() => setMessages([])} className="rounded-full p-2 text-muted-foreground hover:bg-accent" aria-label="New chat">
            <RotateCcw className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="flex-1 space-y-3">
        {messages.length === 0 && (
          <div className="rounded-2xl border bg-card/60 p-4">
            <p className="text-sm">
              Hey, I'm Yeti ❄️ Ask me about your balances, prices on DeepBook, staking or trading — or tell me what to do and I'll set it up for you to review.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => send(s)} className="rounded-full border bg-accent/60 px-3 py-1.5 text-xs hover:border-primary hover:text-primary">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, i) => {
          if (m.role === "user")
            return (
              <div key={i} className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm whitespace-pre-wrap text-primary-foreground">{m.content}</div>
              </div>
            );
          const { text, actions } = parseReply(m.content);
          return (
            <div key={i} className="flex justify-start">
              <div className="max-w-[90%] space-y-2">
                {text && <div className="rounded-2xl rounded-bl-md border bg-card/80 px-3.5 py-2 text-sm whitespace-pre-wrap">{text}</div>}
                {actions.map((a, j) => (
                  <button
                    key={j}
                    onClick={() => runAction(a)}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary/10 px-3.5 py-2.5 text-sm font-medium text-primary hover:bg-primary/20"
                  >
                    <span className="flex items-center gap-2">
                      {a.type === "swap" ? <ArrowLeftRight className="h-4 w-4" /> : a.type === "send" ? <ArrowUpRight className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
                      {actionLabel(a)}
                    </span>
                    <span className="text-xs opacity-70">Review</span>
                  </button>
                ))}
              </div>
            </div>
          );
        })}

        {pending && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Yeti is thinking…
          </div>
        )}
        {error && <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2 text-sm text-destructive">{error}</div>}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] mt-4 flex items-center gap-2 rounded-2xl border bg-background/90 p-1.5 backdrop-blur"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask Yeti anything…"
          maxLength={2000}
          className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted-foreground"
        />
        <button type="submit" disabled={!input.trim() || pending} className="rounded-xl bg-primary p-2.5 text-primary-foreground disabled:opacity-40" aria-label="Send">
          <SendHorizontal className="h-4 w-4" />
        </button>
      </form>
      <p className="mt-2 text-center text-[10px] text-muted-foreground">Yeti can be wrong. Not financial advice. Never share your recovery phrase.</p>
    </div>
  );
}
