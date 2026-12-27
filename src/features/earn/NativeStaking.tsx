import { openReceipt } from "../receipt/Receipt";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { parseToUnits } from "@mysten/sui/utils";
import { AlertCircle, CheckCircle2, ChevronLeft, Loader2, ReceiptText, Search } from "lucide-react";
import { useWallet } from "../../wallet/WalletProvider";
import { useNetwork } from "../../wallet/network";
import { SUI_TYPE, type TokenHolding } from "../../hooks/usePortfolio";
import { Sheet } from "../../components/Sheet";
import { TokenIcon } from "../../components/TokenIcon";
import { MIN_STAKE_SUI, estimateRewards, fetchNetworkStaking, fetchStakes, stakeTx, unstakeTx, type ValidatorInfo } from "../../lib/staking";
import { formatAmount } from "../../lib/format";

const GAS_BUFFER_SUI = 0.05;

export function useNetworkStaking() {
  const { client, network } = useNetwork();
  return useQuery({ queryKey: ["network-staking", network], staleTime: 10 * 60_000, queryFn: () => fetchNetworkStaking(client) });
}

export function useStakes() {
  const { client, network } = useNetwork();
  const { active } = useWallet();
  return useQuery({
    queryKey: ["stakes", network, active?.address],
    enabled: !!active,
    refetchInterval: 60_000,
    queryFn: () => fetchStakes(client, active!.address),
  });
}

const pct = (n: number) => `${(n * 100).toFixed(2)}%`;

export function NativeStaking({ holdings }: { holdings: TokenHolding[] }) {
  const wallet = useWallet();
  const { network } = useNetwork();
  const queryClient = useQueryClient();
  const net = useNetworkStaking();
  const stakes = useStakes();
  const [staking, setStaking] = useState<boolean | ValidatorInfo>(false);
  const [unstaking, setUnstaking] = useState<string | null>(null);
  const [result, setResult] = useState<{ ok: boolean; msg: string; digest?: string } | null>(null);

  const byPool = useMemo(() => {
    const m = new Map<string, ValidatorInfo>();
    net.data?.validators.forEach((v) => m.set(v.poolId, v));
    return m;
  }, [net.data]);

  async function unstake(id: string) {
    setUnstaking(id);
    setResult(null);
    try {
      const { digest } = await wallet.signAndExecute(unstakeTx(id), { note: { title: "Unstaked SUI", via: "Sui staking" } });
      setResult({ ok: true, msg: "Unstaked — your SUI and rewards are back in your wallet.", digest });
      queryClient.invalidateQueries({ queryKey: ["stakes"] });
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
    } catch (e) {
      setResult({ ok: false, msg: e instanceof Error ? e.message : "Unstake failed" });
    } finally {
      setUnstaking(null);
    }
  }

  const positions = stakes.data ?? [];
  // Healthy picks first: highest APY among validators that aren't tiny.
  const top = useMemo(() => {
    const vs = net.data?.validators ?? [];
    const median = [...vs].sort((a, b) => a.stakeSui - b.stakeSui)[Math.floor(vs.length / 2)]?.stakeSui ?? 0;
    return vs.filter((v) => !(median > 0) || v.stakeSui >= median * 0.25).sort((a, b) => b.apy - a.apy).slice(0, 3);
  }, [net.data]);

  return (
    <div className="space-y-3">
      {net.data && (
        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            ["Network APY", pct(net.data.baseApy), "text-success"],
            ["Epoch", String(net.data.epoch), ""],
            ["Validators", String(net.data.validators.length), ""],
          ].map(([k, v, c]) => (
            <div key={k} className="rounded-2xl bg-card/60 p-2.5 ring-1 ring-white/10">
              <p className="text-[11px] text-muted-foreground">{k}</p>
              <p className={`font-bold tabular-nums ${c}`}>{v}</p>
            </div>
          ))}
        </div>
      )}
      {net.isError && <p className="text-sm text-destructive-foreground">Couldn't load validators right now.</p>}

      {top.length > 0 && (
        <section className="rounded-3xl bg-card/60 p-3 ring-1 ring-white/10">
          <p className="px-1 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Top validators</p>
          <ul>
            {top.map((v) => (
              <li key={v.address}>
                <button onClick={() => setStaking(v)} className="flex w-full items-center gap-3 rounded-2xl px-1 py-2 text-left hover:bg-accent/50">
                  <TokenIcon src={v.imageUrl} symbol={v.name} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{v.name}</p>
                    <p className="text-[11px] text-muted-foreground">{pct(v.commission)} fee</p>
                  </div>
                  <span className="rounded-full bg-success/12 px-2.5 py-1 text-xs font-bold text-success tabular-nums">{pct(v.apy)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <button
        onClick={() => setStaking(true)}
        disabled={!net.data}
        className="w-full rounded-full bg-primary py-3.5 font-bold text-primary-foreground shadow-[0_8px_24px_-8px] shadow-primary/60 disabled:opacity-40"
      >
        Choose any validator
      </button>
      <p className="px-1 text-[11px] text-muted-foreground/80">Rewards start the epoch after you stake (~24h each) and are paid when you unstake. Minimum {MIN_STAKE_SUI} SUI.</p>

      <h3 className="px-1 pt-2 font-bold">Your stakes</h3>
      {stakes.isPending ? (
        <div className="h-20 animate-pulse rounded-2xl bg-card/60" />
      ) : positions.length === 0 ? (
        <p className="rounded-3xl border border-dashed border-white/10 p-5 text-center text-sm text-muted-foreground">No native stakes yet. Pick a validator above to start earning.</p>
      ) : (
        <ul className="space-y-2">
          {positions.map((p) => {
            const v = byPool.get(p.poolId);
            const pending = net.data ? p.activationEpoch > net.data.epoch : false;
            const rewards = v && net.data ? estimateRewards(p, v.apy, net.data.epoch, net.data.epochDurationMs) : 0;
            return (
              <li key={p.objectId} className="rounded-3xl bg-card/60 p-4 border border-white/10">
                <div className="flex items-center gap-3">
                  <TokenIcon src={v?.imageUrl ?? null} symbol={v?.name ?? "V"} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{v?.name ?? "Validator"}</p>
                    <p className={`text-xs ${pending ? "text-amber-300" : "text-success"}`}>{pending ? `Starts epoch ${p.activationEpoch}` : `Earning · ${v ? pct(v.apy) : ""} APY`}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-medium">{formatAmount(p.principalSui)} SUI</p>
                    {rewards > 0 && <p className="text-xs text-success">+≈{formatAmount(rewards, 4)} SUI</p>}
                  </div>
                </div>
                <button
                  onClick={() => unstake(p.objectId)}
                  disabled={unstaking !== null}
                  className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border py-2 text-sm font-medium disabled:opacity-50"
                >
                  {unstaking === p.objectId && <Loader2 className="h-4 w-4 animate-spin" />}
                  {unstaking === p.objectId ? "Unstaking…" : "Unstake"}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {result && (
        <div className={`flex items-start gap-2 rounded-xl p-3 text-sm ${result.ok ? "bg-success/15 text-success" : "bg-destructive/30 text-destructive-foreground"}`}>
          {result.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
          <span>
            {result.msg}{" "}
            {result.digest && (
              <button className="underline" onClick={() => openReceipt(result.digest!, network)}>
                Receipt
              </button>
            )}
          </span>
        </div>
      )}

      <StakeSheet key={typeof staking === "object" ? staking.address : "any"} open={!!staking} initial={typeof staking === "object" ? staking : null} onClose={() => setStaking(false)} validators={net.data?.validators ?? []} holdings={holdings} />
    </div>
  );
}

function StakeSheet({ open, initial, onClose, validators, holdings }: { open: boolean; initial: ValidatorInfo | null; onClose: () => void; validators: ValidatorInfo[]; holdings: TokenHolding[] }) {
  const wallet = useWallet();
  const { network } = useNetwork();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<ValidatorInfo | null>(initial);
  const [search, setSearch] = useState("");
  const [amount, setAmount] = useState("");
  const [status, setStatus] = useState<{ kind: "idle" | "pending" | "done" | "error"; msg?: string; digest?: string }>({ kind: "idle" });

  const balance = holdings.find((h) => h.coinType === SUI_TYPE)?.amount ?? 0;
  const n = Number(amount);
  const error = !amount
    ? null
    : !(n > 0)
      ? "Enter a valid amount"
      : n < MIN_STAKE_SUI
        ? `Minimum stake is ${MIN_STAKE_SUI} SUI`
        : n > balance - GAS_BUFFER_SUI
          ? `Not enough SUI (keep ~${GAS_BUFFER_SUI} for gas)`
          : null;

  const list = validators.filter((v) => v.name.toLowerCase().includes(search.trim().toLowerCase()));

  function close() {
    setSelected(null);
    setSearch("");
    setAmount("");
    setStatus({ kind: "idle" });
    onClose();
  }

  async function confirm() {
    if (!selected || error || !amount) return;
    setStatus({ kind: "pending" });
    try {
      const { digest } = await wallet.signAndExecute(stakeTx(selected.address, parseToUnits(amount, 9)), { note: { title: "Staked SUI", via: `Validator: ${selected.name}` } });
      setStatus({ kind: "done", digest });
      queryClient.invalidateQueries({ queryKey: ["stakes"] });
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
    } catch (e) {
      setStatus({ kind: "error", msg: e instanceof Error ? e.message : "Stake failed" });
    }
  }

  if (status.kind === "done") {
    return (
      <Sheet open={open} title="Staked" onClose={close}>
        <div className="flex flex-col items-center gap-3 py-2 text-center">
          <CheckCircle2 className="h-14 w-14 text-success" />
          <p className="text-lg font-semibold">
            {amount} SUI staked with {selected?.name}
          </p>
          <p className="text-sm text-muted-foreground">Rewards start next epoch.</p>
<button onClick={() => openReceipt(status.digest ?? "", network)} className="flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-primary">
            <ReceiptText className="h-4 w-4" /> View receipt
          </button>
          <button onClick={close} className="mt-2 w-full rounded-full bg-primary py-3 font-semibold text-primary-foreground">
            Done
          </button>
        </div>
      </Sheet>
    );
  }

  if (!selected) {
    return (
      <Sheet open={open} title="Choose a validator" onClose={close}>
        <div className="relative mb-3">
          <Search className="absolute top-3 left-3 h-4 w-4 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search validators"
            className="w-full rounded-xl border bg-background/50 py-2.5 pr-3 pl-9 text-sm outline-none focus:border-primary"
          />
        </div>
        <ul className="-mx-2 max-h-[55vh] overflow-y-auto">
          {list.map((v) => (
            <li key={v.address}>
              <button onClick={() => setSelected(v)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-accent">
                <TokenIcon src={v.imageUrl} symbol={v.name} size={34} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{v.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {pct(v.commission)} commission · {formatAmount(v.stakeSui / 1e6, 1)}M SUI staked
                  </p>
                </div>
                <span className="text-sm font-semibold text-success">{pct(v.apy)}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">APY is an estimate from the network's staking rewards minus each validator's commission.</p>
      </Sheet>
    );
  }

  return (
    <Sheet open={open} title="Stake SUI" onClose={close}>
      <div className="space-y-4">
        <button onClick={() => setSelected(null)} className="flex w-full items-center gap-3 rounded-xl border bg-background/40 p-3 text-left">
          <ChevronLeft className="h-4 w-4 text-muted-foreground" />
          <TokenIcon src={selected.imageUrl} symbol={selected.name} size={32} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{selected.name}</p>
            <p className="text-xs text-muted-foreground">{pct(selected.commission)} commission</p>
          </div>
          <span className="text-sm font-semibold text-success">{pct(selected.apy)}</span>
        </button>

        <div>
          <div className="mb-1.5 flex justify-between text-sm text-muted-foreground">
            <span>Amount (SUI)</span>
            <button onClick={() => setAmount(String(Math.max(0, Number((balance - GAS_BUFFER_SUI).toFixed(4)))))} className="text-primary">
              Max: {formatAmount(balance)}
            </button>
          </div>
          <input
            type="number"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder={`Min ${MIN_STAKE_SUI} SUI`}
            className="w-full rounded-xl border bg-background/50 px-3 py-3 text-2xl font-semibold outline-none focus:border-primary"
          />
          {n >= MIN_STAKE_SUI && !error && <p className="mt-1.5 text-xs text-success">≈ {formatAmount(n * selected.apy, 4)} SUI per year</p>}
          {error && <p className="mt-1.5 text-xs text-destructive-foreground">{error}</p>}
        </div>

        {status.kind === "error" && (
          <div className="flex items-start gap-2 rounded-xl bg-destructive/30 p-3 text-sm text-destructive-foreground">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {status.msg}
          </div>
        )}
        <button
          onClick={confirm}
          disabled={!amount || !!error || status.kind === "pending"}
          className="flex w-full items-center justify-center gap-2 rounded-full bg-primary py-3 font-semibold text-primary-foreground disabled:opacity-40"
        >
          {status.kind === "pending" && <Loader2 className="h-4 w-4 animate-spin" />}
          {status.kind === "pending" ? "Staking…" : "Stake"}
        </button>
      </div>
    </Sheet>
  );
}
