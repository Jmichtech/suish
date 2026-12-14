import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Copy, Check } from "lucide-react";
import { Sheet } from "../components/Sheet";

export function ReceiveSheet({ open, onClose, address, name }: { open: boolean; onClose: () => void; address: string; name?: string | null }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard can be blocked; the address is still visible to copy by hand */
    }
  }

  return (
    <Sheet open={open} title="Receive" onClose={onClose}>
      <div className="flex flex-col items-center gap-4">
        <div className="rounded-2xl bg-white p-4">
          <QRCodeSVG value={address} size={200} />
        </div>
        {name && <p className="text-lg font-semibold text-primary">{name}</p>}
        <p className="break-all rounded-xl bg-background/50 p-3 text-center font-mono text-xs">{address}</p>
        <button onClick={copy} className="flex w-full items-center justify-center gap-2 rounded-full bg-primary py-3 font-semibold text-primary-foreground">
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copied ? "Copied" : "Copy address"}
        </button>
        <p className="text-center text-xs text-muted-foreground">Only send Sui network assets to this address.</p>
      </div>
    </Sheet>
  );
}
