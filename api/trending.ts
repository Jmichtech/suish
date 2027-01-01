/**
 * Trending tokens on Sui, from GeckoTerminal's trending pools (public, no key).
 * Cached at Vercel's edge for 2 minutes so every visitor shares one upstream call.
 */
const CG_KEY = String(((globalThis as any).process?.env ?? {}).COINGECKO_API_KEY ?? "").trim();
// Same data through CoinGecko's on-chain API when a free Demo key is set (Suish's own rate limit).
const BASE = CG_KEY ? "https://api.coingecko.com/api/v3/onchain/networks/sui-network" : "https://api.geckoterminal.com/api/v2/networks/sui-network";
const HEAD: Record<string, string> = CG_KEY ? { accept: "application/json", "x-cg-demo-api-key": CG_KEY } : { accept: "application/json;version=20230302" };
const UPSTREAM = (page: number) => `${BASE}/trending_pools?include=base_token,quote_token&page=${page}`;
const SKIP = new Set(["SUI", "USDC", "USDT", "WUSDC", "WUSDT", "USDY", "AUSD", "BUCK", "FDUSD", "USDB", "SUIUSDT"]);

export interface TrendingToken {
  coinType: string;
  symbol: string;
  name: string;
  iconUrl: string | null;
  priceUsd: number | null;
  change24h: number | null; // fraction, 0.05 = +5%
  volume24hUsd: number | null;
  marketCapUsd: number | null;
}

const num = (v: unknown) => {
  const n = typeof v === "string" || typeof v === "number" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

const cors = (req: Request): Record<string, string> => {
  const o = req.headers.get("origin");
  return o === "https://suish.wal.app" ? { "access-control-allow-origin": o, vary: "origin" } : {};
};

export async function GET(req: Request): Promise<Response> {
  const headers = { "content-type": "application/json", ...cors(req) };
  try {
    // Two pages of trending pools (20 each) so the list still has ~25 tokens after de-duplication.
    const pages = await Promise.all(
      [1, 2].map(async (n) => {
        const r = await fetch(UPSTREAM(n), { headers: HEAD });
        if (!r.ok) {
          if (n === 1) throw new Error(`upstream ${r.status}`);
          return { data: [], included: [] };
        }
        return r.json();
      }),
    );
    const body: any = { data: pages.flatMap((p: any) => p.data ?? []), included: pages.flatMap((p: any) => p.included ?? []) };
    const tokens = new Map<string, any>();
    for (const t of body.included ?? []) if (t.type === "token") tokens.set(t.id, t.attributes ?? {});

    const out: TrendingToken[] = [];
    const seen = new Set<string>();
    for (const pool of body.data ?? []) {
      const a = pool.attributes ?? {};
      const baseId = pool.relationships?.base_token?.data?.id;
      const base = tokens.get(baseId);
      if (!base?.address || !base.symbol) continue;
      const sym = String(base.symbol).toUpperCase();
      // Stablecoins aren't "trending"; skip anything priced like one.
      if (SKIP.has(sym) || /^(US|USD)/.test(sym) && Math.abs((num(a.base_token_price_usd) ?? 0) - 1) < 0.02 || seen.has(base.address)) continue;
      seen.add(base.address);
      const change = num(a.price_change_percentage?.h24);
      out.push({
        coinType: String(base.address),
        symbol: String(base.symbol),
        name: String(base.name ?? base.symbol),
        iconUrl: typeof base.image_url === "string" && base.image_url.startsWith("https://") ? base.image_url : null,
        priceUsd: num(a.base_token_price_usd),
        change24h: change == null ? null : change / 100,
        volume24hUsd: num(a.volume_usd?.h24),
        marketCapUsd: num(a.market_cap_usd) ?? num(a.fdv_usd),
      });
      if (out.length >= 30) break;
    }
    return new Response(JSON.stringify({ tokens: out, updatedAt: Date.now() }), {
      headers: { ...headers, "cache-control": "public, s-maxage=120, stale-while-revalidate=600" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ tokens: [], error: e instanceof Error ? e.message : "failed" }), {
      status: 502,
      headers: { ...headers, "cache-control": "public, s-maxage=20" },
    });
  }
}
