import { Aftermath, AftermathApi, type ConfigAddresses } from "aftermath-ts-sdk";
import { getClient } from "../wallet/network";
import { API_ORIGIN } from "./api";

/**
 * Shared Aftermath SDK (swap routing, prices, perps).
 * - Its API is reached through a same-origin proxy (see vercel.json / vite.config.mts).
 * - We pass a gRPC-only AftermathApi: the SDK's default setup also builds a JSON-RPC client,
 *   which current @mysten/sui no longer supports (and none of our features need).
 */
let sdkPromise: Promise<Aftermath> | null = null;

export function getAftermath(): Promise<Aftermath> {
  if (!sdkPromise) {
    sdkPromise = (async () => {
      const baseUrl = `${API_ORIGIN}/af`;
      const res = await fetch(`${baseUrl}/api/addresses`);
      if (!res.ok) throw new Error("Couldn't reach Aftermath");
      const addresses = (await res.json()) as ConfigAddresses;
      return Aftermath.create({ network: "MAINNET", baseUrl, api: new AftermathApi(getClient("mainnet"), addresses) });
    })();
    sdkPromise.catch(() => (sdkPromise = null));
  }
  return sdkPromise;
}
