// Share-card landing page for X/Telegram previews.
//   /api/card?b=<blobId>    → tiny HTML page with Open Graph tags, then sends people to the app
//   /api/card?img=<blobId>  → the card image itself, fetched from Walrus and served as image/png
// The image lives on Walrus; this endpoint only adds the headers social sites need.

const AGGREGATOR = "https://aggregator.walrus-mainnet.walrus.space";
const BLOB_RE = /^[A-Za-z0-9_-]{20,80}$/;
const MAX_CARD = 3_000_000;

/** Reads the body but stops once it passes `max` bytes. */
async function readCapped(r: Response, max: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!r.body) {
    const b = new Uint8Array(await r.arrayBuffer());
    return b.byteLength > max ? null : b;
  }
  const reader = r.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.byteLength;
  }
  return out;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const img = url.searchParams.get("img");
  if (img) {
    if (!BLOB_RE.test(img)) return new Response("Bad blob id", { status: 400 });
    const res = await fetch(`${AGGREGATOR}/v1/blobs/${encodeURIComponent(img)}`);
    if (!res.ok) return new Response("Not found on Walrus", { status: 404 });
    if (Number(res.headers.get("content-length") ?? 0) > MAX_CARD) return new Response("Not a card", { status: 415 });
    const bytes = await readCapped(res, MAX_CARD);
    // Only serve real PNGs (magic bytes) so this can't be used to host arbitrary content.
    const png = !!bytes && bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    if (!bytes || !png) return new Response("Not a card", { status: 415 });
    return new Response(bytes, { headers: { "content-type": "image/png", "cache-control": "public, max-age=31536000, immutable" } });
  }

  const b = url.searchParams.get("b") ?? "";
  if (!BLOB_RE.test(b)) return Response.redirect("https://suish.vercel.app/", 302);
  const image = `${url.origin}/api/card?img=${encodeURIComponent(b)}`;
  const title = "Suish — the Sui super-wallet";
  const desc = "Swap, trade, earn, predict and play Lofi Run. Card stored on Walrus.";
  const html = `<!doctype html><html><head><meta charset="utf-8">
<title>${esc(title)}</title>
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(image)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:site" content="@lofitheyeti">
<meta name="twitter:image" content="${esc(image)}">
<meta http-equiv="refresh" content="0;url=https://suish.vercel.app/#game">
</head><body><a href="https://suish.vercel.app/#game">Open Suish</a></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
