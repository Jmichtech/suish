<p align="center">
  <a href="https://suish.vercel.app"><img src="public/brand/og.png" alt="Suish: the Sui super wallet" width="100%" /></a>
</p>

<p align="center">
  <img src="public/brand/suish-coin.svg" width="72" alt="Suish logo" />
</p>

<h1 align="center">Suish</h1>

<p align="center">
  <b>Swish your Sui.</b><br/>
  One self-custody wallet for everything on Sui: hold, send, swap, trade, earn, predict and play.
</p>

<p align="center">
  <a href="https://suish.vercel.app"><img alt="Live app" src="https://img.shields.io/badge/Live%20app-suish.vercel.app-38bdf8?style=for-the-badge&labelColor=0b1630" /></a>
  <img alt="CLAY Hackathon III" src="https://img.shields.io/badge/CLAY%20Hackathon%20III-Lofi%20the%20Yeti%20%C3%97%20Sui-7dd3fc?style=for-the-badge&labelColor=0b1630" />
</p>

<p align="center">
  <img alt="Sui" src="https://img.shields.io/badge/Sui-mainnet-4da2ff?labelColor=0b1630" />
  <img alt="Walrus" src="https://img.shields.io/badge/Walrus-storage-38bdf8?labelColor=0b1630" />
  <img alt="DeepBook" src="https://img.shields.io/badge/DeepBook-predict%20%C2%B7%20margin-60a5fa?labelColor=0b1630" />
  <img alt="Aftermath" src="https://img.shields.io/badge/Aftermath-router%20%C2%B7%20perps-a78bfa?labelColor=0b1630" />
  <img alt="Cetus" src="https://img.shields.io/badge/Cetus-router-34d399?labelColor=0b1630" />
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61dafb?labelColor=0b1630" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178c6?labelColor=0b1630" />
</p>

---

## ✨ Why Suish

Using Sui today means hopping between a wallet, a DEX, a perps site, a staking page and a block explorer. **Suish puts all of it in one mobile-first app with its own wallet built in.** Your keys never leave your device.

On top sit the Yeti extras:

- 🧊 **Ask Yeti:** an AI assistant that reads your balances and live prices, then prepares swaps and sends as buttons you review and sign.
- 🎯 **Yeti Predictions:** BTC up-or-down rounds settled on-chain by DeepBook Predict.
- 🏂 **Lofi Run:** a weekly sled race where the server replays every leaderboard score, and records live on Walrus.

## 📱 Screens

<table>
  <tr>
    <td align="center"><img src="docs/screens/home.jpg" width="220" /><br/><sub><b>Home</b>: net worth, tokens, watchlist, trending</sub></td>
    <td align="center"><img src="docs/screens/token.jpg" width="220" /><br/><sub><b>Token page</b>: live chart, stats, buy in place</sub></td>
    <td align="center"><img src="docs/screens/swap.jpg" width="220" /><br/><sub><b>Swap</b>: market, limit, recurring</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screens/perps.jpg" width="220" /><br/><sub><b>Perps</b>: live candles, long or short</sub></td>
    <td align="center"><img src="docs/screens/predict.jpg" width="220" /><br/><sub><b>Yeti Predictions</b>: BTC up or down</sub></td>
    <td align="center"><img src="docs/screens/earn.jpg" width="220" /><br/><sub><b>Earn</b>: APY, rewards calculator</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screens/receipt.jpg" width="220" /><br/><sub><b>Receipts</b>: every transaction, fully explained</sub></td>
    <td align="center"><img src="docs/screens/explore.jpg" width="220" /><br/><sub><b>Explore</b>: Ask Yeti, Predictions, Lofi Run</sub></td>
    <td align="center"><img src="docs/screens/settings.jpg" width="220" /><br/><sub><b>Wallets</b>: balances, backup, switch</sub></td>
  </tr>
</table>

<p align="center"><sub>Screens captured with demo data.</sub></p>

## 🧭 Features

### 👛 Wallet
- Built-in self-custody wallet: create a 12-word phrase, or import a phrase or private key (Ed25519, Secp256k1, Secp256r1).
- **Wallet list** with each wallet's balance, an active check, copy, and a ⋯ menu to switch, rename, back up or remove (password required).
- Net worth across wallet, staked SUI and perps equity, with **24h PnL** in $ and %.
- Tokens, **watchlist** (⭐) and **trending** tokens from GeckoTerminal, with real logos everywhere.
- Send to an address or a **SuiNS name** (`name.sui`), receive with a QR code.
- **Receipts for every transaction:** amounts with $ value, rate, from/to, router and route, network fee breakdown, who paid gas, status, checkpoint and a shareable summary.

### 📈 Trade
- **Best price from two routers.** Every swap asks **Aftermath** and **Cetus** at the same time and uses whichever pays more, showing *"Best price via Cetus · +0.4% vs Aftermath"*. Cetus routes are test-run for free before signing.
- **Limit orders** (sell only at your price, with expiry) and **recurring buys** (DCA every hour, day or week) via Aftermath, each verified by a free dry run before you sign.
- A custom **number pad** on phones, with Max / 75% / 50% shortcuts.
- **Token pages:** price, market cap, liquidity, holders, a TradingView chart (1H to 1Y) with a pulsing live dot, and **Buy right there** with USDC or SUI.
- **Perps on Aftermath:** live candles that move on every trade (websocket), long or short with leverage, PnL and close.
- **Margin on DeepBook:** leveraged long or short with risk ratio, close and withdraw.

### 🌱 Earn
- "Earn up to X% APY" with a **rewards calculator** (per day, month, year).
- Liquid staking into afSUI, haSUI, vSUI, sSUI and stSUI, and native staking with a top-validators list.

### 🎯 Yeti Predictions (DeepBook Predict)
- Live BTC up-or-down rounds. Each contract pays $1 if you're right, $0 if not.
- Odds in cents, one-tap bets funded from your wallet USDC, win tracking and **share cards**.

### 🧊 Ask Yeti (AI)
- Chat about your own wallet: *"what's my biggest position?"*, *"swap 5 SUI to USDC"*, *"send 2 SUI to alice.sui"*.
- Replies come with **action buttons** that open the right screen pre-filled. Nothing is signed without you.
- **Private chat history**, encrypted per wallet on your device. Also available beside the trade chart.
- The AI key stays on the server (`api/yeti.ts`), never in the browser.

### 🏂 Lofi Run
A snowy endless runner with a weekly leaderboard, front and center on Home.

- **Same course for everyone each week**, seeded from the ISO week (`2026-W51`).
- **Scores you can't fake.** A deterministic simulation (`src/features/game/sim.ts`, fixed 1/120 s step, seeded PRNG) runs on both sides. You submit a replay of your taps; the server re-runs it and accepts only scores it reproduces, plus a wallet signature, an HMAC session token and a real-time check.
- **Ghost races** against this week's #1 run, step-perfect.
- **Records on Walrus 🦭**, verified by the server and used as the ghost.
- **Snow Shop** themes and 1200×630 **share cards**.

## 🦭 Walrus integration

| What | How |
|---|---|
| **Walrus Sync** | Encrypted backup of your Suish setup: account names, settings, game progress, predictions. **Never keys.** The AES key comes from a signature by your own wallet, so only that wallet can decrypt it. |
| **Record replays** | The weekly #1 run is stored as a Walrus blob, verified against the replay, then used as everyone's ghost. |
| **Share cards** | Score and win cards can be stored on Walrus; `/api/card?b=<blobId>` serves the X preview. |
| **Walrus Sites ready** | `public/ws-resources.json` and [`docs/WALRUS_SITES.md`](docs/WALRUS_SITES.md) deploy the front end to Walrus Sites. |

Before anything is written, Suish **simulates the transaction for free** and shows the exact WAL and SUI cost.

## 🔐 Security

- **Vault:** keys encrypted with AES-GCM using a PBKDF2-SHA256 key (310,000 iterations). While unlocked, only a non-extractable WebCrypto key is held, not your password.
- **Auto-lock** (15 min default), enforced by wall-clock time; other tabs lock when the vault changes.
- **Free dry runs** before limit orders, recurring buys, Cetus swaps and Walrus writes. If a test run fails, nothing is signed.
- Removing a wallet needs your password; copied secrets are wiped from the clipboard after 60 s.
- **Strict headers:** tight CSP (no inline scripts, connect-src allowlist), `frame-ancestors 'none'`, HSTS, nosniff, `no-referrer`, COOP.
- **Server:** origin allowlists, CORS and rate limits on the AI and game APIs; secrets only in Vercel env vars.

## 🏗️ Architecture

```
Browser (React SPA)                          Vercel
├─ wallet/   vault, keys, signing, notes     ├─ api/yeti.ts      Ask Yeti (Groq / Anthropic)
├─ features/ home, swap, token, perps,       ├─ api/game.js      leaderboard + replay check
│            earn, predict, yeti, game,      ├─ api/token.ts     token stats + chart (GeckoTerminal)
│            receipt                         ├─ api/trending.ts  trending Sui tokens
└─ lib/      Sui gRPC + GraphQL, routers,    ├─ api/card.ts      share-card previews from Walrus
             DeepBook, Walrus, prices        ├─ /af/*            Aftermath API proxy
                    │                        └─ /cetus/*         Cetus router proxy
                    ▼
  Sui mainnet · DeepBook · Aftermath · Cetus · Walrus        Neon Postgres (scores, replays)
```

**Stack:** React 19 · Vite · TypeScript · Tailwind CSS v4 · TanStack Query · `@mysten/sui` (gRPC + GraphQL) · `@mysten/deepbook-v3` · `@mysten/walrus` · `aftermath-ts-sdk` · `@cetusprotocol/aggregator-sdk` · lightweight-charts · Neon Postgres.

## 🚀 Run locally

```bash
pnpm install
pnpm dev          # http://localhost:5173
pnpm build        # bundles api/game.js, type-checks, builds the app
```

The wallet, swaps, staking, perps and predictions work with no setup. Ask Yeti and the leaderboard need server env vars (set in Vercel):

| Variable | Used by |
|---|---|
| `GROQ_API_KEY` or `ANTHROPIC_API_KEY` | Ask Yeti (`GROQ_MODEL` / `ANTHROPIC_MODEL` optional) |
| `SUISH_DATABASE_URL` | Lofi Run leaderboard (Postgres) |
| `GAME_SECRET` | Signs game session tokens |
| `LOFI_WEEKLY_PRIZE` | Optional prize text on the leaderboard |

## 🗂️ Project layout

```
src/wallet/          vault, keys, provider, onboarding, settings, Walrus Sync
src/features/        home, swap, token, perps, earn, predict, yeti, game, receipt
src/features/game/   sim.ts (shared with the server), engine.ts, LofiRun.tsx
src/lib/             routers (Aftermath + Cetus), orders, DeepBook, Predict, prices, receipts, Walrus
server/game.ts       leaderboard source → bundled to api/game.js
api/                 Vercel functions
docs/                Walrus Sites guide, screenshots
public/brand/        logo, icons, link-preview image
```

## 🛣️ Roadmap

- Suish on Walrus Sites under a SuiNS name
- A third router (7K) once its SDK supports the current Sui toolkit
- Weekly $LOFI prizes paid out to the Lofi Run leaderboard
- Price-at-time values on receipts

---

<p align="center">
  <img src="public/brand/suish-coin.svg" width="28" alt="" /><br/>
  <sub>Built by <a href="https://github.com/Jmichtech">Jmichtech</a> for CLAY Hackathon III</sub>
</p>
