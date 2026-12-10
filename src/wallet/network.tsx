import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { SuiGraphQLClient } from "@mysten/sui/graphql";

export type Network = "mainnet" | "testnet";

const GRPC_URLS: Record<Network, string> = {
  mainnet: "https://fullnode.mainnet.sui.io:443",
  testnet: "https://fullnode.testnet.sui.io:443",
};

const clients: Partial<Record<Network, SuiGrpcClient>> = {};
export function getClient(network: Network): SuiGrpcClient {
  return (clients[network] ??= new SuiGrpcClient({ network, baseUrl: GRPC_URLS[network] }));
}

// GraphQL is backed by Sui's indexer — the reliable way to read an address's history.
const GRAPHQL_URLS: Record<Network, string> = {
  mainnet: "https://graphql.mainnet.sui.io/graphql",
  testnet: "https://graphql.testnet.sui.io/graphql",
};
const gqlClients: Partial<Record<Network, SuiGraphQLClient>> = {};
export function getGraphQLClient(network: Network): SuiGraphQLClient {
  return (gqlClients[network] ??= new SuiGraphQLClient({ network, url: GRAPHQL_URLS[network] }));
}

const KEY = "suish.network";

interface NetworkCtx {
  network: Network;
  client: SuiGrpcClient;
  setNetwork: (n: Network) => void;
}

const Ctx = createContext<NetworkCtx | null>(null);

export function NetworkProvider({ children }: { children: ReactNode }) {
  const [network, setNetworkState] = useState<Network>(() => (localStorage.getItem(KEY) === "testnet" ? "testnet" : "mainnet"));
  const value = useMemo<NetworkCtx>(
    () => ({
      network,
      client: getClient(network),
      setNetwork: (n) => {
        localStorage.setItem(KEY, n);
        setNetworkState(n);
      },
    }),
    [network],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useNetwork() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useNetwork must be used inside NetworkProvider");
  return v;
}

export function explorerTxUrl(network: Network, digest: string) {
  return `https://suiscan.xyz/${network}/tx/${digest}`;
}
