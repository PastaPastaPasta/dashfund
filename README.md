# Dashfund

Private fundraising on Dash Platform, with no backend. Donors pay a fundraiser's shielded
address from their own wallet. The organizer publishes the address's incoming viewing key, so
any browser can read the amounts and messages straight from the chain, while who gave stays
hidden.

`Dashfund` is a working name.

## How it works

- A fundraiser is a `campaign` document in the contract in `contract/`. It holds the story,
  the shielded address and, optionally, the viewing key.
- The site (`web/`) is static. It queries the campaigns, downloads the shielded pool's
  encrypted notes and tries each one against every campaign's viewing key, in the browser,
  with the WebAssembly module built from `crates/dashfund-view`.
- Only notes paid to the campaign's own address count. An organizer's wallet sends its change
  to the account's default address, so a campaign may not use that address.
- A donation's 36-byte memo carries a short text, or a 32-byte reference to a longer message
  stored as a `donationNote` private document entry (protocol version 15).
- `approval` documents signed by a curator identity mark the fundraisers that were reviewed.
  An approval names the campaign's address and revision, so editing a campaign voids it. With
  a curator configured, the site lists only approved fundraisers and reads them by id.
- When several campaigns name one address, only one shows its total: a reviewed one first,
  then the earliest.

## What an organizer must know

- The viewing key shows every payment the account receives, at any of its addresses, and it
  cannot be taken back. Use a separate wallet account for each fundraiser.
- The page counts what the address received, not what it holds. An organizer can pay their
  own address, so a total proves payments arrived, not that they came from others.

## Layout

| Path | What it is |
|---|---|
| `crates/dashfund-view` | Address, memo, note and message decoding; compiles to WebAssembly |
| `crates/dashfund-donate` | Builds a shielded donation funded by a Core asset lock (test tool) |
| `contract/` | The data contract |
| `web/` | The site and the provisioning scripts |

## Build and run

```sh
cargo test -p dashfund-view
./scripts/build-wasm.sh
cd web && pnpm install && pnpm dev
```

The site reads testnet by default. `VITE_NETWORK`, `VITE_CONTRACT_ID` and `VITE_CURATOR_ID`
select another network, contract and curator.

## Scripts (`web/scripts`)

| Script | Does |
|---|---|
| `provision-identity.mjs <role>` | Creates an identity from a funded Core address |
| `register-contract.mjs <role>` | Registers the contract |
| `create-campaign.mjs <role> <file>` | Creates a campaign document |
| `donate-from-core.mjs <name> <address>` | Sends a test donation from Core funds |
| `show.mjs` | Lists campaigns and the donations their keys open |
| `scan-bench.mjs` | Times a full scan of the pool |
| `shots.mjs` | Screenshots of the built site |

Keys the scripts create are kept under `~/.local/share/dashfund`, never in the repository.
