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
| ✅ | Swap at the best price across Sui DEXs (Aftermath router): token search, custom coin types, slippage, price impact, route |
| 🔜 | Limit orders and DCA |
| ✅ | Perps on Aftermath: markets, long/short with leverage, positions with PnL, close, USDC deposit/withdraw |
| ✅ | Margin on DeepBook: leveraged long/short on SUI/USDC-style pools via DeepBook margin accounts, risk ratio, close, withdraw |
| ✅ | Earn: native SUI staking with validator picker + est. APY, unstake; liquid staking into afSUI, haSUI, vSUI, sSUI, stSUI |
| ✅ | Ask Yeti — AI wallet assistant: reads your balances, spot + DeepBook + perps prices, and sets up swaps/sends as one-tap buttons you review and sign (`api/yeti.ts`, key in Vercel env: `GROQ_API_KEY` or `ANTHROPIC_API_KEY`) |
| ✅ | Yeti Predicts on DeepBook Predict: live BTC up/down rounds (1–5 min), odds in cents, one-tap bet (auto-funds the Predict account from wallet USDC), queued fills, win/loss tracking, withdraw winnings |
| ✅ | Verifiable Lofi Run — deterministic weekly course (seeded PRNG, fixed timestep, shared `sim.ts`); every leaderboard score is re-simulated from its replay on the server |
| ✅ | Ghost races — race the week's #1 run; the record holder can store it on Walrus and the ghost loads from there |
| ✅ | Share cards — score and prediction-win cards (1200×630), shareable from the phone or stored on Walrus with an X preview (`/api/card`) |
| ✅ | Walrus Sites ready — `public/ws-resources.json` + `docs/WALRUS_SITES.md`; backend allows `suish.wal.app` via CORS |
| ✅ | Walrus Sync — encrypted backup of your Suish setup (account names/derivation indexes, game progress, predictions, settings — never keys) on Walrus mainnet via the upload relay; key derived from the wallet's own signature; free simulation shows exact WAL/SUI cost before signing; Restore on any device |
| ✅ | Lofi Run — snowy endless-runner mini-game with a weekly leaderboard (wallet-signed scores, server-side plausibility checks, Neon Postgres via `api/game.ts`) and a Snow Shop where snowflakes unlock app themes |

## Stack

React + Vite + TypeScript, Tailwind CSS, `@mysten/dapp-kit-react`, `@mysten/sui` (gRPC), `aftermath-ts-sdk`, `@mysten/deepbook-v3`.

## Run locally

```bash
pnpm install
pnpm dev
```
