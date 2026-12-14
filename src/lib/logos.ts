import { normalizeStructTag } from "@mysten/sui/utils";

/**
 * Real logos bundled in /public/logos (crypto: web3icons, MIT; stocks: Simple Icons, CC0).
 * Served from our own origin, so they load fast, work offline-ish and can't be swapped by a third party.
 */
const BUNDLED = new Set("AAPL AAVE ADA AMD APT ARB ATOM AVAX BCH BNB BTC CETUS COIN CRCL DOGE DOT ETH FDUSD FET GOOGL HOOD INTC JUP LINK LTC META MOVE MSTR NAVI NEAR NFLX NVDA OP PAXG PEPE PLTR POL PYPL PYTH SEI SHIB SOL SUI TAO TIA TRX TSLA UNI USDC USDE USDT WBTC XAUT XRP ZEC ".trim().split(" "));

const ALIAS: Record<string, string> = {
  WETH: "ETH",
  WSOL: "SOL",
  MATIC: "POL",
  NAVX: "NAVI",
  XAU: "XAUT",
  GOLD: "XAUT",
  GOOG: "GOOGL",
  USDCE: "USDC",
  USDTE: "USDT",
};

/** Logo for a market or asset ticker (perps, predictions, pools). Not for wallet tokens: symbols can be faked. */
export function logoForSymbol(symbol?: string | null): string | null {
  if (!symbol) return null;
  let s = symbol.toUpperCase().replace(/[-/_](PERP|USD|USDC)$/, "").replace(/\.E$/, "E");
  s = s.replace(/^(1000000|1000|1M|K)(?=[A-Z]{2,})/, "");
  if (s.length > 4 && /USD[CT]?$/.test(s)) s = s.replace(/USD[CT]?$/, "");
  s = ALIAS[s] ?? s;
  return BUNDLED.has(s) ? `/logos/${s}.svg` : null;
}

// Wallet tokens get a bundled logo only by exact coin type, so a scam coin named "USDC" never borrows USDC's logo.
const BY_TYPE: Record<string, string> = {
  [normalizeStructTag("0x2::sui::SUI")]: "SUI",
  [normalizeStructTag("0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC")]: "USDC",
};

export function logoForCoinType(coinType?: string | null): string | null {
  if (!coinType) return null;
  try {
    const s = BY_TYPE[normalizeStructTag(coinType)];
    return s ? `/logos/${s}.svg` : null;
  } catch {
    return null;
  }
}
