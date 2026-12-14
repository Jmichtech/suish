import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { normalizeStructTag } from "@mysten/sui/utils";
import { Search, Loader2 } from "lucide-react";
import { Sheet } from "../../components/Sheet";
import { TokenIcon } from "../../components/TokenIcon";
import { formatAmount, formatUsd, shortAddress } from "../../lib/format";
import { POPULAR_TOKENS, isCoinType } from "../../lib/tokens";
import { tokenInfoQuery, useTokenInfos, type TokenInfo } from "../../hooks/useTokenInfo";
import type { TokenHolding } from "../../hooks/usePortfolio";

export function TokenPicker({
  open,
  onClose,
  onSelect,
  holdings,
  exclude,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (t: TokenInfo) => void;
  holdings: TokenHolding[];
  exclude?: string;
}) {
  const [q, setQ] = useState("");
  const popular = useTokenInfos(POPULAR_TOKENS);
  const pasted = isCoinType(q) ? normalizeStructTag(q.trim()) : null;
  const custom = useQuery({ ...tokenInfoQuery(pasted ?? "0x2::sui::SUI"), enabled: !!pasted });

  const rows = useMemo(() => {
    const byType = new Map<string, { info: TokenInfo; holding?: TokenHolding }>();
    for (const h of holdings) byType.set(h.coinType, { info: h, holding: h });
    for (const t of POPULAR_TOKENS) {
      const info = popular.map[t];
      if (info && !byType.has(t)) byType.set(t, { info });
    }
    const needle = q.trim().toLowerCase();
    return [...byType.values()]
      .filter((r) => r.info.coinType !== exclude)
      .filter((r) => !needle || pasted || r.info.symbol.toLowerCase().includes(needle) || r.info.name.toLowerCase().includes(needle))
      .sort((a, b) => (b.holding?.valueUsd ?? 0) - (a.holding?.valueUsd ?? 0));
  }, [holdings, popular.map, q, exclude, pasted]);

  function pick(t: TokenInfo) {
    onSelect(t);
    setQ("");
    onClose();
  }

  return (
    <Sheet open={open} title="Select a token" onClose={onClose}>
      <div className="relative mb-3">
        <Search className="absolute top-3 left-3 h-4 w-4 text-muted-foreground" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name or paste coin type"
          className="w-full rounded-xl border bg-background/50 py-2.5 pr-3 pl-9 text-sm outline-none focus:border-primary"
          autoFocus
          spellCheck={false}
        />
      </div>

      <ul className="-mx-2 max-h-[55vh] overflow-y-auto">
        {pasted && !rows.some((r) => r.info.coinType === pasted) && (
          <li>
            {custom.isFetching ? (
              <div className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Looking up token…
              </div>
            ) : custom.data ? (
              <TokenRow info={custom.data} onClick={() => pick(custom.data!)} note="Custom token — check the address before trading" />
            ) : (
              <p className="px-3 py-3 text-sm text-destructive-foreground">No token found at that address on mainnet.</p>
            )}
          </li>
        )}
        {rows.map((r) => (
          <li key={r.info.coinType}>
            <TokenRow info={r.info} holding={r.holding} onClick={() => pick(r.info)} />
          </li>
        ))}
        {popular.loading && !rows.length && (
          <li className="flex justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </li>
        )}
      </ul>
    </Sheet>
  );
}

function TokenRow({ info, holding, onClick, note }: { info: TokenInfo; holding?: TokenHolding; onClick: () => void; note?: string }) {
  return (
    <button onClick={onClick} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-accent">
      <TokenIcon src={info.iconUrl} symbol={info.symbol} coinType={info.coinType} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{info.symbol}</p>
        <p className="truncate text-xs text-muted-foreground">{note ?? (info.name || shortAddress(info.coinType))}</p>
      </div>
      {holding && (
        <div className="text-right text-sm">
          <p>{formatAmount(holding.amount)}</p>
          <p className="text-xs text-muted-foreground">{formatUsd(holding.valueUsd)}</p>
        </div>
      )}
    </button>
  );
}
