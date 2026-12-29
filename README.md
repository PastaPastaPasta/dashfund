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
  An approval names the campaign's address, its revision and a SHA-256 of its content, plus
  a SHA-256 of its picture, so it applies only to exactly what the reviewer saw: an edit, a
  deleted and recreated campaign or a swapped picture all void it. With a curator
  configured, the site lists only approved fundraisers and reads them by id.
- When several campaigns name one address, only one shows its total: a reviewed one first,
  then the earliest.

## What an organizer must know

- The viewing key shows every payment the account receives, at any of its addresses, and it
  cannot be taken back. Wallets send their change back to the same account, so the key also
  shows when the organizer spends and how much is kept, though not who is paid. Use a
  separate wallet for each fundraiser.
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
select another network, contract and reviewer. `VITE_FIXTURE=1` runs it on sample data with
no network, which is what the browser tests and the screenshots use.

## Checks

```sh
cd web
pnpm typecheck
pnpm test          # unit tests
pnpm e2e           # browser tests against the sample-data build, desktop and phone
```

## How the page stays fast without a server

- Donations are counted on worker threads, one pass of the pool for every fundraiser on
  screen. Each fundraiser's count is stored with how far into the pool it reaches, so a later
  visit, or another tab, resumes it from there and never stores a shorter count over it.
- The last list of fundraisers and their pictures are remembered in the browser, so a return
  visit shows them at once. Paying waits until the fundraiser has been read again.
- What the browser just wrote is kept for two minutes, so a node that is one block behind
  cannot undo an edit or an approval on screen.
- A published build carries a snapshot of the list, the pictures and the totals counted when it
  was built (`scripts/snapshot.mjs`). A first visit shows them at once and says they are the
  published totals, then counts every fundraiser again from the start of the pool and shows
  only what it counted. Published totals are never stored as counted, and a fundraiser whose
  address or key changed since gets none. CI rebuilds the published commit every
  hour to keep them recent.
- Counting runs on at least three workers, whatever the browser reports about its cores, and
  asks for the next chunk of notes while it decrypts the current one.

## Scripts (`web/scripts`)

| Script | Does |
|---|---|
| `provision-identity.mjs <role>` | Creates an identity from a funded Core address |
| `register-name.mjs <role> <name>` | Registers a username for an identity |
| `register-contract.mjs <role> [--update]` | Registers the contract, or publishes its next version |
| `testnet-create.mjs <url> <role> <sample>` | Publishes a sample fundraiser through the site, as an organizer would |
| `testnet-approve.mjs <url> <role>` | Approves the waiting fundraisers through the review queue |
| `seed-donations.mjs` | Sends the sample donations, each from its own Core asset lock |
| `donate-from-core.mjs <name> <address>` | Sends one test donation from Core funds |
| `delete-document.mjs` | Deletes a document its owner no longer wants |
| `show.mjs [--donations]` | Lists fundraisers and what their keys open, read from the chain |
| `scan-bench.mjs` | Times a full scan of the pool |
| `snapshot.mjs <url> <dir>` | Writes the first-visit snapshot (list, pictures, totals) into a built site |
| `testnet-smoke.mjs` | Closes, reopens, reports and re-approves a fundraiser on the live site |
| `shots.mjs <url> <dir>` | Screenshots of the sample-data build |

Keys the scripts create are kept under `~/.local/share/dashfund`, never in the repository.
