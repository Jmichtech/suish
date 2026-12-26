import { api } from "./api";

export type TokenTf = "1H" | "1D" | "1W" | "1M" | "1Y";
export const TOKEN_TFS: TokenTf[] = ["1H", "1D", "1W", "1M", "1Y"];

export interface TokenPageData {
  coinType: string;
  symbol: string | null;
  name: string | null;
  iconUrl: string | null;
  priceUsd: number | null;
  change24h: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  liquidityUsd: number | null;
  holders: number | null;
  score: number | null;
  description: string | null;
  websites: string[];
  twitter: string | null;
  tf: TokenTf;
  points: { t: number; c: number }[];
  /** Some upstream pieces (chart or info) were missing; the page refetches soon. */
  partial?: boolean;
}

export async function fetchTokenPage(type: string, tf: TokenTf): Promise<TokenPageData> {
  const res = await fetch(api(`/api/token?type=${encodeURIComponent(type)}&tf=${tf}`));
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error === "not_listed" ? "not_listed" : "unavailable");
  return body as TokenPageData;
}
