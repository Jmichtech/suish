import { YetiMark } from "../../components/YetiMark";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, ArrowUpRight, History, Loader2, Lock, MessageCircle, SendHorizontal, Sparkles, SquarePen, Trash2, X } from "lucide-react";
import { Sheet } from "../../components/Sheet";
import { useYetiHistory, type ChatMsg } from "./history";
import { useWallet } from "../../wallet/WalletProvider";
import { useNetwork } from "../../wallet/network";
import { usePortfolio } from "../../hooks/usePortfolio";
import { useStakes } from "../earn/NativeStaking";
import { swapLink } from "../HomeView";
import { formatAmount } from "../../lib/format";
import type { PerpetualsAccount } from "../../lib/aftermathPerps";
import { fetchMarketContext, parseReply, symbolToType, walletContext, type YetiAction } from "./context";
import { api } from "../../lib/api";

const TRADE_SUGGESTIONS = ["What's this market doing?", "Explain funding simply", "How much should I risk?", "Long vs short — what's the catch?"];
const SUGGESTIONS = [
  "What's in my wallet?",
  "Swap half my SUI to USDC",
  "Liquid or native staking — which fits me?",
  "SUI price on DeepBook vs spot?",
  "Explain perps vs margin simply",
  "Buy some $LOFI",
];

/**
 * Ask Yeti chat. `page` fills the Yeti tab; `panel` fits a side panel or drawer (e.g. beside
 * the Trade chart), with `extraContext` telling Yeti what the user is looking at.
 */
export function AskYeti({ goTo, variant = "page", extraContext, onClose }: { goTo: (t: string) => void; variant?: "page" | "panel"; extraContext?: () => string; onClose?: () => void }) {
  const panel = variant === "panel";
  const { active } = useWallet();
  const { network } = useNetwork();
  const queryClient = useQueryClient();
  const portfolio = usePortfolio();
  const stakes = useStakes();
  const address = active?.address ?? "";

  const history = useYetiHistory(address);
  const { messages, setMessages } = history;
  const [showHistory, setShowHistory] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  useEffect(() => {
    if (!showHistory) setConfirmClear(false);
  }, [showHistory]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: panel ? "nearest" : "end" });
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
    const screen = extraContext?.();
    return [wallet, market.data, screen ? `What the user is looking at right now:\n${screen}` : ""].filter(Boolean).join("\n") + note;
  };

  const send = async (text: string) => {
    const content = text.trim();
    if (!content || pending || !history.ready) return;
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
    <div className={panel ? "flex h-full min-h-0 flex-col" : "flex min-h-[calc(100vh-11rem)] flex-col"}>
      <div className={`flex items-center justify-between ${panel ? "mb-3 shrink-0" : "mb-4"}`}>
        <div className="flex items-center gap-3">
          <YetiMark size={panel ? 38 : 46} badge="chat" />
          <div>
            <h1 className={panel ? "font-semibold" : "text-xl font-semibold"}>Ask Yeti</h1>
            <p className="text-xs text-muted-foreground">{panel ? "Sees your market. You always sign." : "Your wallet, in plain words. You always sign."}</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={() => setShowHistory(true)} className="flex h-9 w-9 items-center justify-center rounded-full bg-card/80 text-muted-foreground hover:text-foreground border border-white/10" aria-label="Chat history" title="History">
            <History className="h-4 w-4" />
          </button>
          <button
            onClick={() => {
              history.newChat();
              setError(null);
            }}
            disabled={messages.length === 0}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-card/80 text-muted-foreground hover:text-foreground disabled:opacity-40 border border-white/10"
            aria-label="New chat"
            title="New chat"
          >
            <SquarePen className="h-4 w-4" />
          </button>
          {onClose && (
            <button onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full bg-card/80 text-muted-foreground hover:text-foreground border border-white/10" aria-label="Close Yeti" title="Close">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className={panel ? "min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pr-1" : "flex-1 space-y-3"}>
        {messages.length === 0 && (
          <div className="rounded-3xl bg-card/60 p-4 border border-white/10">
            <p className="text-sm">
              Hey, I'm Yeti ❄️ Ask me about your balances, prices on DeepBook, staking or trading — or tell me what to do and I'll set it up for you to review.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {(panel ? TRADE_SUGGESTIONS : SUGGESTIONS).map((s) => (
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
            <div key={i} className="flex items-end justify-start gap-2">
              <YetiMark size={26} className="mb-0.5" />
              <div className="max-w-[85%] space-y-2">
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
        className={`${panel ? "mt-3 shrink-0" : "sticky bottom-[calc(6rem+env(safe-area-inset-bottom))] mt-4"} flex items-center gap-2 rounded-2xl border bg-background/90 p-1.5 backdrop-blur`}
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
      <p className={`mt-2 text-center text-[10px] text-muted-foreground ${panel ? "shrink-0" : ""}`}>Yeti can be wrong. Not financial advice. Never share your recovery phrase.</p>

      <Sheet open={showHistory} title="Chat history" onClose={() => setShowHistory(false)}>
        <p className="mb-3 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Lock className="h-3.5 w-3.5" /> Encrypted on this device, for this account only.
        </p>
        {history.chats.length === 0 ? (
          <p className="rounded-2xl bg-background/40 p-5 text-center text-sm text-muted-foreground">No chats yet.</p>
        ) : (
          <ul className="-mx-2">
            {history.chats.map((c) => (
              <li key={c.id} className={`flex items-center gap-1 rounded-2xl pr-1 ${c.id === history.active?.id ? "bg-accent/50" : "hover:bg-accent/30"}`}>
                <button
                  onClick={() => {
                    history.openChat(c.id);
                    setError(null);
                    setShowHistory(false);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2.5 text-left"
                >
                  <MessageCircle className="h-4 w-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{c.title}</span>
                    <span className="block text-xs text-muted-foreground">
                      {timeAgo(c.updatedAt)} · {c.messages.length} message{c.messages.length === 1 ? "" : "s"}
                    </span>
                  </span>
                </button>
                <button onClick={() => history.deleteChat(c.id)} className="rounded-full p-2 text-muted-foreground hover:bg-destructive/15 hover:text-destructive" aria-label={`Delete ${c.title}`}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {history.chats.length > 0 && (
          <button
            onClick={() => {
              if (confirmClear) {
                history.clearAll();
                setConfirmClear(false);
                setShowHistory(false);
              } else setConfirmClear(true);
            }}
            className={`mt-4 w-full rounded-full py-2.5 text-sm font-medium ${confirmClear ? "bg-destructive text-destructive-foreground" : "bg-accent text-muted-foreground"}`}
          >
            {confirmClear ? "Tap again to delete all chats" : "Clear history"}
          </button>
        )}
      </Sheet>
    </div>
  );
}

function timeAgo(t: number) {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  return new Date(t).toLocaleDateString();
}
