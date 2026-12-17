import { WatchStar } from "./WatchStar";
import { useState } from "react";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Check, Copy, ExternalLink } from "lucide-react";
import { Sheet } from "../../components/Sheet";
import { TokenIcon } from "../../components/TokenIcon";
import { formatAmount, formatUsd, shortAddress } from "../../lib/format";
import type { TokenHolding } from "../../hooks/usePortfolio";

export function TokenSheet({
  token,
  onClose,
  onSend,
  onReceive,
  onSwap,
}: {
  token: TokenHolding | null;
  onClose: () => void;
  onSend: (t: TokenHolding) => void;
  onReceive: () => void;
  onSwap: (t: TokenHolding) => void;
}) {
  const [copied, setCopied] = useState(false);
  if (!token) return null;

  return (
    <Sheet open={!!token} title={token.name || token.symbol} onClose={onClose}>
      <div className="relative flex flex-col items-center text-center">
        <WatchStar coinType={token.coinType} className="absolute top-0 right-0" />
        <TokenIcon src={token.iconUrl} symbol={token.symbol} coinType={token.coinType} size={56} />
        <p className="mt-3 text-3xl font-bold">
          {formatAmount(token.amount)} <span className="text-lg text-muted-foreground">{token.symbol}</span>
        </p>
        <p className="text-sm text-muted-foreground">{formatUsd(token.valueUsd)}</p>
        {token.priceUsd != null && <p className="mt-1 text-xs text-muted-foreground">1 {token.symbol} = {formatUsd(token.priceUsd)}</p>}
      </div>

      <div className="mt-5 grid grid-cols-3 gap-2">
        {[
          { label: "Send", icon: <ArrowUpRight />, on: () => onSend(token) },
          { label: "Receive", icon: <ArrowDownLeft />, on: onReceive },
          { label: "Swap", icon: <ArrowLeftRight />, on: () => onSwap(token) },
        ].map((b) => (
          <button key={b.label} onClick={b.on} className="flex flex-col items-center gap-1 rounded-xl bg-accent/70 py-3 text-sm font-medium [&_svg]:h-5 [&_svg]:w-5 [&_svg]:text-primary">
            {b.icon}
            {b.label}
          </button>
        ))}
      </div>

      <div className="mt-5 space-y-2 rounded-xl bg-background/40 p-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Coin type</span>
          <button
            onClick={() => {
              navigator.clipboard?.writeText(token.coinType);
              setCopied(true);
              setTimeout(() => setCopied(false), 1200);
            }}
            className="flex items-center gap-1 font-mono"
          >
            {shortAddress(token.coinType)} {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          </button>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground">Decimals</span>
          <span>{token.decimals}</span>
        </div>
        <a className="flex items-center justify-between text-primary" href={`https://suiscan.xyz/mainnet/coin/${token.coinType}`} target="_blank" rel="noreferrer">
          View on Suiscan <ExternalLink className="h-3 w-3" />
        </a>
      </div>
    </Sheet>
  );
}
