import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Plus, Settings } from "lucide-react";
import { useWallet } from "../WalletProvider";
import { shortAddress } from "../../lib/format";

export function avatarColor(address: string) {
  const hue = parseInt(address.slice(2, 8), 16) % 360;
  return `linear-gradient(135deg, hsl(${hue} 80% 70%), hsl(${(hue + 60) % 360} 80% 45%))`;
}

export function AccountAvatar({ address, size = 28 }: { address: string; size?: number }) {
  return <span className="inline-block shrink-0 rounded-full" style={{ width: size, height: size, background: avatarColor(address) }} />;
}

export function AccountSwitcher({ onOpenSettings }: { onOpenSettings: () => void }) {
  const wallet = useWallet();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [open]);

  if (!wallet.active) return null;

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(!open)} className="flex items-center gap-2.5 rounded-full py-1 pr-2 text-left">
        <AccountAvatar address={wallet.active.address} size={34} />
        <span className="min-w-0">
          <span className="flex items-center gap-0.5 text-sm leading-tight font-semibold">
            <span className="max-w-32 truncate">{wallet.active.name}</span>
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          </span>
          <span className="block font-mono text-[11px] leading-tight text-muted-foreground">{shortAddress(wallet.active.address)}</span>
        </span>
      </button>

      {open && (
        <div className="absolute left-0 z-50 mt-2 w-72 overflow-hidden rounded-2xl border bg-card shadow-2xl">
          <ul className="max-h-72 overflow-y-auto p-1.5">
            {wallet.accounts.map((a) => (
              <li key={a.id}>
                <button
                  onClick={() => {
                    wallet.setActive(a.id);
                    setOpen(false);
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-accent"
                >
                  <AccountAvatar address={a.address} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{a.name}</p>
                    <p className="font-mono text-xs text-muted-foreground">{shortAddress(a.address)}</p>
                  </div>
                  {a.id === wallet.active?.id && <Check className="h-4 w-4 text-primary" />}
                </button>
              </li>
            ))}
          </ul>
          <div className="border-t p-1.5">
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await wallet.addAccount();
                } finally {
                  setBusy(false);
                  setOpen(false);
                }
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-sm hover:bg-accent disabled:opacity-50"
            >
              <Plus className="h-4 w-4 text-primary" /> {busy ? "Adding…" : "Add account"}
            </button>
            <button
              onClick={() => {
                setOpen(false);
                onOpenSettings();
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-sm hover:bg-accent"
            >
              <Settings className="h-4 w-4 text-primary" /> Manage accounts & settings
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
