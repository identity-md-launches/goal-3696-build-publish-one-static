# appcaster

A small, visual reader for activity on Ethereum across imd apps. It shows who made or minted
what, and which apps you can try. It is a static site in `site/` with no backend, no contract and
no wallet connection. It is read-only: it never signs or sends a transaction and never places an
order. It does not show balances or prices.

Every figure below comes from the files at **trunk revision
`6f80ac89b3fa7cbd230501a310a407d70621a67f`** (`main`, "wave 4"), checked on 2026-12-08.
The sections are named so the release check can refresh them from the merged files.

## Serve

The site is plain files with relative asset paths (`./style.css`, `./home.mjs`, `./apps.json`,
…). It needs no build step and works from any static subpath. To serve it under `/site/` from the
repository root:

```
python3 -m http.server 8765 --bind 127.0.0.1     # run from the repository root
# open http://127.0.0.1:8765/site/
```

Any static server works, for example `npx serve .` or an nginx `location /appcaster/ { alias …/site/; }`.
To publish it, copy `site/` as it is to any static host (GitHub Pages, IPFS, a bucket) under any
path. It must be served over HTTP(S), not `file://`, because ES modules and `fetch()` of the JSON
files need an origin. `index.html` sets a CSP (`default-src 'self'`, images and connections to
`https:`), so the site loads no remote scripts.

### Serving check (exercised at `6f80ac8`)

Command: `python3 -m http.server 8765 --bind 127.0.0.1` from the repository root, then
`curl -w "%{http_code} %{content_type} %{size_download}"` on each path:

| path | status | type | bytes |
|---|---|---|---|
| `/site/` | 200 | text/html | 1,219 |
| `/site/index.html` | 200 | text/html | 1,219 |
| `/site/style.css` | 200 | text/css | 8,227 |
| `/site/home.mjs` | 200 | text/javascript | 19,170 |
| `/site/views.mjs` | 200 | text/javascript | 11,730 |
| `/site/live.mjs` | 200 | text/javascript | 21,591 |
| `/site/chain.mjs` | 200 | text/javascript | 10,222 |
| `/site/ens.mjs` | 200 | text/javascript | 5,535 |
| `/site/codec/keccak.mjs` | 200 | text/javascript | 2,630 |
| `/site/codec/abi.mjs` | 200 | text/javascript | 6,701 |
| `/site/apps.json` | 200 | application/json | 366,046 |
| `/site/abis.json` | 200 | application/json | 2,682,972 |
| `/site/events.json` | 200 | application/json | 33,181,035 |
| `/site/media.json` | 200 | application/json | 3 (`{}`) |
| `/site/written.json` | 200 | application/json | 3,716 |
| `/site/fonts/ibm-plex-mono-latin-400-normal.woff2` | 200 | font/woff2 | 14,812 |

`events.json` is 33 MB. A host that gzips JSON makes it much smaller to download.

## Hosting

- **Public URL: none verified.** At `6f80ac8`, these all returned **404**:
  `https://identity-md-launches.github.io/goal-3696-build-publish-one-static/` (and `/site/`),
  `https://appcaster.imd.site` and `https://appcaster.sites.imd.fun`. `GET https://api.imd.fun/sites`
  (newest 100 sites) lists no appcaster site. The site is therefore **not published** at this
  revision, and serving it yourself (above) is the only way to run it.
- Source repository: `https://github.com/identity-md-launches/goal-3696-build-publish-one-static`
  (`refs/heads/main` = `6f80ac89b3fa7cbd230501a310a407d70621a67f`).

## Routes

Routing uses the URL hash, so it works from any subpath without server rewrites.

| route | page |
|---|---|
| `#/` | home: "apps to play with" cards (screenshot or name tile, name, one line, "open"), then one feed across all apps, newest first |
| `#/app/<contract>` | app: screenshot, one line, its own feed, links to its site ("open"), contract and source |
| `#/profile/<address>` | profile: what one wallet made and did, grouped by app |
| `#/people` | people ranked by number of events |

An unknown route falls back to home. `home.mjs` draws `#/`. `views.mjs` registers
`window.appcaster.route` for the other three, and `live.mjs` registers `window.appcaster.live`.
`home.mjs` never imports those two, so if one fails to load, the page still works from the snapshot.

## Build-time data

All data is built ahead of time with Node ≥ 20. These scripts only read public APIs and JSON-RPC.

| command | writes | notes |
|---|---|---|
| `node scripts/catalogue.mjs` | `site/apps.json`, `site/abis.json` | `--dry` (report only), `--abi-budget=<s>`, `--refetch-abis`. See `docs/catalogue.md` |
| `node scripts/snapshot.mjs` | `site/events.json` | `[--to <block>] [--from <block>] [--rpc <url>] [--apps …] [--abis …] [--out …]`. Without `--to`, it stops at the chain's `finalized` block |
| `node scripts/cache-media.mjs` | `site/media/`, `site/media.json` | `[--site DIR] [--rpc URL] [--max-mints N] [--concurrency N] [--refresh] [--offline] [--no-prune]`. Uses `sharp` if it is installed (or from `SHARP_DIR`) |

Run them in this order: catalogue, then snapshot, then media. `site/written.json` (descriptions and
sentences for each app) is written by hand from each app's source and is laid over `apps.json`
when the page loads.

`scripts/snapshot.mjs` writes the file only after a complete scan whose cutoff block hash is
unchanged afterwards. If a scan fails, it keeps the previous complete snapshot and exits 1. It
never truncates history: a refresh rescans from the earliest relevant launch block.

### Sources

- Launches: `GET https://api.imd.fun/launches?limit=500`, then `&before=<launchNumber>`. Kept:
  `status == "live"`, `chainId == 1`, `kind != "custom_token"`.
- Sites and screenshots: `GET https://api.imd.fun/sites` (`url`, `previewHash`), then
  `https://api.imd.fun/artifacts/<previewHash>`.
- ABIs: Sourcify (`https://sourcify.dev/server/files/any/1/<address>`; the catalogue script now
  uses the v2 form `https://sourcify.dev/server/v2/contract/1/<address>?fields=abi`).
- Events, blocks, `tokenURI` and ENS: JSON-RPC on `https://rpc.mevblocker.io`. One `eth_getLogs`
  covers all app addresses in windows of up to 10,000 blocks.

## Snapshot

`site/events.json` at `6f80ac8`:

- Range: **blocks 26,130,075 to 26,586,955** (`toBlock` was `finalized` when scanned).
- Closing block hash: **`0x5835cec706458f2a6d16ffdce415738b39587c2c258c4edc3f8c417b17f9aa9c`**.
- Events: **67,305** (Approval and ApprovalForAll are already filtered out; 2,910 Transfer
  events remain, and 2,823 of them are mints that carry a token id). Newest event is in block
  26,586,298 (2026-12-08 15:13 UTC), and the oldest is from 2026-10-06.
- 237 contracts from 154 launches have events. 4,136 distinct people.
- Busiest apps of all time: Ponziramid #1509 (43,344), OGHook #1040 (5,091), HamsterHour #2260
  (1,994), MarginaliaHook #1283 (1,831), KeelNotes #1716 (1,545), Pepeolithic #1076 (1,473),
  BMCHook #1341 (1,199), IMDuelHook #2843 (970).
- Busiest in the snapshot's last 7 days: SwarmventCalendar #3555 (112), IMDDaily #2368 (44),
  IMDuelHook #2843 (30), Changeme #3609 (27), PaperRoute #3256 (19).

Catalogue (`site/apps.json`, `site/abis.json`): launches fetched 1,105, launches kept **210**
(#734 … #3652), contracts **517**, verified ABIs **287**, contracts without a verified ABI **230**
(43 launches have none on any contract). `docs/snapshot.md` records how this run was produced.

## How the page behaves

- **Snapshot first.** On load, the page fetches `apps.json`, `events.json`, `media.json` and
  `written.json` and draws the feed from them right away. The status line reads "showing
  snapshot to block 26586955 · reading newer blocks…".
- **Live, then retry.** `live.mjs` then reads new launches and the events in the blocks after the
  snapshot's `toBlock` (`eth_getLogs` from `toBlock + 1` to `latest`) and merges them into the feed,
  removing duplicates. If that fails, the page keeps the snapshot, says "live data failed ·
  showing the snapshot to block …" and shows a **try again** button that reruns the live read.
- **Pictures are real.** App screenshots are the imd site previews
  (`api.imd.fun/artifacts/<previewHash>`). A mint shows the image from its `tokenURI` metadata
  (IPFS and Arweave through `ipfs.io` and `arweave.net`) at its own aspect ratio, never cropped. A
  token with no image becomes a square text card. An app without a screenshot gets a name tile.
  The site never generates images.
- **Names.** A wallet is named only when its ENS reverse record gives a name *and* that name's
  address record points back to the same wallet (`site/ens.mjs`, read with `eth_call`). Only names
  on screen are checked, at most 40 per visit. Every other wallet appears as `0x1234…abcd`. No other
  identity source is used.
- **Plain text.** Everything that comes from the chain or from metadata is inserted as text
  nodes, never as HTML. Links are only `http(s)`.
- **People.** The person behind an event is its first address argument, or the app itself
  otherwise. A mint reads "{person} minted {app} #{id}". An event with no written sentence reads
  "{person} · {EventName} · {app}".
- **Unavailable ABIs.** A contract that Sourcify has not verified (230 of 517) has no ABI, so its
  events cannot be decoded. Its app still appears (with its "new app" item, its page and its
  links), just without events. No ABI is guessed.

## Pictures

State at `6f80ac8`:
- App screenshots: **4 launches (5 contracts)** are joined to a site with a preview: FlashLoanArbitrage
  #3652, Changeme #3609, FiveWords #3460, IMDDaily/IMDDailyVault #2368. They load remotely from
  `api.imd.fun/artifacts/…` (checked: 200 image/jpeg). Every other app shows a name tile.
- Cached copies: **none**. `site/media.json` is `{}` and `site/media/` does not exist, because
  `scripts/cache-media.mjs` has not been run on the trunk. Mint pictures are read live in the
  browser (up to 24 newest mints for each visit). Older mints show text until a media cache lands.

## Per-app descriptions

State at `6f80ac8`:
- `site/written.json` has written descriptions and event sentences for **8 apps**, the 8 busiest:
  Ponziramid, OGHook, HamsterHour, MarginaliaHook, KeelNotes, Pepeolithic, BMCHook, IMDuelHook.
  OGHook has a site URL (`https://og.sites.imd.fun`, 200).
- `site/apps.json` carries no `description`. Only Changeme has a template:
  `Contributed` → "{contributor} made a wish: {wish}".
- "Apps to play with" shows only apps with a site URL (6 contracts: the 5 contracts of the 4 joined launches plus OGHook; the strip filters by
  contract),
  with the most active in the last 7 days first. All site URLs returned 200.
- The maker is recorded only for changeme and fivewords (`0xb9aae5df8205c0393e58782cd437bdeb94f1421d`).

## Tests

Offline (network stubbed), from the repository root:

```
node --test tests/*.test.mjs
```

Result at `6f80ac8`: **81 tests, 78 pass, 3 fail**:
- `tests/catalogue.test.mjs:132` "missing ABI leaves the app visible; prior ABI reused; failure keeps prior"
- `tests/catalogue.test.mjs:155` "build end to end: reviewed text and site overrides survive a rebuild"
- `tests/events.test.mjs:172` "a failed middle window fails visibly after bounded retries". This
  now raises `RangeMissingError … HTTP 500` because `chain.mjs` treats HTTP 5xx as a range limit.

`node --test tests/` (a directory argument) does not work with this Node version. Use the glob.

## Limitations

- The site is not published at any verified public URL (see Hosting).
- No cached pictures: `scripts/cache-media.mjs` has not been run on the trunk.
- `/sites` returns only the newest 100 sites, so only 4 launches have a screenshot and a site link.
  Launch #3528 matches both `imdpicks` and `imd-picks`, so it is left unjoined.
- 230 contracts have no verified ABI and show no events.
- `events.json` is 33 MB, which is slow on mobile without compression.
- 3 offline tests fail (see Tests).
