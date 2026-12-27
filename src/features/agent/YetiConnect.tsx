/**
 * Yeti Connect: let any AI agent ask this wallet to trade, over MCP. The agent gets an expiring key
 * with limits; its requests land here; you review a simulated preview and sign each one.
 */
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Transaction, coinWithBalance } from "@mysten/sui/transactions";
import { parseToUnits } from "@mysten/sui/utils";
import { Bot, Check, Clock, Copy, ExternalLink, KeyRound, Loader2, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { YetiMark } from "../../components/YetiMark";
import { Sheet } from "../../components/Sheet";
import { TokenIcon } from "../../components/TokenIcon";
import { useWallet } from "../../wallet/WalletProvider";
import { useNetwork } from "../../wallet/network";
import { usePortfolio, SUI_TYPE } from "../../hooks/usePortfolio";
import { useTokenInfos } from "../../hooks/useTokenInfo";
import { POPULAR_TOKENS } from "../../lib/tokens";
import { formatUsd, shortAddress } from "../../lib/format";
import { buildSwapTx, getQuote, ROUTER_LABEL } from "../../lib/swapExec";
import { openReceipt } from "../receipt/Receipt";
import { MCP_URL, ownerCall, setUsesConnect, type AgentKey, type AgentPolicy, type AgentRequest } from "./api";
import { describeRequest, safeNorm, sym, useAgentRequests } from "./RequestsBell";

export function YetiConnect() {
  const wallet = useWallet();
  const { network } = useNetwork();
  const queryClient = useQueryClient();
  const addr = wallet.active?.address ?? "";
  const keys = useQuery({
    queryKey: ["agent-keys", addr],
    enabled: !!addr,
    queryFn: () => ownerCall<{ keys: AgentKey[] }>(wallet.getActiveKeypair(), "list_keys"),
  });
  const reqs = useAgentRequests(true);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<{ credential: string; label: string } | null>(null);
  const active = keys.data?.keys.filter((k) => k.status === "active") ?? [];

  useEffect(() => {
    if (keys.data && addr) setUsesConnect(addr, active.length > 0);
  }, [keys.data, addr, active.length]);

  const pending = reqs.data?.requests.filter((r) => r.status === "pending") ?? [];
  const history = reqs.data?.requests.filter((r) => r.status !== "pending").slice(0, 12) ?? [];
  const symbols = reqs.data?.symbols ?? {};

  if (network !== "mainnet") return <p className="rounded-3xl bg-card/60 p-6 text-center text-sm text-muted-foreground border border-white/10">Yeti Connect runs on Sui mainnet. Switch networks in Settings.</p>;

  return (
    <div className="space-y-6">
      <header className="flex items-start gap-3">
        <YetiMark size={52} badge="connect" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">Yeti Connect</h1>
          <p className="text-sm text-muted-foreground">Let any AI agent ask your wallet to trade. You review and sign every action here; agents never get your keys.</p>
        </div>
      </header>

      {/* Requests inbox */}
      <section className="space-y-3">
        <div className="flex items-end justify-between">
          <h2 className="text-base font-bold">Requests {pending.length > 0 && <span className="ml-1 rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground">{pending.length}</span>}</h2>
          {reqs.isFetching && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
        </div>
        {reqs.isError ? (
          <p className="rounded-2xl bg-red-500/10 p-4 text-sm text-red-200">{(reqs.error as Error).message}</p>
        ) : pending.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-white/10 px-6 py-8 text-center">
            <Bot className="mx-auto mb-2 h-7 w-7 text-primary" />
            <p className="font-semibold">No requests waiting</p>
            <p className="text-sm text-muted-foreground">{active.length ? "When an agent asks for a swap or send, it shows up here." : "Create an agent key below, then connect your AI agent to Suish."}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {pending.map((r) => (
              <RequestCard key={r.id} r={r} symbols={symbols} onDone={() => queryClient.invalidateQueries({ queryKey: ["agent-requests"] })} />
            ))}
          </div>
        )}
        {history.length > 0 && (
          <details className="rounded-2xl bg-card/50 px-4 py-3 text-sm border border-white/10">
            <summary className="cursor-pointer font-semibold">History</summary>
            <ul className="mt-2 divide-y divide-white/5">
              {history.map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-2.5">
                  <StatusDot status={r.status} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{describeRequest(r, symbols)}</span>
                    <span className="text-xs text-muted-foreground">
                      {r.agent.label} · {new Date(r.createdAt).toLocaleString()}
                      {r.error ? ` · ${r.error}` : ""}
                    </span>
                  </span>
                  {r.digest ? (
                    <button onClick={() => openReceipt(r.digest!)} className="text-xs font-semibold text-primary">
                      Receipt
                    </button>
                  ) : (
                    <span className="text-xs capitalize text-muted-foreground">{r.status}</span>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      {/* Agent keys */}
      <section className="space-y-3">
        <div className="flex items-end justify-between">
          <h2 className="text-base font-bold">Agent keys</h2>
          <button onClick={() => setCreating(true)} className="flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground">
            <Plus className="h-4 w-4" /> New key
          </button>
        </div>
        {keys.isPending ? (
          <div className="h-24 animate-pulse rounded-3xl bg-card/60" />
        ) : keys.isError ? (
          <p className="rounded-2xl bg-red-500/10 p-4 text-sm text-red-200">{(keys.error as Error).message}</p>
        ) : !keys.data?.keys.length ? (
          <p className="rounded-2xl bg-card/50 p-4 text-sm text-muted-foreground border border-white/10">No agent keys yet.</p>
        ) : (
          <div className="space-y-2">
            {keys.data.keys.map((k) => (
              <KeyCard key={k.id} k={k} onChange={() => queryClient.invalidateQueries({ queryKey: ["agent-keys"] })} />
            ))}
          </div>
        )}
      </section>

      {/* How it works */}
      <section className="grid gap-2 sm:grid-cols-3">
        {[
          ["1", "Create a key", "Pick tokens, spending limits, slippage and an expiry."],
          ["2", "Connect your agent", "Any MCP client (Claude, Cursor, your own bot) uses the key."],
          ["3", "Approve here", "Each request shows a simulated preview. You sign, or reject."],
        ].map(([n, t, s]) => (
          <div key={n} className="rounded-2xl bg-card/50 p-3 border border-white/10">
            <span className="grid h-6 w-6 place-items-center rounded-full bg-primary/20 text-xs font-bold text-primary">{n}</span>
            <p className="mt-2 text-sm font-semibold">{t}</p>
            <p className="text-xs text-muted-foreground">{s}</p>
          </div>
        ))}
      </section>

      <Sheet open={creating} title={created ? "Agent key created" : "New agent key"} onClose={() => (setCreating(false), setCreated(null))}>
        {created ? (
          <CreatedKey credential={created.credential} label={created.label} onDone={() => (setCreating(false), setCreated(null))} />
        ) : (
          <NewKeyForm
            onCreated={(c) => {
              setCreated(c);
              setUsesConnect(addr, true);
              queryClient.invalidateQueries({ queryKey: ["agent-keys"] });
            }}
          />
        )}
      </Sheet>
    </div>
  );
}

function StatusDot({ status }: { status: AgentRequest["status"] }) {
  const c = status === "executed" ? "bg-success" : status === "pending" ? "bg-amber-300" : status === "rejected" || status === "failed" ? "bg-red-400" : "bg-muted-foreground";
  return <span className={`h-2 w-2 shrink-0 rounded-full ${c}`} />;
}

function RequestCard({ r, symbols, onDone }: { r: AgentRequest; symbols: Record<string, string>; onDone: () => void }) {
  const wallet = useWallet();
  const queryClient = useQueryClient();
  const [state, setState] = useState<{ kind: "idle" | "working" | "error"; msg?: string }>({ kind: "idle" });
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(0, new Date(r.expiresAt).getTime() - Date.now());
  const types = r.intent.kind === "swap" ? [r.intent.tokenIn, r.intent.tokenOut] : [r.intent.coinType];
  const infos = useTokenInfos(types);
  const info = (t: string) => infos.map[t] ?? infos.map[safeNorm(t)];

  async function approve() {
    if (!wallet.active) return;
    setState({ kind: "working" });
    const kp = wallet.getActiveKeypair();
    const owner = wallet.active.address;
    try {
      const i = r.intent;
      const coin = i.kind === "swap" ? i.tokenIn : i.coinType;
      // Double-check the server's decimals against the chain's before turning the amount into units.
      const local = info(coin);
      if (local && local.decimals !== i.decimals) throw new Error("Token decimals don't match. Reject this request.");
      const raw = parseToUnits(i.amount, i.decimals);
      let tx: Transaction;
      let via = `Yeti Connect · ${r.agent.label}`;
      if (i.kind === "swap") {
        const slippage = Math.min(i.slippageBps, r.agent.maxSlippageBps) / 10_000;
        const q = await getQuote({ tokenIn: i.tokenIn, tokenOut: i.tokenOut, amountIn: raw.toString() });
        tx = await buildSwapTx(q, owner, slippage);
        via += ` · ${ROUTER_LABEL[q.source]} router`;
      } else {
        tx = new Transaction();
        tx.transferObjects([coinWithBalance({ type: i.coinType, balance: raw })], i.to);
      }
      // Strict preview: if anything other than the requested coin would leave, it can't be signed.
      const { digest } = await wallet.signAndExecute(tx, { expect: { out: [coin], strict: true }, note: { title: `Agent request: ${describeRequest(r, symbols)}`, via, detail: i.reason } });
      await ownerCall(kp, "resolve_request", { id: r.id, decision: "executed", digest }).catch((e) => {
        throw new Error(`Done on-chain, but couldn't update the agent: ${(e as Error).message}`);
      });
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      setState({ kind: "idle" });
      onDone();
    } catch (e) {
      if ((e as Error).name === "UserCancelled") return setState({ kind: "idle" });
      setState({ kind: "error", msg: e instanceof Error ? e.message : "Something went wrong" });
    }
  }

  async function reject() {
    setState({ kind: "working" });
    try {
      await ownerCall(wallet.getActiveKeypair(), "resolve_request", { id: r.id, decision: "reject" });
      onDone();
    } catch (e) {
      setState({ kind: "error", msg: (e as Error).message });
    }
  }

  const i = r.intent;
  return (
    <div className="rounded-3xl border border-primary/25 bg-card/70 p-4 shadow-lg shadow-primary/5">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Bot className="h-4 w-4 text-primary" />
        <span className="font-semibold text-foreground">{r.agent.label}</span> asks
        <span className="ml-auto flex items-center gap-1 tabular-nums">
          <Clock className="h-3.5 w-3.5" /> {Math.floor(left / 60000)}:{String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}
        </span>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <div className="flex -space-x-2">
          {types.map((t) => (
            <TokenIcon key={t} src={info(t)?.iconUrl ?? null} symbol={info(t)?.symbol ?? sym(symbols, t) ?? "?"} coinType={t} size={36} />
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-bold">{describeRequest(r, symbols)}</p>
          <p className="text-xs text-muted-foreground">
            ≈ {formatUsd(r.usd)}
            {i.kind === "swap" ? ` · max slippage ${(i.slippageBps / 100).toFixed(2)}%` : ` · to ${shortAddress(i.to)}`}
          </p>
        </div>
      </div>
      {i.reason && <p className="mt-3 rounded-2xl bg-white/[0.04] px-3 py-2 text-sm italic text-muted-foreground">“{i.reason}”</p>}
      {state.kind === "error" && <p className="mt-3 rounded-2xl bg-red-500/10 px-3 py-2 text-sm text-red-200">{state.msg}</p>}
      <div className="mt-4 grid grid-cols-[1fr_2fr] gap-2">
        <button onClick={reject} disabled={state.kind === "working"} className="rounded-full bg-accent py-3 font-semibold disabled:opacity-50">
          Reject
        </button>
        <button onClick={approve} disabled={state.kind === "working"} className="flex items-center justify-center gap-2 rounded-full bg-primary py-3 font-bold text-primary-foreground disabled:opacity-50">
          {state.kind === "working" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} Review & sign
        </button>
      </div>
    </div>
  );
}

function KeyCard({ k, onChange }: { k: AgentKey; onChange: () => void }) {
  const wallet = useWallet();
  const [busy, setBusy] = useState(false);
  const infos = useTokenInfos(k.policy.tokens);
  const syms = k.policy.tokens.map((t) => infos.map[t]?.symbol ?? t.split("::").pop()).join(", ");
  async function revoke() {
    setBusy(true);
    try {
      await ownerCall(wallet.getActiveKeypair(), "revoke_key", { id: k.id });
      onChange();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={`rounded-2xl border border-white/10 bg-card/60 p-4 ${k.status !== "active" ? "opacity-60" : ""}`}>
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
          <KeyRound className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 font-semibold">
            {k.label}
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${k.status === "active" ? "bg-success/15 text-success" : "bg-white/10 text-muted-foreground"}`}>{k.status}</span>
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {syms} · {formatUsd(k.policy.maxUsdPerRequest)}/request · {formatUsd(k.policy.maxUsdPerDay)}/day · slippage ≤ {(k.policy.maxSlippageBps / 100).toFixed(1)}%
            {k.policy.allowSend ? ` · sends to ${k.policy.sendTo.length} address${k.policy.sendTo.length > 1 ? "es" : ""}` : " · no sends"}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {k.status === "active" ? `Expires ${new Date(k.expiresAt).toLocaleString()}` : `Created ${new Date(k.createdAt).toLocaleDateString()}`}
            {k.lastUsedAt ? ` · last used ${new Date(k.lastUsedAt).toLocaleString()}` : " · never used"}
          </p>
        </div>
        {k.status === "active" && (
          <button onClick={revoke} disabled={busy} className="flex items-center gap-1 rounded-full bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-300 disabled:opacity-50">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />} Revoke
          </button>
        )}
      </div>
    </div>
  );
}

const TTLS: [number, string][] = [
  [1, "1 hour"],
  [24, "1 day"],
  [168, "7 days"],
  [720, "30 days"],
];
const SLIPS = [50, 100, 200];

function NewKeyForm({ onCreated }: { onCreated: (c: { credential: string; label: string }) => void }) {
  const wallet = useWallet();
  const portfolio = usePortfolio();
  const options = useMemo(() => {
    const held = (portfolio.data ?? []).map((h) => safeNorm(h.coinType));
    return [...new Set([...POPULAR_TOKENS.map(safeNorm), ...held])].slice(0, 16);
  }, [portfolio.data]);
  const infos = useTokenInfos(options);
  const [label, setLabel] = useState("My agent");
  const [tokens, setTokens] = useState<string[]>([SUI_TYPE, POPULAR_TOKENS[1]]);
  const [perReq, setPerReq] = useState("25");
  const [perDay, setPerDay] = useState("100");
  const [slip, setSlip] = useState(100);
  const [ttl, setTtl] = useState(24);
  const [allowSend, setAllowSend] = useState(false);
  const [sendTo, setSendTo] = useState("");
  const [state, setState] = useState<{ kind: "idle" | "working" | "error"; msg?: string }>({ kind: "idle" });

  async function create() {
    setState({ kind: "working" });
    try {
      const policy: AgentPolicy = {
        tokens,
        maxUsdPerRequest: Number(perReq),
        maxUsdPerDay: Number(perDay),
        maxSlippageBps: slip,
        allowSend,
        sendTo: allowSend ? sendTo.split(/[\s,]+/).filter(Boolean) : [],
      };
      const res = await ownerCall<{ credential: string; label: string }>(wallet.getActiveKeypair(), "create_key", { label, policy, ttlHours: ttl });
      onCreated(res);
    } catch (e) {
      setState({ kind: "error", msg: (e as Error).message });
    }
  }

  return (
    <div className="space-y-4">
      <label className="block">
        <span className="mb-1 block text-xs text-muted-foreground">Name</span>
        <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} className="w-full rounded-xl border bg-background/50 px-3 py-2.5 outline-none focus:border-primary" />
      </label>
      <div>
        <span className="mb-1.5 block text-xs text-muted-foreground">Tokens it may trade</span>
        <div className="flex flex-wrap gap-1.5">
          {options.map((t) => {
            const on = tokens.includes(t);
            const i = infos.map[t];
            return (
              <button
                key={t}
                onClick={() => setTokens((xs) => (on ? xs.filter((x) => x !== t) : [...xs, t]))}
                className={`flex items-center gap-1.5 rounded-full py-1 pr-3 pl-1 text-sm ${on ? "bg-primary/20 text-foreground ring-1 ring-primary/50" : "bg-white/5 text-muted-foreground"}`}
              >
                <TokenIcon src={i?.iconUrl ?? null} symbol={i?.symbol ?? "?"} coinType={t} size={22} />
                {i?.symbol ?? t.split("::").pop()}
                {on && <Check className="h-3.5 w-3.5 text-primary" />}
              </button>
            );
          })}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="mb-1 block text-xs text-muted-foreground">Max per request (USD)</span>
          <input type="number" inputMode="decimal" value={perReq} onChange={(e) => setPerReq(e.target.value)} className="w-full rounded-xl border bg-background/50 px-3 py-2.5 outline-none focus:border-primary" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-muted-foreground">Max per 24h (USD)</span>
          <input type="number" inputMode="decimal" value={perDay} onChange={(e) => setPerDay(e.target.value)} className="w-full rounded-xl border bg-background/50 px-3 py-2.5 outline-none focus:border-primary" />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <span className="mb-1 block text-xs text-muted-foreground">Max slippage</span>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-white/5 p-1 text-sm">
            {SLIPS.map((s) => (
              <button key={s} onClick={() => setSlip(s)} className={`rounded-lg py-1.5 ${slip === s ? "bg-accent font-semibold" : "text-muted-foreground"}`}>
                {s / 100}%
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="mb-1 block text-xs text-muted-foreground">Expires after</span>
          <select value={ttl} onChange={(e) => setTtl(Number(e.target.value))} className="w-full rounded-xl border bg-background/50 px-3 py-2 outline-none">
            {TTLS.map(([h, l]) => (
              <option key={h} value={h}>
                {l}
              </option>
            ))}
          </select>
        </div>
      </div>
      <label className="flex items-start gap-3 rounded-2xl bg-white/[0.04] p-3">
        <input type="checkbox" checked={allowSend} onChange={(e) => setAllowSend(e.target.checked)} className="mt-1 h-4 w-4 accent-sky-400" />
        <span className="flex-1">
          <span className="block text-sm font-semibold">Allow sends</span>
          <span className="text-xs text-muted-foreground">Only to addresses you list here. Off by default.</span>
          {allowSend && (
            <textarea value={sendTo} onChange={(e) => setSendTo(e.target.value)} rows={2} placeholder="0x… (one per line)" className="mt-2 w-full rounded-xl border bg-background/50 px-3 py-2 font-mono text-xs outline-none focus:border-primary" />
          )}
        </span>
      </label>
      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> The agent can only read balances and file requests. You approve and sign every action. Revoke the key any time.
      </p>
      {state.kind === "error" && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-200">{state.msg}</p>}
      <button onClick={create} disabled={state.kind === "working" || !tokens.length} className="flex w-full items-center justify-center gap-2 rounded-full bg-primary py-3.5 font-bold text-primary-foreground disabled:opacity-50">
        {state.kind === "working" && <Loader2 className="h-4 w-4 animate-spin" />} Create key
      </button>
    </div>
  );
}

function CreatedKey({ credential, label, onDone }: { credential: string; label: string; onDone: () => void }) {
  const config = JSON.stringify({ mcpServers: { suish: { type: "http", url: MCP_URL, headers: { Authorization: `Bearer ${credential}` } } } }, null, 2);
  return (
    <div className="space-y-4">
      <p className="rounded-2xl border border-amber-300/30 bg-amber-300/10 p-3 text-sm text-amber-100">Copy this key now. Suish only stores a fingerprint of it and can't show it again.</p>
      <CopyBox label={`Key for “${label}”`} value={credential} mono />
      <CopyBox label="MCP server URL" value={MCP_URL} mono />
      <CopyBox label="MCP config (Claude Desktop, Cursor and others)" value={config} mono multiline />
      <a href="https://modelcontextprotocol.io/quickstart/user" target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs text-primary">
        How to add an MCP server to your AI app <ExternalLink className="h-3 w-3" />
      </a>
      <button onClick={onDone} className="w-full rounded-full bg-primary py-3 font-bold text-primary-foreground">
        Done
      </button>
    </div>
  );
}

function CopyBox({ label, value, mono, multiline }: { label: string; value: string; mono?: boolean; multiline?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <span className="mb-1 block text-xs text-muted-foreground">{label}</span>
      <div className="flex items-start gap-2 rounded-xl border bg-background/50 p-2.5">
        {multiline ? <pre className={`min-w-0 flex-1 overflow-x-auto text-[11px] leading-relaxed ${mono ? "font-mono" : ""}`}>{value}</pre> : <span className={`min-w-0 flex-1 break-all text-xs ${mono ? "font-mono" : ""}`}>{value}</span>}
        <button
          onClick={() => {
            navigator.clipboard?.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }}
          aria-label={`Copy ${label}`}
          className="shrink-0 rounded-lg p-1.5 hover:bg-accent"
        >
          {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}

