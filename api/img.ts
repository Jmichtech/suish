/**
 * Same-origin relay for token logos, so the 3D game can use them as WebGL textures
 * (browsers refuse cross-origin images in WebGL unless the host sends CORS headers).
 * Images only, https only, small files only; cached at the edge for a day.
 *
 *   GET /api/img?u=<https url>
 */
const MAX_BYTES = 1_000_000;
const OK_TYPES = /^image\/(png|jpe?g|webp|gif|svg\+xml|avif)$/i;

export async function GET(req: Request): Promise<Response> {
  const raw = new URL(req.url).searchParams.get("u") ?? "";
  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return new Response("bad url", { status: 400 });
  }
  // Public https hosts only (no IP literals, no localhost-style names).
  if (target.protocol !== "https:" || /^(\d+\.){3}\d+$/.test(target.hostname) || target.hostname.includes(":") || !target.hostname.includes(".") || /(^|\.)(localhost|internal|local)$/i.test(target.hostname)) {
    return new Response("not allowed", { status: 400 });
  }
  try {
    const r = await fetch(target, { redirect: "follow", headers: { accept: "image/*" }, signal: AbortSignal.timeout(8_000) });
    const type = (r.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!r.ok || !OK_TYPES.test(type)) return new Response("not an image", { status: 415 });
    const len = Number(r.headers.get("content-length") ?? 0);
    if (len > MAX_BYTES) return new Response("too large", { status: 413 });
    const buf = await r.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) return new Response("too large", { status: 413 });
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
