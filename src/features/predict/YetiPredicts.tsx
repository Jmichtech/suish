import { openReceipt } from "../receipt/Receipt";
import { YetiMark } from "../../components/YetiMark";
import { TradeTabs } from "../../components/TradeTabs";
import { TokenIcon } from "../../components/TokenIcon";
import { logoForSymbol } from "../../lib/logos";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { PredictChart } from "./PredictChart";
import { AlertCircle, ArrowDownRight, ArrowUpRight, CheckCircle2, Loader2, Share2, Timer, Trophy, Wallet, X, XCircle } from "lucide-react";
import { ShareSheet } from "../../components/ShareSheet";
import { useWallet } from "../../wallet/WalletProvider";
import { useNetwork } from "../../wallet/network";
import { usePortfolio, SUI_TYPE } from "../../hooks/usePortfolio";
import { USDC_TYPE } from "../../lib/tokens";
import { formatUsd } from "../../lib/format";
import { swapLink } from "../HomeView";
import { P, boardFor, friendlyPredictError, preflightText, loadBets, refreshBet, saveBets, tradeableMarkets, type Bet, type Side } from "../../lib/predict";

const PRESETS = [2, 5, 10];

function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const usdStrike = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const cents = (p: number) => `${Math.round(p * 100)}¢`;

export function YetiPredicts({ goTo }: { goTo: (t: string) => void }) {
  const wallet = useWallet();
  const { network } = useNetwork();
  const queryClient = useQueryClient();
  const owner = wallet.active?.address ?? "";
  const portfolio = usePortfolio();
  const now = useNow();
  const live = network === "mainnet";

  const mode = useQuery({ queryKey: ["predict-mode"], enabled: live, staleTime: 5 * 60_000, queryFn: () => P().read.executionMode() });
  const markets = useQuery({ queryKey: ["predict-markets"], enabled: live, refetchInterval: 10_000, queryFn: tradeableMarkets });
  const balance = useQuery({
    queryKey: ["predict-balance", owner],
    enabled: live && !!owner,
    refetchInterval: 15_000,
    queryFn: () => P().read.balance(owner).catch(() => 0),
  });

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const list = useMemo(() => (markets.data ?? []).filter((m) => Number(m.expiryMs) > now + 60_000).slice(0, 8), [markets.data, now]);
  const market = list.find((m) => m.id === selectedId) ?? list[0];

  // Odds for every visible round (shared cache with the selected round's board).
  const boards = useQueries({
    queries: list.slice(0, 5).map((m) => ({ queryKey: ["predict-board", m.id], refetchInterval: 8_000, queryFn: () => boardFor(m) })),
  });

  const board = useQuery({
    queryKey: ["predict-board", market?.id],
    enabled: !!market,
    refetchInterval: 5_000,
    queryFn: () => boardFor(market!),
  });

  const [side, setSide] = useState<Side | null>(null);
  const [amount, setAmount] = useState("2");
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [placed, setPlaced] = useState<Bet | null>(null);
  const [betOpen, setBetOpen] = useState(false);
  const [bets, setBets] = useState<Bet[]>(() => loadBets(owner));
  const [shareBet, setShareBet] = useState<Bet | null>(null);

  useEffect(() => {
    saveBets(owner, bets);
  }, [owner, bets]);

  // Follow open bets until they settle.
  useEffect(() => {
    const open = bets.filter((b) => b.status === "pending" || b.status === "filled");
    if (!open.length || !live) return;
    const t = setInterval(async () => {
      const updated = await Promise.all(open.map((b) => refreshBet(b).catch(() => b)));
      const changed = updated.filter((u, i) => u.status !== open[i].status || u.orderId !== open[i].orderId);
      if (!changed.length) return;
      setBets((cur) => cur.map((b) => changed.find((c) => c.key === b.key) ?? b));
      if (changed.some((c) => c.status === "won" || c.status === "refunded")) {
        queryClient.invalidateQueries({ queryKey: ["predict-balance"] });
      }
    }, 4_000);
    return () => clearInterval(t);
  }, [bets, live, queryClient]);

  const walletUsdc = portfolio.data?.find((h) => h.coinType === USDC_TYPE)?.amount ?? 0;
  const predictBal = balance.data ?? 0;
  const amt = Number(amount);
  const short = Number.isFinite(amt) && amt > 0 && walletUsdc + predictBal < amt;

  const placeBet = async () => {
    if (!market || !board.data || !side) return;
    setError(null);
    setPlaced(null);
    try {
      if (!Number.isFinite(amt) || amt < 1.5) throw new Error("Minimum bet is about $2.");
      const desc = { underlying: market.underlying!, expiryMs: market.expiryMs, marketId: market.id, strike: board.data.strike, side };

      setStep("Getting the latest price…");
      let plan = await P().read.planMint(owner, desc, { amount: amt, slippageCents: "auto" });

      if (!plan.accepting && plan.refusal === "fee") {
        const have = plan.balance.available ?? 0;
        const need = Math.ceil((plan.totalDebit - have) * 100) / 100 + 0.01;
        if (need > walletUsdc) throw new Error(`You need ${formatUsd(need)} USDC in your wallet. Swap some SUI to USDC first.`);
        setStep(plan.balance.hasAccount ? "Moving USDC to your Predict balance…" : "Opening your Predict account…");
        await wallet.signAndExecute(P().tx.deposit(owner, need.toFixed(2), { create: !plan.balance.hasAccount }), { note: { title: "Funded Predict balance", via: "DeepBook Predict" } });
        setStep("Getting the latest price…");
        plan = await P().read.planMint(owner, desc, { amount: amt, slippageCents: "auto" });
      }
      if (!plan.accepting) throw new Error(preflightText(plan.refusal));

      setStep("Placing your bet…");
      const { transaction } = await P().tx.enqueuePlan(owner, desc, plan);
      const res = await wallet.signAndExecute(transaction, { events: true, note: { title: `Bet ${side === "up" ? "Up" : "Down"} on ${market.underlying}`, via: "Yeti Predictions · DeepBook Predict", detail: `${formatUsd(amt)} stake` } });
      const receipt = P().decode.enqueue(res);

      const bet: Bet = {
        key: `${market.id}:${receipt.recordId}`,
        marketId: market.id,
        recordId: receipt.recordId.toString(),
        underlying: market.underlying!,
        expiryMs: market.expiryMs.toString(),
        strikeUsd: board.data.strikeUsd,
        side,
        spent: plan.totalDebit,
        orderFee: plan.orderFee,
        potentialPayout: plan.potentialPayout,
        digest: res.digest,
        placedAt: Date.now(),
        status: "pending",
      };
      setBets((cur) => [bet, ...cur]);

      setStep("Waiting for the fill (about a second)…");
      const out = await P().read.waitForOutcome({ underlying: bet.underlying, expiryMs: market.expiryMs, marketId: bet.marketId }, receipt.recordId, { timeoutMs: 20_000 });
      const updated = await refreshBet(bet);
      setBets((cur) => cur.map((b) => (b.key === bet.key ? updated : b)));
      setPlaced(updated);
      if (out.outcome === "refunded") setError(`Order refunded: ${updated.note ?? "the price moved too much"}. Your USDC is back in your Predict balance.`);
    } catch (e) {
      setError(friendlyPredictError(e));
    } finally {
      setStep(null);
      queryClient.invalidateQueries({ queryKey: ["predict-balance"] });
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
    }
  };

  const withdraw = async () => {
    if (predictBal <= 0) return;
    setError(null);
    setStep("Withdrawing to your wallet…");
    try {
      await wallet.signAndExecute(P().tx.withdraw(owner, (Math.floor(predictBal * 1e6) / 1e6).toString(), { toCoinObject: true }), { note: { title: "Withdrew from Predict", via: "DeepBook Predict" } });
    } catch (e) {
      setError(friendlyPredictError(e));
    } finally {
      setStep(null);
      queryClient.invalidateQueries({ queryKey: ["predict-balance"] });
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
    }
  };

  if (!live) {
    return <Shell goTo={goTo}><Notice text="Yeti Predictions runs on mainnet. Switch network in Settings." /></Shell>;
  }
  // If DeepBook pauses or upgrades Predict, keep showing rounds and prices; only betting stops.
  const tradingOff = !!mode.data && mode.data !== "delayed" && mode.data !== "immediate";

  const timeLeft = market ? Number(market.expiryMs) - now : 0;
  const b = board.data;
  const sideOpen = !b || !side ? true : side === "up" ? b.upOpen : b.downOpen;
  const closeBet = () => {
    if (step) return;
    setBetOpen(false);
    setPlaced(null);
    setError(null);
  };
  const betTitle = market ? `${market.underlying} Up or Down · ends ${endsAt(Number(market.expiryMs))}` : "Place a bet";
  const betBody = (
    <>
        {market && (
          <div>
          <p className="text-center text-sm text-muted-foreground">Will {market.underlying} be above</p>
          <p className="mt-1 text-center text-3xl font-bold tracking-tight">{b ? usdStrike(b.strikeUsd) : "…"}</p>
          <p className="mt-1 text-center text-sm text-muted-foreground">
            at {new Date(Number(market.expiryMs)).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })} ·{" "}
            <span className={timeLeft < 30_000 ? "text-amber-300" : "text-foreground"}>{clock(timeLeft)} left</span>
          </p>

          <div className="mt-5 grid grid-cols-2 gap-3">
            <SideButton side="up" price={b?.up} active={side === "up"} closed={b ? !b.upOpen : false} onClick={() => setSide("up")} />
            <SideButton side="down" price={b?.down} active={side === "down"} closed={b ? !b.downOpen : false} onClick={() => setSide("down")} />
          </div>

          <div className="mt-5">
            <div className="flex items-center gap-2 rounded-2xl bg-background/60 px-4 py-3 ring-white/10 focus-within:">
              <span className="text-xl text-muted-foreground">$</span>
              <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" aria-label="Bet amount" className="w-full bg-transparent text-2xl font-bold outline-none" />
              <span className="text-xs font-semibold text-muted-foreground">USDC</span>
            </div>
            <div className="mt-2 flex gap-2">
              {PRESETS.map((p) => (
                <button key={p} onClick={() => setAmount(String(p))} className={`flex-1 rounded-full py-2 text-sm font-semibold ${Number(amount) === p ? "bg-primary text-primary-foreground" : "bg-white/5 text-muted-foreground"}`}>
                  ${p}
                </button>
              ))}
            </div>
            {side && b && amt > 0 && (
              <div className="mt-3 flex items-center justify-between rounded-2xl bg-white/5 px-4 py-3 text-sm">
                <span className="text-muted-foreground">If you're right, you get</span>
                <span className="font-bold text-success">{formatUsd(amt / (side === "up" ? b.up : b.down))}</span>
              </div>
            )}
          </div>

          <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Wallet className="h-3.5 w-3.5" /> Predict {formatUsd(predictBal)} · Wallet {formatUsd(walletUsdc)}
            </span>
          </div>

          {short ? (
            <button onClick={() => goTo(swapLink(SUI_TYPE, USDC_TYPE))} className="mt-4 w-full rounded-full bg-accent py-3.5 font-semibold text-primary">
              Get USDC to play
            </button>
          ) : (
            <button
              onClick={placeBet}
              disabled={tradingOff || !side || !b || !sideOpen || !!step || timeLeft < 20_000}
              className={`mt-4 w-full rounded-full py-4 text-base font-bold disabled:opacity-40 ${side === "down" ? "bg-[oklch(0.62_0.2_25)] text-white" : "bg-success text-background"}`}
            >
              {step ? (
                <span className="flex items-center justify-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" /> {step}
                </span>
              ) : !side ? (
                "Pick Up or Down"
              ) : timeLeft < 20_000 ? (
                "Round closing — pick the next"
              ) : !sideOpen ? (
                "Too late for this side — pick another round"
              ) : (
                `Bet ${formatUsd(amt || 0)} on ${side === "up" ? "UP" : "DOWN"}`
              )}
            </button>
          )}

          {error && (
            <div className="mt-3 flex gap-2 rounded-xl border border-border bg-accent p-3 text-sm text-destructive">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
            </div>
          )}
          {placed && placed.status !== "refunded" && (
            <div className="mt-3 flex gap-2 rounded-xl border border-border bg-accent p-3 text-sm">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                You're in! {placed.quantity ? `${placed.quantity.toFixed(2)} contracts` : "Your bet"} pay {formatUsd(placed.quantity ?? placed.potentialPayout)} if {placed.underlying} ends{" "}
                {placed.side === "up" ? "above" : "at or below"} {usdStrike(placed.strikeUsd)}. Winnings land in your Predict balance.
              </span>
            </div>
          )}
          </div>
        )}
    </>
  );

  return (
    <Shell goTo={goTo}>
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-6">
      <div className="space-y-4">
      {tradingOff && (
        <div className="mb-3 rounded-2xl bg-accent px-4 py-3 text-sm text-amber-300">
          {mode.data === "retired" ? "DeepBook upgraded Predict. Betting is paused in Suish until we update; prices below are still live." : "DeepBook Predict isn't taking bets right now. Prices below are still live."}
        </div>
      )}
      <div className="flex items-center justify-between rounded-2xl bg-card/60 px-4 py-3 ring-1 ring-white/5">
        <div>
          <p className="text-[11px] text-muted-foreground">Predict balance</p>
          <p className="text-lg font-bold tabular-nums">{formatUsd(predictBal)}</p>
        </div>
        <div className="text-right">
          <p className="text-[11px] text-muted-foreground">Wallet USDC</p>
          <p className="font-semibold tabular-nums">{formatUsd(walletUsdc)}</p>
        </div>
        {predictBal > 0.01 && !step && (
          <button onClick={withdraw} className="rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">
            Withdraw
          </button>
        )}
      </div>

      {market && (
        <div className="lg:hidden">
          <PredictChart underlying={market.underlying!} target={b?.strikeUsd ?? null} expiryMs={Number(market.expiryMs)} label={`Round ${Math.max(1, list.findIndex((m) => m.id === market.id) + 1)}`} />
        </div>
      )}

      {/* Rounds, one card each like Jupiter's prediction markets */}
      <div className="flex items-center justify-between px-1">
        <h2 className="text-lg font-bold">Open rounds</h2>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-success" />
          </span>
          New round every few minutes
        </span>
      </div>
      {list.length > 1 && <p className="-mt-1 px-1 text-xs text-muted-foreground">
        Each round has one fixed target. Rounds can share a target; what differs is when each one settles.<span className="hidden lg:inline"> Click a round to bet on it on the right.</span>
      </p>}
      {markets.isPending && [0, 1].map((i) => <div key={i} className="h-44 animate-pulse rounded-3xl bg-card/60" />)}
      {markets.isError && <Notice text="Couldn't load rounds. Try again in a moment." />}
      {!markets.isPending && !list.length && !markets.isError && <Notice text="No open rounds right now. New ones start every few minutes." />}
      <div className="space-y-3">
        {list.slice(0, 5).map((m, i) => (
          <RoundCard
            key={m.id}
            market={m}
            board={boards[i]?.data}
            now={now}
            featured={m.id === market?.id}
            index={i}
            total={Math.min(list.length, 5)}
            gapMin={i ? Math.round((Number(m.expiryMs) - Number(list[0].expiryMs)) / 60_000) : 0}
            onSelect={() => {
              setSelectedId(m.id);
              setPlaced(null);
              setError(null);
            }}
            onPick={(sd) => {
              setSelectedId(m.id);
              setSide(sd);
              setPlaced(null);
              setError(null);
              setBetOpen(true);
            }}
          />
        ))}
      </div>

      {/* Phone: the bet opens over the page with the live chart on top, so you can watch while you bet. */}
      {betOpen && market && createPortal(
        <div className="fixed inset-0 z-[125] flex items-end bg-black/60 lg:hidden" onClick={closeBet}>
          <div role="dialog" aria-label="Place a bet" className="max-h-[94dvh] w-full overflow-y-auto overscroll-contain rounded-t-3xl border bg-background p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold">{betTitle}</h2>
              <button onClick={closeBet} className="rounded-full p-1.5 text-muted-foreground hover:bg-accent" aria-label="Close">
                <X className="h-5 w-5" />
              </button>
            </div>
            <PredictChart underlying={market.underlying!} target={b?.strikeUsd ?? null} expiryMs={Number(market.expiryMs)} compact />
            <div className="mt-4">{betBody}</div>
          </div>
        </div>,
        document.body,
      )}

      </div>

      {/* Desktop: live chart and the bet slip stay side by side with the rounds. */}
      <aside className="hidden space-y-3 lg:sticky lg:top-20 lg:block lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:overscroll-contain">
        {market && <PredictChart underlying={market.underlying!} target={b?.strikeUsd ?? null} expiryMs={Number(market.expiryMs)} label={`Round ${Math.max(1, list.findIndex((m) => m.id === market.id) + 1)}`} compact />}
        {market && (
          <section className="rounded-3xl bg-card p-4">
            <h2 className="mb-3 font-semibold">{betTitle}</h2>
            {betBody}
          </section>
        )}
      </aside>
      </div>

      <MyBets bets={bets} now={now} network={network} onShare={setShareBet} onClear={() => setBets((cur) => cur.filter((x) => x.status === "pending" || x.status === "filled"))} />

      {shareBet && (
        <ShareSheet
          open
          onClose={() => setShareBet(null)}
          goTo={goTo}
          card={{
            kicker: `Yeti Predictions · ${shareBet.underlying}`,
            headline: `+${formatUsd(shareBet.payout ?? 0)}`,
            sub: `Called ${shareBet.underlying} ${shareBet.side === "up" ? "above" : "below"} ${usdStrike(shareBet.strikeUsd)} and won`,
            accent: "#4ade80",
          }}
          tweet={`Called ${shareBet.underlying} ${shareBet.side === "up" ? "UP" : "DOWN"} on DeepBook Predict and won ${formatUsd(shareBet.payout ?? 0)} — straight from Suish ❄️ on @SuiNetwork @lofitheyeti`}
        />
      )}

      <p className="text-center text-[11px] text-muted-foreground">
        Powered by DeepBook Predict. Each contract pays $1 if you're right, $0 if not. Prices come from Pyth. Only bet what you can lose.
      </p>
    </Shell>
  );
}

function Shell({ children, goTo }: { children: React.ReactNode; goTo: (t: string) => void }) {
  return (
    <div className="space-y-4">
      <TradeTabs active="predict" goTo={goTo} />
      <div className="flex items-center gap-3">
        <YetiMark size={46} badge="predict" />
        <div>
          <h1 className="text-xl font-semibold">Yeti Predictions</h1>
          <p className="text-xs text-muted-foreground">Call where BTC goes next. Settled on-chain by DeepBook.</p>
        </div>
      </div>
      {children}
    </div>
  );
}

/** One round, Jupiter-style: question, target, odds bar and Up/Down buttons. */
function RoundCard({ market, board, now, featured, index, total, gapMin, onPick, onSelect }: { market: { id: string; underlying?: string | null; expiryMs: bigint | number | string }; board?: { strikeUsd: number; up: number; down: number; upOpen: boolean; downOpen: boolean }; now: number; featured?: boolean; index: number; total: number; gapMin: number; onPick: (s: Side) => void; onSelect: () => void }) {
  const left = Number(market.expiryMs) - now;
  const upPct = board ? Math.round((board.up / (board.up + board.down)) * 100) : 50;
  return (
    // On desktop the whole card picks the round for the bet slip on the right; on phones the Up/Down buttons open the bet sheet.
    <section
      onClick={onSelect}
      className={`rounded-3xl border-2 bg-card p-4 lg:cursor-pointer ${featured ? "lg:border-primary" : "border-transparent lg:hover:border-border"} ${featured ? "border-transparent" : ""}`}
    >
      <div className="mb-3 flex items-center gap-2 text-[11px] font-bold tracking-wide uppercase">
        <span className="rounded-md bg-foreground px-2 py-0.5 text-background">
          Round {index + 1}
          {total > 1 ? ` of ${total}` : ""}
        </span>
        <span className="text-muted-foreground">{index === 0 ? "Closes first" : `Closes ${gapMin} min after round 1`}</span>
        {featured && <span className="ml-auto hidden rounded-md bg-primary px-2 py-0.5 text-primary-foreground lg:inline">In your bet slip</span>}
      </div>
      <div className="flex items-start gap-3">
        <TokenIcon src={logoForSymbol(market.underlying)} symbol={market.underlying ?? "?"} size={40} />
        <div className="min-w-0 flex-1">
          <p className="font-bold leading-tight">
            {market.underlying} above {board ? usdStrike(board.strikeUsd) : "…"} at {endsAt(Number(market.expiryMs))}?
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">{market.underlying} price is checked at that time. Right call pays $1 a share.</p>
        </div>
        <span className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ${left < 60_000 ? "bg-accent text-amber-300" : "bg-white/5 text-foreground"}`}>
          <Timer className="h-3.5 w-3.5" /> {clock(left)}
        </span>
      </div>

      <div className="mt-4 flex items-center justify-between text-xs font-semibold">
        <span className="text-success">{upPct}% Up</span>
        <span className="text-destructive-foreground">{100 - upPct}% Down</span>
      </div>
      <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-accent">
        <div className="rounded-full bg-success transition-all duration-500" style={{ width: `${upPct}%` }} />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2.5 lg:hidden">
        <button onClick={(e) => (e.stopPropagation(), onPick("up"))} disabled={board ? !board.upOpen : false} className="flex items-center justify-center gap-1.5 rounded-full bg-success py-3 font-bold text-background active:scale-[0.98] disabled:opacity-40">
          <ArrowUpRight className="h-4 w-4" /> {board && !board.upOpen ? "Up closed" : `Up ${board ? cents(board.up) : ""}`}
        </button>
        <button onClick={(e) => (e.stopPropagation(), onPick("down"))} disabled={board ? !board.downOpen : false} className="flex items-center justify-center gap-1.5 rounded-full bg-[oklch(0.62_0.2_25)] py-3 font-bold text-white active:scale-[0.98] disabled:opacity-40">
          <ArrowDownRight className="h-4 w-4" /> {board && !board.downOpen ? "Down closed" : `Down ${board ? cents(board.down) : ""}`}
        </button>
      </div>
    </section>
  );
}

function Notice({ text }: { text: string }) {
  return <div className="rounded-3xl bg-card/60 p-6 text-center text-sm text-muted-foreground">{text}</div>;
}

function SideButton({ side, price, active, closed, onClick }: { side: Side; price?: number; active: boolean; closed?: boolean; onClick: () => void }) {
  const up = side === "up";
  const activeCls = up ? "border-success bg-accent" : "border-[oklch(0.62_0.2_25)] bg-accent";
  return (
    <button onClick={onClick} disabled={closed} className={`rounded-2xl border-2 p-3 text-left transition disabled:opacity-40 ${active ? activeCls : "border-transparent bg-accent"}`}>
      <span className={`flex items-center gap-1 text-sm font-semibold ${up ? "text-success" : "text-destructive-foreground"}`}>
        {up ? <ArrowUpRight className="h-4 w-4" /> : <ArrowDownRight className="h-4 w-4" />}
        {up ? "UP" : "DOWN"}
      </span>
      <span className="mt-1 block text-2xl font-bold">{price != null ? cents(price) : "…"}</span>
      <span className="text-xs text-muted-foreground">{price ? `pays ${(1 / price).toFixed(2)}x` : " "}</span>
    </button>
  );
}

function MyBets({ bets, now, onClear, onShare }: { bets: Bet[]; now: number; network: string; onClear: () => void; onShare: (b: Bet) => void }) {
  if (!bets.length) return null;
  const finished = bets.some((b) => b.status !== "pending" && b.status !== "filled");
  return (
    <section>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-semibold">My predictions</h2>
        {finished && (
          <button onClick={onClear} className="text-xs text-muted-foreground hover:text-foreground">
            Clear finished
          </button>
        )}
      </div>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card/60">
        {bets.slice(0, 12).map((b) => {
          const left = Number(b.expiryMs) - now;
          const label =
            b.status === "won"
              ? `Won ${formatUsd(b.payout ?? 0)}`
              : b.status === "lost"
                ? "Lost"
                : b.status === "refunded"
                  ? "Refunded"
                  : left > 0
                    ? `${clock(left)} left`
                    : "Settling…";
          const icon =
            b.status === "won" ? <Trophy className="h-4 w-4 text-success" /> : b.status === "lost" ? <XCircle className="h-4 w-4 text-destructive" /> : b.status === "refunded" ? <AlertCircle className="h-4 w-4 text-muted-foreground" /> : <Loader2 className="h-4 w-4 animate-spin text-primary" />;
          return (
            <li key={b.key}>
              <button onClick={() => openReceipt(b.digest, "mainnet")} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-accent/40">
                <span className="relative shrink-0">
                  <TokenIcon src={logoForSymbol(b.underlying)} symbol={b.underlying} size={36} />
                  <span className="absolute -right-1 -bottom-1 rounded-full bg-background p-0.5">{icon}</span>
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {b.underlying} {b.side === "up" ? "above" : "below"} {usdStrike(b.strikeUsd)}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {formatUsd(b.spent)} · {new Date(Number(b.expiryMs)).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    {b.note ? ` · ${b.note}` : ""}
                  </p>
                </div>
                <span className={`text-sm font-medium ${b.status === "won" ? "text-success" : b.status === "lost" ? "text-destructive" : "text-muted-foreground"}`}>{label}</span>
                {b.status === "won" && (
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      onShare(b);
                    }}
                    className="rounded-full p-1.5 text-success hover:bg-accent"
                    aria-label="Share this win"
                  >
                    <Share2 className="h-4 w-4" />
                  </button>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Round end as a local clock time, e.g. "9:05 PM". */
function endsAt(ms: number) {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
