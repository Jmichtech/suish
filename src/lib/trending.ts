import { api } from "./api";
import type { TrendingToken } from "../../api/trending";

export type { TrendingToken };

export async function fetchTrending(): Promise<TrendingToken[]> {
  const res = await fetch(api("/api/trending"));
  const body = await res.json().catch(() => ({}));
  if (!res.ok && !body?.tokens?.length) throw new Error("Couldn't load trending tokens");
  return Array.isArray(body.tokens) ? body.tokens : [];
}

export const trendingQuery = { queryKey: ["trending"], queryFn: fetchTrending, staleTime: 60_000, refetchInterval: 120_000 };
