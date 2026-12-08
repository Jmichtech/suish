# Suish — swish your Sui

One app for everything on Sui: hold, send, swap, trade perps, earn and play. Built for CLAY Hackathon III (Lofi the Yeti × Sui).

## Features

| Status | Feature |
|---|---|
| ✅ | Built-in self-custody wallet: create, import (phrase or private key), multiple accounts, export keys, password lock + auto-lock |
| ✅ | Portfolio: net worth (wallet + staked + perps), allocation bar, token details, hide small balances, unverified-token filter, privacy toggle |
| ✅ | Activity feed: sends, receives, swaps and staking with amounts |
| ✅ | $LOFI spotlight with one-tap buy, icy Yeti theme |
| ✅ | Send to an address or a SuiNS name (`name.sui`) |
| ✅ | Receive with QR code |
| ✅ | Swap at the best price across Sui DEXs (7K aggregator): token search, custom coin types, slippage, price impact, route |
| 🔜 | Limit orders and DCA |
| ✅ | Perps on Aftermath: markets, long/short with leverage, positions with PnL, close, USDC deposit/withdraw |
| ✅ | Margin on DeepBook: leveraged long/short on SUI/USDC-style pools via DeepBook margin accounts, risk ratio, close, withdraw |
| ✅ | Earn: native SUI staking with validator picker + est. APY, unstake; liquid staking into afSUI, haSUI, vSUI, sSUI, stSUI |
| 🔜 | Ask Yeti — AI that builds and explains transactions |
| 🔜 | Yeti Predicts (DeepBook Predict) |
| 🔜 | Lofi Run mini-game |

## Stack

React + Vite + TypeScript, Tailwind CSS, `@mysten/dapp-kit-react`, `@mysten/sui` (gRPC), `@bluefin-exchange/bluefin7k-aggregator-sdk`.

## Run locally

```bash
pnpm install
pnpm dev
```
