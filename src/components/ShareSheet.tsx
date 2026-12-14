import { useEffect, useState } from "react";
import { Download, Share2 } from "lucide-react";
import { Sheet } from "./Sheet";
import { WalrusWriter } from "./WalrusWriter";
import { renderCard, type CardContent } from "../lib/shareCard";
import { API_ORIGIN } from "../lib/api";

/** Share a score/win card: device share sheet, X post, and an optional Walrus-hosted preview link. */
export function ShareSheet({ open, onClose, card, tweet, goTo }: { open: boolean; onClose: () => void; card: CardContent; tweet: string; goTo?: (t: string) => void }) {
  const [png, setPng] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    let made: string | null = null;
    renderCard(card).then((b) => {
      if (!alive) return;
      made = URL.createObjectURL(b);
      setPng(b);
      setUrl(made);
    });
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, card.headline, card.sub, card.kicker]);

  const file = () => new File([png!], "suish-card.png", { type: "image/png" });

  const shareImage = async () => {
    if (!png) return;
    const f = file();
    if (navigator.canShare?.({ files: [f] })) {
      await navigator.share({ files: [f], text: tweet }).catch(() => undefined);
    } else {
      const a = document.createElement("a");
      a.href = url!;
      a.download = "suish-card.png";
      a.click();
    }
  };

  const postOnX = () => {
    const text = `${tweet}\n\n${link ?? "https://suish.vercel.app"}`;
    window.open(`https://x.com/intent/tweet?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  };

  return (
    <Sheet open={open} title="Share" onClose={onClose}>
      <div className="space-y-4">
        {url ? <img src={url} alt="Share card" className="w-full rounded-xl border" /> : <div className="aspect-[1200/630] animate-pulse rounded-xl bg-card" />}
        <div className="grid grid-cols-2 gap-2">
          <button onClick={shareImage} disabled={!png} className="flex items-center justify-center gap-2 rounded-xl bg-accent py-2.5 text-sm font-semibold disabled:opacity-50">
            {"canShare" in navigator ? <Share2 className="h-4 w-4" /> : <Download className="h-4 w-4" />} Share image
          </button>
          <button onClick={postOnX} className="rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground">
            Post on X
          </button>
        </div>
        <div className="rounded-xl border bg-background/50 p-3">
          <p className="mb-2 text-xs text-muted-foreground">
            {link ? "Your card lives on Walrus — the X post will show it as a preview." : "Optional: store the card on Walrus so your X post shows it as a big preview, hosted on decentralized storage."}
          </p>
          {!link && png && (
            <WalrusWriter
              label="card"
              goTo={goTo}
              makeBlob={async () => new Uint8Array(await png.arrayBuffer())}
              attributes={(blobId) => ({ app: "suish-card", v: "1", blobId, "content-type": "image/png" })}
              onDone={(blobId) => setLink(`${API_ORIGIN}/api/card?b=${encodeURIComponent(blobId)}`)}
            />
          )}
          {link && <p className="break-all font-mono text-[11px] text-primary">{link}</p>}
        </div>
      </div>
    </Sheet>
  );
}
