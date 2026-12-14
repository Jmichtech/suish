<p align="center">
  <img src="public/favicon.svg" width="88" alt="Suish logo" />
</p>

<h1 align="center">Suish</h1>

<p align="center"><b>Swish your Sui.</b> One self-custody app for everything on Sui: hold, send, swap, trade, earn, predict and play.</p>

<p align="center">
  <a href="https://suish.vercel.app"><b>Live app → suish.vercel.app</b></a>
  &nbsp;·&nbsp; Built for <b>CLAY Hackathon III</b> (Lofi the Yeti × Sui)
</p>

---

## Why Suish

Using Sui today means hopping between a wallet, a DEX, a perps site, a staking page and a block explorer. Suish puts all of it in one mobile-first app with its own wallet built in. Your keys never leave your device.

On top of that sit three extras:

- **Ask Yeti**, an AI assistant that reads your balances and live prices, then prepares swaps and sends as buttons you review and sign.
- **Lofi Run**, a mini-game where the server replays every leaderboard score and records can live on Walrus.
- **Walrus** as the app's storage layer for encrypted backups, record replays and share cards. Every write is priced with a free simulation before you sign.

## Features

### Wallet
- Built-in self-custody wallet. Create a 12-word phrase or import a phrase or a private key (Ed25519, Secp256k1, Secp256r1).
- Multiple accounts, renaming, key export behind your password, and Mainnet or Testnet.
- Net worth across wallet, staked SUI and perps equity, with **24h PnL** in $ and %.
- Per-token prices and 24h change, an allocation bar, hide-small-balances, an unverified-token filter and a privacy toggle.
- Activity feed for sends, receives, swaps and staking.
- Send to an address or a **SuiNS name** (`name.sui`), with a review step that shows the full address and warns on a send to yourself.
- Receive with a QR code.
- **$LOFI spotlight** with one-tap buy.

### Trade
- **Swap** at the best price across Sui DEXs via the Aftermath router: token search, custom coin types, slippage up to 10%, price impact (over 15% needs an explicit confirm) and the route shown.
- **Perps on Aftermath:** markets, long or short with leverage, positions with PnL, close, and USDC deposit and withdraw.
- **Margin on DeepBook:** leveraged long or short through DeepBook margin accounts, with risk ratio, close and withdraw.

### Earn
- Native SUI staking with a validator picker, estimated APY and unstake.
- Liquid staking into afSUI, haSUI, vSUI, sSUI and stSUI.

### Yeti Predicts (DeepBook Predict)
- Live BTC up-or-down rounds of 1 to 5 minutes. Each contract pays $1 if you're right and $0 if not.
- Odds in cents and a one-tap bet that funds the Predict account from your wallet USDC automatically.
- Queued fills, win/loss tracking, winnings withdrawal, and a **share card** for every win.

### Ask Yeti (AI)
- Chat about your own wallet: "what's my biggest position?", "swap 5 SUI to USDC", "send 2 SUI to alice.sui".
- Yeti sees your balances plus spot, DeepBook and perps prices, and answers with **action buttons** that open the right screen pre-filled. Nothing is signed without you.
- The AI key stays on the server in `api/yeti.ts` (Groq or Anthropic), never in the browser.

### Lofi Run 🏂
A snowy endless runner with a weekly prize leaderboard.

- **Same course for everyone each week.** The track is generated from a seed of the ISO week (`2026-W51`), so every player sees the same course.
- **Scores you can't fake.** The game runs on a deterministic simulation (`src/features/game/sim.ts`) with a fixed 1/120 s timestep and a seeded PRNG. You submit a replay, which is just the steps where you tapped. The server re-runs the same `sim.ts` and accepts only scores that the replay reproduces. It also checks:
  - your wallet signature
  - an HMAC session token
  - that the run didn't finish faster than real time
- **Ghost races.** Race a translucent ghost of this week's #1 run, step-perfect.
- **Records on Walrus.** The #1 player can store their record replay on Walrus. The server fetches it from the Walrus aggregator, checks it against the verified run, and marks it 🦭. The ghost then loads straight from Walrus.
- **Snow Shop.** Snowflakes collected in runs unlock app themes (Aurora, Sunset, Violet, Gold).
- **Share cards.** A 1200×630 score card to share as an image or post on X.

## Walrus integration

| What | How |
|---|---|
| **Walrus Sync** | An encrypted backup of your Suish setup: account names and derivation indexes, settings, game progress and predictions. **Never keys.** The AES key comes from a signature by your own wallet, so only that wallet can decrypt it. Restore on any device. |
| **Record replays** | The weekly #1 run is stored as a Walrus blob, verified by the server against the replay, then used as the ghost for everyone. |
| **Share cards** | Score and win cards can be stored on Walrus. `/api/card?b=<blobId>` serves the X preview from that blob. |
| **Walrus Sites ready** | `public/ws-resources.json` and [`docs/WALRUS_SITES.md`](docs/WALRUS_SITES.md) deploy the whole front end to Walrus Sites. The API already allows `suish.wal.app`. |

Writes use the official mainnet upload relay. Before anything is signed, Suish **simulates the register transaction for free** and shows the exact WAL and SUI cost.

## Security

- **Vault:** keys are encrypted with AES-GCM using a key derived by PBKDF2-SHA256 (310,000 iterations). While unlocked, the session holds a non-extractable WebCrypto key, not your password.
- **Auto-lock** after 15 minutes by default, enforced by wall-clock time even when the tab sleeps. Other tabs lock when the vault changes.
- Removing an account needs your password. Copied secrets are wiped from the clipboard after 60 seconds.
- Failed transactions show the on-chain reason and digest.
- **Strict headers:** a tight Content-Security-Policy (no inline scripts, a connect-src allowlist), `frame-ancestors 'none'`, HSTS, nosniff, `no-referrer` and COOP.
- **Server:** origin allowlists, per-request CORS and rate limits on the AI and game APIs, and secrets only in Vercel env vars.

## Architecture

```
Browser (React SPA)                         Vercel functions
├─ wallet/   vault, keys, signing           ├─ api/yeti.ts   Ask Yeti (Groq / Anthropic)
├─ features/ home, swap, perps, earn,       ├─ api/game.js   leaderboard + replay check
│            predict, yeti, game            │    (bundled from server/game.ts + sim.ts)
└─ lib/      Sui gRPC + GraphQL,            ├─ api/card.ts   share-card previews from Walrus
             Aftermath, DeepBook,           └─ /af/*         Aftermath API proxy
             Walrus, prices
                     │                                   │
                     ▼                                   ▼
      Sui mainnet · DeepBook · Aftermath · Walrus     Neon Postgres (scores, replays)
```

**Stack:** React 19, Vite, TypeScript, Tailwind CSS v4, TanStack Query, `@mysten/sui` (gRPC and GraphQL), `@mysten/deepbook-v3`, `@mysten/walrus`, `aftermath-ts-sdk`, Neon serverless Postgres.

## Run locally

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
| `LOFI_WEEKLY_PRIZE` | Optional prize text shown on the leaderboard |

## Project layout

```
src/wallet/          vault encryption, keys, provider, onboarding, settings, Walrus Sync UI
src/features/        home, swap, perps (Aftermath + DeepBook margin), earn, predict, yeti, game
src/features/game/   sim.ts (deterministic, shared with the server), engine.ts (renderer), LofiRun.tsx
src/lib/             Aftermath, DeepBook, Predict, prices, Walrus, share cards
server/game.ts       leaderboard source → bundled to api/game.js
api/                 Vercel functions
docs/                Walrus Sites deploy guide
```

## Roadmap

- Limit orders and DCA
- Suish on Walrus Sites under a SuiNS name
- Weekly $LOFI prizes paid out to the leaderboard

---

Built by [Jmichtech](https://github.com/Jmichtech)
