<p align="center">
  <a href="https://suish.vercel.app"><img src="public/brand/og.png" alt="Suish: the Sui super wallet" width="100%" /></a>
</p>

# Suish

> **One wallet for everything on Sui. You hold the keys. You sign every action.**

Suish is a self-custody Sui wallet with trading, earning, predictions, an AI assistant and a game built in. It runs in the browser, keeps your keys encrypted on your device, and previews every transaction before you sign it.

AI agents can connect to Suish over MCP and ask your wallet to trade. They never get your keys, they can only act inside limits you set, and every request waits for you to review and sign it.

**[Open Suish](https://suish.vercel.app)** · **[Connect an AI agent](#ai-agent-access-yeti-connect)** · **[Read the security model](#trust-and-security-model)**

## Note for judges

Honest note: I'm a builder, not a presenter, and my [demo video](https://youtu.be/EOtun-zYLAA) doesn't do the app justice. It also runs a little past 5 minutes.

The best way to judge Suish is to try it:

1. Open [suish.vercel.app](https://suish.vercel.app) in a private window.
2. Tap **Try the demo, no money needed**.
3. Explore every feature with a sample wallet and live market data. Nothing gets signed.

The rest of this README covers how everything works.

Suish runs on Sui mainnet and was built for CLAY Hackathon III (Lofi the Yeti × Sui). It is experimental software. It holds no user funds, has no access to your keys, and charges no application fee today.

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
  <img alt="MCP" src="https://img.shields.io/badge/MCP-agent%20access-fcd34d?labelColor=0b1630" />
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61dafb?labelColor=0b1630" />
</p>

## One wallet, two ways to act

| | You | An AI agent |
|---|---|---|
| How it connects | Opens suish.vercel.app and unlocks the wallet with a password | Calls `/api/mcp` with an agent key you created |
| What it can do | Everything in the app | Read balances, request swaps, request sends to addresses you allowed |
| Limits | None beyond your balance | Allowed tokens, USD per request, USD per day, max slippage, send allowlist, expiry |
| Who signs | You | You. The agent's request lands in your inbox and waits |
| Keys | Encrypted on your device | Never sent, never visible |

## Features

| Product | Implementation |
|---|---|
| Wallet | Built-in self-custody wallet. Create a 12-word phrase or import a phrase or private key (Ed25519, Secp256k1, Secp256r1). Several wallets, each with its own balance, rename, backup and remove |
| Portfolio | Net worth across wallet, staked SUI and perps equity, 24h PnL, holdings, watchlist and trending tokens |
| Send and receive | Send to an address or a SuiNS name, receive with a QR code. USDC and other stablecoins on Sui's gasless list send for free, with no SUI needed for gas |
| Transaction preview | Every transaction runs as a free simulation first. You see what leaves the wallet, what arrives, objects handed over and the network fee. Unexpected outflows are flagged before signing |
| Swap | Market swaps quoted from Aftermath and Cetus side by side. Pick Auto, Aftermath or Cetus. Quotes expire after 30 seconds and are refreshed before signing |
| Limit and recurring | Limit orders with expiry and recurring buys (hourly, daily, weekly) through Aftermath, each checked with a dry run |
| Token pages | Price, market cap, liquidity, holders, chart from 1H to 1Y, and buy in place with USDC or SUI |
| Perps | Aftermath perpetuals with live candles over websocket, long or short with leverage, PnL and close |
| Margin | DeepBook margin with risk ratio, close and withdraw |
| Earn | Liquid staking into afSUI, haSUI, vSUI, sSUI and stSUI, native staking with a validator list, and a rewards calculator |
| Yeti Predictions | BTC up-or-down rounds on DeepBook Predict. Each round is labelled with its end time. A right call pays $1 a share |
| Ask Yeti | AI assistant that reads your wallet and live prices and prepares swaps and sends as buttons you review. Full-height chat workspace on desktop, slide-in history on mobile, history encrypted on your device |
| Yeti Connect | Agent keys, a request inbox and an MCP server so outside AI agents can ask your wallet to trade |
| Lofi Run | A 3D sled runner that opens as its own app inside the wallet. Seven worlds with three zones each, a weekly leaderboard checked by replay, ghost races and a snow shop |
| Receipts | Every transaction explained: amounts with USD value, rate, route, fee breakdown, status and checkpoint |
| Walrus | Encrypted settings backup, leaderboard record replays and share cards stored on Walrus |

Stablecoins on the gasless list (USDC, USDSUI, SUI_USDE, USDY, FDUSD, AUSD, USDB) follow Sui's protocol allowlist, which can change between protocol versions. Gasless transfers need at least 0.01 and only apply to plain sends.

## Screens

<table>
  <tr>
    <td align="center"><img src="docs/screens/home.jpg" width="220" /><br/><sub><b>Home</b>: net worth, tokens, watchlist, trending</sub></td>
    <td align="center"><img src="docs/screens/token.jpg" width="220" /><br/><sub><b>Token page</b>: live chart, stats, buy in place</sub></td>
    <td align="center"><img src="docs/screens/swap.jpg" width="220" /><br/><sub><b>Swap</b>: Aftermath vs Cetus route picker</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screens/review.jpg" width="220" /><br/><sub><b>Transaction preview</b>: simulated before you sign</sub></td>
    <td align="center"><img src="docs/screens/perps.jpg" width="220" /><br/><sub><b>Perps</b>: live candles, long or short</sub></td>
    <td align="center"><img src="docs/screens/predict.jpg" width="220" /><br/><sub><b>Yeti Predictions</b>: labelled BTC rounds</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screens/yeti.jpg" width="220" /><br/><sub><b>Ask Yeti</b>: answers with a trade to review</sub></td>
    <td align="center"><img src="docs/screens/connect.jpg" width="220" /><br/><sub><b>Yeti Connect</b>: agent requests and keys</sub></td>
    <td align="center"><img src="docs/screens/game.jpg" width="220" /><br/><sub><b>Lofi Run</b>: a game inside the wallet</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screens/earn.jpg" width="220" /><br/><sub><b>Earn</b>: APY, rewards calculator</sub></td>
    <td align="center"><img src="docs/screens/receipt.jpg" width="220" /><br/><sub><b>Receipts</b>: every transaction explained</sub></td>
    <td align="center"><img src="docs/screens/settings.jpg" width="220" /><br/><sub><b>Settings</b>: wallets, auto-lock, Walrus Sync</sub></td>
  </tr>
</table>

<p align="center"><sub>Screens captured with demo data.</sub></p>

## How Suish works

```mermaid
flowchart LR
  U[You] -->|unlock with password| W[Suish wallet<br/>keys encrypted on device]
  A[AI agent] -->|MCP + agent key| M[/api/mcp/]
  M -->|policy check| Q[(Request inbox<br/>Neon Postgres)]
  Q -->|shown in app| W
  W -->|build transaction| S[Free simulation on Sui]
  S -->|preview: coins in, coins out, fee| R{You review}
  R -->|sign| C[Sui mainnet]
  R -->|reject| X[Nothing is signed]
  C -->|digest| V[Server checks the transaction on-chain]
  V --> Q
```

Every transaction, whether you start it or an agent requests it, goes through the same path. Suish builds it in the browser, simulates it on Sui for free, and shows the result in a preview sheet. If the simulation fails, it cannot be signed. If something leaves the wallet that the screen did not say would, the preview warns you. For agent requests it refuses outright.

Swaps ask Aftermath and Cetus for a route at the same time. Quotes carry a timestamp, and a quote older than 30 seconds is fetched again before the transaction is built, so you never sign a stale price.

Agent requests are checked twice. The server checks the request against the key's policy before it reaches your inbox. After you sign, the server looks the transaction up on Sui and only marks the request done if your wallet sent it, it succeeded, and it spent the requested coin.

## Trust and security model

- Suish never receives your keys. They are encrypted with AES-GCM using a PBKDF2-SHA256 key (310,000 iterations) and stored only in your browser.
- While the wallet is unlocked, Suish holds only a non-extractable WebCrypto key, never your password.
- The wallet locks itself after 15 minutes by default, measured by wall-clock time. Other tabs lock when the vault changes.
- Every transaction is simulated before signing. A failed simulation cannot be signed.
- Outflows the screen did not declare are flagged. Agent requests with any undeclared outflow are blocked.
- Swap quotes expire after 30 seconds and are never signed when stale.
- Agent keys are shown once, stored only as a hash on the server, and can be revoked at any time.
- Agent requests expire after 15 minutes if you do not act on them.
- Owner actions on Yeti Connect (create key, approve, reject, revoke) are signed by your wallet with a message bound to the action, the address, the time and a hash of the payload.
- Removing a wallet needs your password. Copied secrets are cleared from the clipboard after 60 seconds.
- The app ships with a strict Content Security Policy (no inline scripts, connect-src allowlist), `frame-ancestors 'none'`, HSTS, nosniff, `no-referrer` and COOP.
- Server secrets live only in Vercel environment variables. AI and game APIs use origin allowlists, CORS and rate limits.

## AI agent access (Yeti Connect)

Yeti Connect lets any MCP client, such as Claude, Cursor or your own bot, ask your wallet to trade. The agent never signs. It files a request, you review a simulated preview in Suish, and you sign or reject.

1. Open **Yeti Connect** in Suish and select **New key**.
2. Choose the tokens the agent may use, a USD cap per request, a USD cap per day, a max slippage and an expiry. Turn on sends only if you need them, and list up to 10 addresses the agent may send to.
3. Sign the key creation with your wallet. Suish shows the key once. Copy it.
4. Add the MCP config to your agent.
5. When the agent asks for something, it appears in your Requests inbox. Select **Review & sign** to see the simulated preview, then sign or reject.

Approval mode is always **Always ask**: there is no auto-sign.

### Model Context Protocol

Endpoint: `POST https://suish.vercel.app/api/mcp` (stateless, JSON-RPC 2.0, `Authorization: Bearer suish_ak_...`)

```json
{
  "mcpServers": {
    "suish": {
      "type": "http",
      "url": "https://suish.vercel.app/api/mcp",
      "headers": { "Authorization": "Bearer suish_ak_..." }
    }
  }
}
```

```bash
curl -s https://suish.vercel.app/api/mcp \
  -H "Authorization: Bearer suish_ak_..." \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"suish_get_capability","arguments":{}}}'
```

| Tool | Authority |
|---|---|
| `suish_get_capability` | Read the key's owner address, allowed tokens, USD limits, max slippage, send allowlist and expiry |
| `suish_get_portfolio` | Read the owner's balances with USD values |
| `suish_request_swap` | File a swap request inside the key's limits. Needs owner approval |
| `suish_request_send` | File a send to an allowlisted address. Only if sends are enabled. Needs owner approval |
| `suish_get_request` | Read one request: pending, executed (with digest), rejected, failed or expired |
| `suish_list_requests` | List this key's recent requests |

Request tools take an idempotency id, so retrying with the same id never creates a duplicate.

## Data sources

| Data | Source | Backup |
|---|---|---|
| Balances, transactions, activity, receipts | Sui mainnet (gRPC and GraphQL) | None needed |
| Token pages and trending list | CoinGecko on-chain API (GeckoTerminal data) | DefiLlama for price and chart |
| Prices on Home and in the portfolio | Aftermath (price), DefiLlama (24h change) | None |
| Swap quotes and routes | Aftermath and Cetus routers | The other router |
| Perps, candles and funding | Aftermath | None |
| Margin | DeepBook | None |
| Predictions | DeepBook Predict, settled on the Pyth price | None |
| Predictions live chart | Aftermath BTC index | None |
| Staking rates and validators | Sui mainnet, Aftermath and liquid staking protocols | None |
| Ask Yeti answers | Groq or Anthropic | None |

Without `COINGECKO_API_KEY`, token pages use GeckoTerminal's shared free API, which often rate-limits. DefiLlama then fills in the price and chart, and market cap and holders can be missing for a moment.

## Technology

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, TanStack Query, lucide-react, three.js
- **Sui:** `@mysten/sui` (gRPC and GraphQL), `@mysten/deepbook-v3`, `@mysten/walrus`
- **Trading:** `aftermath-ts-sdk`, `@cetusprotocol/aggregator-sdk`, lightweight-charts
- **Server:** Vercel functions, Neon Postgres
- **AI:** Groq or Anthropic for Ask Yeti, MCP for agent access
- **Market data:** CoinGecko on-chain API (GeckoTerminal data), DefiLlama

## Repository structure

```
src/
  wallet/            vault, keys, signing, transaction preview, onboarding, settings, Walrus Sync
  features/
    home/            portfolio, previews
    swap/            market, limit, recurring, route picker
    token/           token pages
    perps/           Aftermath perps, DeepBook margin
    earn/            liquid and native staking
    predict/         Yeti Predictions (DeepBook Predict)
    yeti/            Ask Yeti chat and history
    agent/           Yeti Connect inbox and keys
    review/          transaction preview sheet
    game/            Lofi Run (sim.ts is shared with the server)
    receipt/         transaction receipts
  lib/               routers, gasless sends, fees, DeepBook, Predict, prices, Walrus
server/              game, agent and MCP sources, bundled to api/*.js
api/                 Vercel functions (yeti, token, trending, card, game, agent, mcp)
docs/                Walrus Sites guide, screenshots
public/              brand assets, Lofi Run world art
```

## Local development

### Prerequisites

- Node.js 20 or later
- pnpm

### Setup

```bash
pnpm install
pnpm dev          # http://localhost:5173
```

The wallet, swaps, staking, perps and predictions work with no configuration. Ask Yeti, the leaderboard and Yeti Connect need server variables.

### Configuration

| Variable | Used by | Required |
|---|---|---|
| `GROQ_API_KEY` or `ANTHROPIC_API_KEY` | Ask Yeti (`GROQ_MODEL` / `ANTHROPIC_MODEL` optional) | For Ask Yeti |
| `SUISH_DATABASE_URL` | Lofi Run leaderboard and Yeti Connect (Postgres) | For game and agents |
| `GAME_SECRET` | Signs game session tokens | For the game |
| `LOFI_WEEKLY_PRIZE` | Prize text on the leaderboard | No |
| `COINGECKO_API_KEY` | Token pages and trending (a free CoinGecko Demo key gives Suish its own rate limit) | Recommended |
| `VITE_SUISH_FEE_BPS` | Optional Suish fee in basis points, capped at 100 (1%) | No. Off when unset |
| `VITE_SUISH_FEE_VAULT` | Sui address that receives the Suish fee | No. Off when unset |

Server secrets belong only in Vercel environment variables, never in the repository. The two `VITE_` variables are built into the app and are public by design. When both are set, the fee is paid in the same coin as a send, shown as its own line before signing, and checked by the preview.

### Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Start the dev server |
| `pnpm build` | Bundle the server functions, type-check and build the app |
| `pnpm build:api` | Bundle `server/*.ts` into `api/*.js` |
| `pnpm preview` | Serve the production build locally |

## Product boundaries

- Suish is experimental software on Sui mainnet. Use amounts you are comfortable losing.
- Suish does not custody funds, does not hold keys, and cannot recover a lost recovery phrase.
- Agents cannot sign. There is no auto-approve mode.
- Gasless sends cover only stablecoins on Sui's allowlist and only plain transfers. Everything else pays gas in SUI.
- When the network is congested, Sui processes gas-paying transactions before gasless ones.
- Perps, margin and predictions are leveraged or binary products provided by Aftermath and DeepBook. Suish is an interface to them.
- Prices and token data come from third-party sources and can be delayed.
- There is no fiat on-ramp or bridge.

<p align="center">
  <img src="public/brand/suish-coin.svg" width="28" alt="" /><br/>
  <sub>Built by <a href="https://github.com/Jmichtech">Jmichtech</a> for CLAY Hackathon III</sub>
</p>
