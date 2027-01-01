/**
 * Token page data for any Sui coin: price, stats, description and a price chart,
 * from GeckoTerminal (public, no key). Cached at Vercel's edge for a minute.
 *
 *   GET /api/token?type=<coin type>&tf=1H|1D|1W|1M|1Y
 */
const GT = "https://api.geckoterminal.com/api/v2/networks/sui-network";
const HEAD = { accept: "application/json;version=20230302" };

const TF: Record<string, { unit: "minute" | "hour" | "day"; aggregate: number; limit: number }> = {
  "1H": { unit: "minute", aggregate: 1, limit: 60 },
  "1D": { unit: "minute", aggregate: 15, limit: 96 },
  "1W": { unit: "hour", aggregate: 1, limit: 168 },
  "1M": { unit: "hour", aggregate: 4, limit: 180 },
  "1Y": { unit: "day", aggregate: 1, limit: 365 },
};

const num = (v: unknown) => {
  const n = typeof v === "string" || typeof v === "number" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const COIN_TYPE = /^0x[0-9a-fA-F]{1,64}::[A-Za-z0-9_]+::[A-Za-z0-9_]+$/;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** GeckoTerminal's free API allows ~30 calls a minute; on "too many requests" wait once and retry. */
async function gt(path: string, tries = 2): Promise<any> {
  for (let i = 0; ; i++) {
    const r = await fetch(GT + path, { headers: HEAD });
    if (r.ok) return r.json();
    if (r.status === 429 && i + 1 < tries) {
      await sleep(1500);
      continue;
    }
    console.warn(`geckoterminal ${r.status} ${path.split("?")[0]}`);
    throw new Error(`upstream ${r.status}`);
  }
}

const cors = (req: Request): Record<string, string> => {
  const o = req.headers.get("origin");
  return o === "https://suish.wal.app" ? { "access-control-allow-origin": o, vary: "origin" } : {};
};

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const type = url.searchParams.get("type") ?? "";
  const tf = TF[url.searchParams.get("tf") ?? "1D"] ? (url.searchParams.get("tf") ?? "1D") : "1D";
  const headers = { "content-type": "application/json", ...cors(req) };
  if (!COIN_TYPE.test(type)) return new Response(JSON.stringify({ error: "bad coin type" }), { status: 400, headers });

  try {
    // GeckoTerminal knows native SUI only by its short address (0x2::sui::SUI), not the full 0x000…0002 form.
    const gtType = /^0x0*2::sui::SUI$/i.test(type) ? "0x2::sui::SUI" : type;
    const id = encodeURIComponent(gtType);
    // Token + its top pools in one call (was two), plus the info call; 3 calls per page with the chart.
    const [tok, info] = await Promise.all([gt(`/tokens/${id}?include=top_pools`), gt(`/tokens/${id}/info`).catch(() => null)]);
    const t = tok?.data?.attributes ?? {};
    let poolList: any[] = (tok?.included ?? []).filter((x: any) => x?.type === "pool" && x?.attributes?.address);
    // Fallback if the combined call ever comes back without pools.
    if (!poolList.length) poolList = (await gt(`/tokens/${id}/pools?page=1`).catch(() => null))?.data ?? [];
    // Deepest pool drives the chart and the 24h change.
    const top = [...poolList].sort((a, b) => (num(b.attributes?.reserve_in_usd) ?? 0) - (num(a.attributes?.reserve_in_usd) ?? 0))[0];
    const liquidity = poolList.slice(0, 10).reduce((s, p) => s + (num(p.attributes?.reserve_in_usd) ?? 0), 0);

    let points: { t: number; c: number }[] = [];
    let partial = !info || t.price_usd == null;
    let change24h: number | null = null;
    if (top) {
      const isBase = String(top.relationships?.base_token?.data?.id ?? "").toLowerCase().endsWith(type.toLowerCase());
      const ch = num(top.attributes?.price_change_percentage?.h24);
      change24h = ch == null ? null : isBase ? ch / 100 : null;
      const f = TF[tf];
      const o = await gt(`/pools/${top.attributes.address}/ohlcv/${f.unit}?aggregate=${f.aggregate}&limit=${f.limit}&currency=usd&token=${isBase ? "base" : "quote"}`).catch(() => null);
      if (!o) partial = true;
      points = ((o?.data?.attributes?.ohlcv_list ?? []) as number[][])
        .map((r) => ({ t: Number(r[0]), c: Number(r[4]) }))
        .filter((p) => p.t > 0 && p.c > 0)
        .sort((a, b) => a.t - b.t);
    }
    const price = num(t.price_usd);
    if (!points.length) partial = true; // never cache an empty chart for long
    if (change24h == null && points.length > 1 && price && tf === "1D") change24h = price / points[0].c - 1;

    const i = info?.data?.attributes ?? {};
    const body = {
      coinType: type,
      symbol: t.symbol ?? null,
      name: t.name ?? null,
      iconUrl: typeof t.image_url === "string" && t.image_url.startsWith("https://") ? t.image_url : null,
      priceUsd: price,
      change24h,
      marketCapUsd: num(t.market_cap_usd) ?? num(t.fdv_usd),
      volume24hUsd: num(t.volume_usd?.h24),
      liquidityUsd: liquidity || null,
      holders: num(i.holders?.count),
      score: num(i.gt_score),
      description: typeof i.description === "string" ? i.description.slice(0, 1200) : null,
      websites: Array.isArray(i.websites) ? i.websites.filter((w: unknown) => typeof w === "string" && /^https:\/\//.test(w)).slice(0, 3) : [],
      twitter: typeof i.twitter_handle === "string" && /^[A-Za-z0-9_]{1,15}$/.test(i.twitter_handle) ? i.twitter_handle : null,
      tf,
      points,
      partial,
    };
    // Keep good answers a while (and serve them stale while refreshing); retry soon if a piece was missing.
    const cache = partial ? "public, s-maxage=10" : "public, s-maxage=60, stale-while-revalidate=600";
    return new Response(JSON.stringify(body), { headers: { ...headers, "cache-control": cache } });
  } catch (e) {
    const notFound = e instanceof Error && /404/.test(e.message);
    return new Response(JSON.stringify({ error: notFound ? "not_listed" : "unavailable" }), {
      status: notFound ? 404 : 502,
      // Never cache a temporary failure, or every retry for the next while gets the same error.
      headers: { ...headers, "cache-control": notFound ? "public, s-maxage=300" : "no-store" },
    });
  }
}
