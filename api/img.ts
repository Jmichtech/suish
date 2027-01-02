/**
 * Same-origin relay for token logos, so the 3D game can use them as WebGL textures
 * (browsers refuse cross-origin images in WebGL unless the host sends CORS headers).
 * Images only, https only, small files only; cached at the edge for a day.
 * Redirects are followed by hand so every hop passes the same host check.
 *
 *   GET /api/img?u=<https url>
 */
const MAX_BYTES = 1_000_000;
const MAX_REDIRECTS = 3;
const OK_TYPES = /^image\/(png|jpe?g|webp|gif|svg\+xml|avif)$/i;

/** Public https hosts only (no IP literals, no localhost-style names). */
function allowed(u: URL) {
  const h = u.hostname;
  return u.protocol === "https:" && !/^(\d+\.){3}\d+$/.test(h) && !h.includes(":") && !h.startsWith("[") && h.includes(".") && !/(^|\.)(localhost|internal|local)$/i.test(h);
}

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

export async function GET(req: Request): Promise<Response> {
  const raw = new URL(req.url).searchParams.get("u") ?? "";
  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return new Response("bad url", { status: 400 });
  }
  try {
    let r: Response | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!allowed(target)) return new Response("not allowed", { status: 400 });
      r = await fetch(target, { redirect: "manual", headers: { accept: "image/*" }, signal: AbortSignal.timeout(8_000) });
      const loc = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
      if (!loc) break;
      if (hop === MAX_REDIRECTS) return new Response("too many redirects", { status: 508 });
      target = new URL(loc, target);
    }
    if (!r) return new Response("unavailable", { status: 502 });
    const type = (r.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!r.ok || !OK_TYPES.test(type)) return new Response("not an image", { status: 415 });
    if (Number(r.headers.get("content-length") ?? 0) > MAX_BYTES) return new Response("too large", { status: 413 });
    const buf = await readCapped(r, MAX_BYTES);
    if (!buf) return new Response("too large", { status: 413 });
    return new Response(buf, {
      headers: {
        "content-type": type,
        "cache-control": "public, max-age=86400, s-maxage=86400",
        "x-content-type-options": "nosniff",
        // SVGs from elsewhere must never run as documents here.
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      },
    });
  } catch {
    return new Response("unavailable", { status: 502 });
  }
}
