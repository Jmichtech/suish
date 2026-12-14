# Deploying Suish to Walrus Sites

Suish's front end is a static build, so it can be served entirely from Walrus: the files live as
Walrus blobs and a Sui object maps paths to blobs. The small backend (AI, leaderboard, Aftermath
proxy) stays on Vercel and allows the `https://suish.wal.app` origin via CORS.

> Walrus Sites deploys from the `site-builder` CLI on your own machine (Chromebook Linux is fine).

## 1. Install the tools

```bash
curl -sSfL https://raw.githubusercontent.com/Mystenlabs/suiup/main/install.sh | sh
suiup install sui@mainnet
suiup install walrus@mainnet
suiup install site-builder@mainnet
```

Then follow the Walrus docs to put `client_config.yaml` and `sites-config.yaml` in `~/.config/walrus/`:
https://docs.wal.app/docs/sites/getting-started/using-the-site-builder

## 2. Use a separate deployer address

Don't import your main wallet into the CLI. Make a fresh address and fund it small:

```bash
sui client new-address ed25519
sui client switch --address <new-address>
```

Send it ~1 SUI (gas) and ~1 WAL (storage) from Suish (Swap SUI → WAL first).

## 3. Rehearse for free on testnet

```bash
pnpm install && pnpm build
sui client faucet                        # testnet SUI
walrus get-wal --context testnet         # testnet WAL
site-builder --context=testnet deploy ./dist --epochs 1
```

This proves the build deploys without spending real tokens. Delete the `object_id` line it adds to
`dist/ws-resources.json` before the mainnet deploy (it's the testnet site).

## 4. Deploy to mainnet

```bash
pnpm build
site-builder --context=mainnet deploy ./dist --epochs 26   # ~1 year (epochs are 2 weeks)
```

It prints the **site object ID**. Copy `object_id` from `dist/ws-resources.json` into
`public/ws-resources.json` so later deploys update the same site.

## 5. Point suish.sui at the site

1. Buy `suish.sui` on https://suins.io (5+ letters ≈ $10 first year — the site shows the exact price).
2. In your SuiNS dashboard, set the name's **Walrus Site** to the site object ID.
3. Open https://suish.wal.app

## Updating

```bash
pnpm build && site-builder --context=mainnet deploy ./dist --epochs 26
```
