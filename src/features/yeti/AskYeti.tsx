import { YetiMark } from "../../components/YetiMark";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createPortal } from "react-dom";
import { ArrowLeftRight, ArrowUpRight, History, Loader2, Lock, PanelLeftClose, PanelLeftOpen, SendHorizontal, Sparkles, SquarePen, X } from "lucide-react";
import { HistoryDrawer, HistoryList, type HistoryApi } from "./ChatHistory";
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
  const wide = useWide();
  const desk = wide && !panel;
  const [railOpen, setRailOpen] = useState(() => {
    try {
      return localStorage.getItem("suish.yetiRail") !== "0";
    } catch {
      return true;
    }
  });
  const setRail = (v: boolean) => {
    setRailOpen(v);
    try {
      localStorage.setItem("suish.yetiRail", v ? "1" : "0");
    } catch {
      /* ignore */
    }
  };
  const { active } = useWallet();
  const { network } = useNetwork();
  const queryClient = useQueryClient();
  const portfolio = usePortfolio();
  const stakes = useStakes();
  const address = active?.address ?? "";

  const history = useYetiHistory(address);
  const { messages, setMessages } = history;
  const [showHistory, setShowHistory] = useState(false);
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

  const historyApi: HistoryApi = {
    chats: history.chats,
    activeId: history.active?.id ?? null,
    open: (id) => {
      history.openChat(id);
      setError(null);
    },
    remove: (id) => history.deleteChat(id),
    clearAll: () => history.clearAll(),
    newChat: () => {
      history.newChat();
      setError(null);
    },
  };
  const closeHistory = useCallback(() => setShowHistory(false), []);

  const actionLabel = (a: YetiAction) =>
    a.type === "swap"
      ? `Swap ${a.amount ? `${formatAmount(Number(a.amount))} ` : ""}${a.from} → ${a.to}`
      : a.type === "send"
        ? `Send ${a.amount ? `${formatAmount(Number(a.amount))} ` : ""}${a.token} to ${a.to.length > 16 ? `${a.to.slice(0, 6)}…${a.to.slice(-4)}` : a.to}`
        : `Open ${a.tab[0].toUpperCase()}${a.tab.slice(1)}`;

  const suggestions = panel ? TRADE_SUGGESTIONS : SUGGESTIONS;

  const bubbles = (
    <>
      {messages.map((m, i) => {
        if (m.role === "user")
          return (
            <div key={i} className="flex justify-end">
              <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm whitespace-pre-wrap text-primary-foreground">{m.content}</div>
            </div>
          );
        const { text, actions } = parseReply(m.content);
        return (
          <div key={i} className="flex items-start gap-2.5">
            <YetiMark size={26} className="mt-0.5 shrink-0" />
            <div className="min-w-0 max-w-[85%] space-y-2">
              {text && <div className={desk ? "pt-0.5 text-[15px] leading-relaxed whitespace-pre-wrap" : "rounded-2xl rounded-bl-md border bg-card px-3.5 py-2 text-sm whitespace-pre-wrap"}>{text}</div>}
              {actions.map((a, j) => (
                <button
                  key={j}
                  onClick={() => runAction(a)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl bg-primary px-3.5 py-2.5 text-sm font-medium text-primary-foreground active:scale-[0.99]"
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
      {error && <div className="rounded-xl bg-accent px-3.5 py-2 text-sm text-destructive-foreground">{error}</div>}
      <div ref={endRef} />
    </>
  );

  const composer = (cls: string, big = false) => (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send(input);
      }}
      className={`flex items-center gap-2 rounded-2xl border bg-card p-1.5 ${cls}`}
    >
      <input
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder="Ask Yeti anything…"
        maxLength={2000}
        autoFocus={desk}
        className={`min-w-0 flex-1 bg-transparent px-3 outline-none placeholder:text-muted-foreground ${big ? "py-3 text-base" : "py-2 text-sm"}`}
      />
      <button type="submit" disabled={!input.trim() || pending} className={`rounded-xl bg-primary text-primary-foreground disabled:opacity-40 ${big ? "p-3" : "p-2.5"}`} aria-label="Send">
        <SendHorizontal className="h-4 w-4" />
      </button>
    </form>
  );
  const disclaimer = <p className="mt-2 shrink-0 text-center text-[10px] text-muted-foreground">Yeti can be wrong. Not financial advice. Never share your recovery phrase.</p>;

  /* ---------- Desktop: a full-height chat workspace beside the app sidebar ---------- */
  if (desk) {
    const title = history.active?.title;
    return createPortal(
      <div className="fixed top-16 right-0 bottom-0 left-64 z-30 flex">
        <aside className={`flex shrink-0 flex-col border-r border-border bg-card transition-[width] duration-200 ${railOpen ? "w-72" : "w-0 overflow-hidden border-r-0"}`} aria-label="Chat history">
          <div className="flex h-full w-72 flex-col px-3 pt-3 pb-4">
            <HistoryList
              api={historyApi}
              flat
              header={
                <div className="flex shrink-0 items-center justify-between px-1 pb-2">
                  <span className="flex items-center gap-2.5">
                    <YetiMark size={30} badge="chat" />
                    <span className="font-semibold">Ask Yeti</span>
                  </span>
                  <button onClick={() => setRail(false)} className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Hide chats" title="Hide chats">
                    <PanelLeftClose className="h-4 w-4" />
                  </button>
                </div>
              }
            />
          </div>
        </aside>

        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-14 shrink-0 items-center gap-1 border-b border-border px-4">
            {!railOpen && (
              <>
                <button onClick={() => setRail(true)} className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Show chats" title="Show chats">
                  <PanelLeftOpen className="h-4 w-4" />
                </button>
                <button onClick={historyApi.newChat} className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="New chat" title="New chat">
                  <SquarePen className="h-4 w-4" />
                </button>
              </>
            )}
            <p className="ml-2 min-w-0 flex-1 truncate text-sm font-medium">{title && messages.length ? title : "New chat"}</p>
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Lock className="h-3.5 w-3.5" /> You always sign
            </span>
          </div>

          {messages.length === 0 ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 pb-10">
              <YetiMark size={64} badge="chat" />
              <h1 className="mt-4 text-3xl font-semibold tracking-tight">What can I help with?</h1>
              <p className="mt-2 text-sm text-muted-foreground">Ask about your balances, prices and staking, or tell me what to do. I set it up, you review and sign.</p>
              {composer("mt-7 w-full max-w-2xl", true)}
              <div className="mt-4 grid w-full max-w-2xl grid-cols-2 gap-2 xl:grid-cols-3">
                {suggestions.map((q) => (
                  <button key={q} onClick={() => send(q)} className="rounded-xl border bg-card px-3.5 py-3 text-left text-sm hover:bg-accent">
                    {q}
                  </button>
                ))}
              </div>
              {error && <div className="mt-4 w-full max-w-2xl rounded-xl bg-accent px-3.5 py-2 text-sm text-destructive-foreground">{error}</div>}
            </div>
          ) : (
            <>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <div className="mx-auto w-full max-w-3xl space-y-5 px-6 py-6">{bubbles}</div>
              </div>
              <div className="mx-auto w-full max-w-3xl shrink-0 px-6 pb-4">
                {composer("", true)}
                {disclaimer}
              </div>
            </>
          )}
        </section>
      </div>,
      document.body,
    );
  }

  /* ---------- Phone page and the Trade side panel ---------- */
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
          <button onClick={() => setShowHistory(true)} className="flex h-9 w-9 items-center justify-center rounded-full bg-card text-muted-foreground hover:text-foreground" aria-label="Chat history" title="History">
            <History className="h-4 w-4" />
          </button>
          <button
            onClick={historyApi.newChat}
            disabled={messages.length === 0}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-card text-muted-foreground hover:text-foreground disabled:opacity-40"
            aria-label="New chat"
            title="New chat"
          >
            <SquarePen className="h-4 w-4" />
          </button>
          {onClose && (
            <button onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full bg-card text-muted-foreground hover:text-foreground" aria-label="Close Yeti" title="Close">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className={panel ? "min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pr-1" : "flex-1 space-y-3"}>
        {messages.length === 0 && (
          <div className="rounded-3xl bg-card p-4">
            <p className="text-sm">Hey, I'm Yeti ❄️ Ask me about your balances, prices on DeepBook, staking or trading — or tell me what to do and I'll set it up for you to review.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {suggestions.map((q) => (
                <button key={q} onClick={() => send(q)} className="rounded-full border bg-accent px-3 py-1.5 text-xs hover:border-primary">
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}
        {bubbles}
      </div>

      {composer(panel ? "mt-3 shrink-0" : "sticky bottom-[calc(6rem+env(safe-area-inset-bottom))] mt-4")}
      {disclaimer}
      <HistoryDrawer api={historyApi} open={showHistory} onClose={closeHistory} />
    </div>
  );
}

/** True at the desktop breakpoint (lg, 1024px), where the app sidebar shows. */
function useWide() {
  const q = "(min-width: 1024px)";
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}
