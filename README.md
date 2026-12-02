# Veashi switch

The Request and Track pages of the GatewayLightbulb "switch" over the Kleros Veashi gateways. An integrator asks Kleros Court to switch a `GatewayLightbulb` on or off and follows the dispute across the gateways: the foreign chain (Base-like), the oracles to the home chain (Arbitrum-like), Kleros Court (a `KlerosCoreRuler` in manual mode) and the ruling back.

The wallet connects for real and the app makes real contract calls, against one of two networks chosen at build time:

- **the local two-chain anvil devnet** (the default) that this repository's scripts start and deploy. It uses chain ids no public network uses, and this build refuses any RPC URL whose host is not `127.0.0.1` or `localhost`;
- **the public testnets** (`VITE_VEASHI_NETWORK=testnet`, the Netlify build; see [Deploying to Netlify](#deploying-to-netlify-testnets)): requests from Base Sepolia or Arc testnet, with the court on Arbitrum Sepolia (see [Routes](#routes-base-sepolia-and-arc-testnet)). This build accepts only known testnet chain ids, over https, and never a mainnet.

Stack: Vite, React 18, TypeScript, styled-components, `@kleros/ui-components-library`, wagmi/viem, react-query. Unit tests use vitest; the end-to-end suite uses Playwright.

## Requirements

- Node 20 or later.
- Yarn 4. The release is committed under `.yarn/releases`, so any `yarn` (Corepack or a global install) runs it.
- Foundry (`forge`, `anvil`) on `PATH` or in `~/.foundry/bin`, for the devnet.
- The kleros-v2 submodule, for the devnet: clone with `git clone --recurse-submodules`, or run `git submodule update --init --depth 1` in an existing clone. Without `--depth 1`, git fetches kleros-v2's whole history (about 170 MB instead of 11 MB). Do not add `--recursive`: the devnet needs none of kleros-v2's own submodules.
- Playwright's Chromium for the end-to-end suite: `yarn playwright install chromium`.

## Commands

```bash
yarn install

yarn devnet            # start both anvils, deploy, start the relayer, write public/devnet.json, then exit
yarn devnet status     # the recorded processes and whether they are alive
yarn devnet stop       # stop only the processes recorded in .devnet/

yarn dev               # the app on Vite's dev server, against the running devnet
yarn dev --mode fake   # in-memory data, no chain (a development aid)
                       # ?jurors=1: no local decision, a request stays in court as jurors see it
                       # ?refused=1: adds request #90, which the court refused to arbitrate

yarn check-types
yarn test              # vitest unit tests (src/**/*.test.ts)
yarn build

yarn devnet:smoke      # start a devnet on free ports, drive two full requests through src/data, stop it
yarn test:e2e          # Playwright: starts its own devnet and server (scripts/serve-e2e.sh), stops them after
VEASHI_E2E_FAKE=1 yarn test:e2e   # the same specs against the fake mode

# Rule on a request while the devnet runs (1 = on, 2 = off), standing in for the jurors:
node node_modules/vite-node/vite-node.mjs scripts/rule.ts <foreignDisputeId> <1|2>
```

Devnet settings: `VEASHI_FOREIGN_PORT` and `VEASHI_HOME_PORT` set the ports (defaults 8645 and 8646; `auto` picks free ports), `VEASHI_RELAY_STEP_MS` sets the relayer's pace between oracle reports (default 1500), and `VEASHI_CREATION_TIMEOUT` sets the HomeGateway's creation window in seconds (default 60; the smoke test uses 8 and the e2e server 12). Both anvils mine a block every second as well as on each transaction (`--block-time 1 --mixed-mining`), so the home chain's clock, which the creation window is measured on, keeps moving while nothing is sent. Only anvil's published dev accounts are used.

## Request lifecycle

A request goes through seven steps, each shown on Track:

1. **Request sent**: `GatewayLightbulb.requestSwitch` on the foreign chain pays the juror fees and each oracle's round trip, and the ForeignGateway dispatches the dispute to the selected oracles.
2. **Delivering request**: the oracles report the message on the home chain until the selection's threshold agree.
3. **Delivered**: `Yaru.executeMessages` hands it to `HomeGateway.onMessage`, which only records it (`DisputeReceived`).
4. **Court case opened**: `HomeGateway.createReceivedDispute`, which anyone can call, opens the case on `KlerosCoreRuler`, paid from the HomeGateway's own balance. It may revert (for example `InsufficientFunds`); the dispute then stays received and the call can be retried.
5. **Decision**: the ruler rules (manual mode) and the HomeGateway dispatches the ruling back over the same oracles.
6. **Decision returning**: the oracles report it on the foreign chain; `Yaru.executeMessages` records it on the ForeignGateway.
7. **Bulb updated**: `ForeignGateway.executeRuling`, which anyone can call, applies it to the `GatewayLightbulb`.

**When the case cannot be opened.** Once `creationTimeout` has passed since the delivery (step 3) and the case is still not open, anyone can call `HomeGateway.sendCreationFailure`. The failure goes back over the same oracles; `ForeignGateway.executeRuling` then calls `GatewayLightbulb.onDisputeCreationFailed` (`LightbulbRequestFailed`), so the request closes with the bulb unchanged and the juror fees become refundable. `GatewayLightbulb.claimRefund`, which anyone can call, pays them to the requester; the oracle fees are spent. Track shows this path as *Case not opened → Failure returning → Request closed*, with the refund and its claim.

**Court case numbers.** Kleros Court shows jurors only its own case number. `/case/<number>` finds the request that opened that case (`HomeGateway.disputeIDtoHash`, then `ForeignGateway.disputeHashtoDisputeData`: two view calls, no event scan) and opens its Track page; Find on Track takes a court case number too. `/case` (or `/case/`) without a number asks for one. While the court decides, Track shows the requester's current bulb (read again every 30 seconds and when the tab is shown again) and, on the testnets for requests on `GatewayLightbulbV2`, which answer flips it, for jurors (see [docs/court-template.md](docs/court-template.md) and [A second lightbulb](#a-second-lightbulb-gatewaylightbulbv2)); the devnet has no jurors, you decide On or Off. A ruling of 0 is the court refusing to arbitrate: the request completes with the bulb unchanged.

**Who runs each step.** On the devnet the relayer (`scripts/relayer.ts`) delivers both legs, opens every delivered case (retrying while the call reverts) and executes every ruling or failure that arrives; it never sends a creation failure. Track therefore offers only *Send the failure back* and *Claim refund*. On the testnets no relay service is assumed: Track shows a button for each step that is due (deliver, open the case, send the failure back, deliver back, apply the result, claim the refund), and any connected wallet can run it. The ruling itself is given outside the app: on the testnets by Kleros Court's jurors (the `KlerosCoreRuler` entry of `config/testnet.json` holds the testnet KlerosCore), on the devnet by `KlerosCoreRuler` in manual mode.

## Layout

- `src/data/`: the data layer the pages build on (`types.ts` is the seam; reads, quotes, the request lifecycle, errors, the wagmi config).
- `src/pages/`, `src/components/`, `src/theme/`: the Request and Track pages, the circuit and bulb (custom SVG), the shell and the theme.
- `scripts/`: the devnet (`devnet.sh`), deployment (`deploy.ts`, seeded from `lib/seed.ts`), the relayer, the ruling helper, the smoke test and the server the e2e suite runs against (`serve-e2e.sh`).
- `contracts/`: the devnet-only forge project. `src/` holds the Yaho/Yaru/reporter/adapter mocks and a mock USDC; `lib/kleros-v2/` is the kleros-v2 submodule, from which the devnet compiles the gateways, `GatewayLightbulb`, `KlerosCoreRuler` and `UUPSProxy` (see below).
- `e2e/`: the Playwright suite.

## Kleros v2 contracts

`contracts/lib/kleros-v2` is a shallow git submodule of [kleros-v2](https://github.com/kleros/kleros-v2), pinned to commit `d361a298b85f7c3e574e5827c3343b90111f18ca` on the branch `feat/veashi-gateways-master` ([kleros-v2#2604](https://github.com/kleros/kleros-v2/pull/2604)), which holds the Veashi gateways (with the two-step dispute creation and the creation failure) and `GatewayLightbulb`. `contracts/src/Imports.sol` pulls `ForeignGateway`, `HomeGateway`, `GatewayLightbulb`, `KlerosCoreRuler` and `UUPSProxy` from it into the devnet build, and their imports of `@kleros/veashi-sdk` and `@openzeppelin/contracts` resolve to this repository's `node_modules`. The published `@kleros/kleros-v2-contracts` package does not contain these gateways yet; once a release does, it can replace the submodule.

To move to another kleros-v2 commit:

```bash
git -C contracts/lib/kleros-v2 fetch --depth 1 origin <commit>
git -C contracts/lib/kleros-v2 checkout --detach <commit>
git add contracts/lib/kleros-v2
yarn devnet:smoke && yarn test:e2e
```

A changed contract ABI also needs `src/data/abi.ts` updated. If `feat/veashi-gateways-master` is rebased or deleted, the pinned commit can disappear from GitHub: repoint the submodule to the commit that replaced it.

## Deploying to Netlify (testnets)

The same app builds as a static site that talks to public testnets: Base Sepolia (foreign chain) and Arbitrum Sepolia (home chain). The build is selected by `VITE_VEASHI_NETWORK=testnet`, which `netlify.toml` sets; without it the app loads `/devnet.json` as before. There is no fake mode and no test wallet in a testnet build: only the injected (browser) wallet.

Settings live in `config/testnet.json`, bundled at build time, as a list of [routes](#routes-base-sepolia-and-arc-testnet): for each chain of a route the id (only Base Sepolia, Arbitrum Sepolia, Sepolia and Arc testnet are accepted), RPC URL (https), block explorer URL, `fromBlock` (the deployment block, where event scans start), and the contract addresses. `Yaho` and `Yaru` are filled in from `@kleros/veashi-sdk`. `ForeignGateway`, `GatewayLightbulb`, `USDC`, `HomeGateway` and `KlerosCoreRuler` are empty until the contracts are deployed; the site still loads with them empty and renders every page, but nothing can be read, requested or tracked: each read fails at once, before any RPC call, with an inline error naming the unset contracts. To go live, set those addresses and the `fromBlock` values, commit, and let Netlify rebuild. The deployed gateways must be the ones of the pinned kleros-v2 commit (two-step creation): the app reads `getReceivedDispute`, `creationTimeout` and the creation-failure events, and older gateways do not have them. The oracles' reporters and adapters are read from the ForeignGateway, so they need no entry here.

### Routes (Base Sepolia and Arc testnet)

`config/testnet.json` lists `routes`, each a foreign chain with its own gateways and the home chain its court is on. The first route is the default.

| Route | `id` | From | Court on | Pay in | Oracles |
| --- | --- | --- | --- | --- | --- |
| default | `base` | Base Sepolia | Arbitrum Sepolia, through HomeGateway 1 | ETH or USDC | the ForeignGateway's (Vea, CCIP, LayerZero, deBridge) |
| | `arc` | Arc testnet (5042002) | Arbitrum Sepolia, through HomeGateway 2 | USDC, Arc's gas token (18 decimals) | the ForeignGateway's (CCTP v2, the default since 2 Dec, delivered by hand; Axelar; LayerZero, disabled) |

A route is `{ id, foreign: { chainId, name, rpcUrl, explorerUrl, fromBlock, addresses }, home: { ..., addresses } }`, with these optional keys:

- `nativeCurrency` on a chain: its gas token. Known testnets have theirs built in (Arc testnet: USDC with 18 decimals; its ERC-20 view at `0x3600…` uses 6 and is not what the app pays with), and a config may restate it but not change it. Fees, amounts and errors are worded in it.
- `logRange` on a chain: the widest `eth_getLogs` range its RPC allows, so scans start with chunks of it instead of learning it from refusals (Arc's public RPC: 10,000 blocks). It is dropped when the RPC is overridden.
- `addresses.USDC` on the foreign chain: without it the route pays in its gas token only (Arc).
- `scannerUrl` on a route: replaces the top-level one; blank means no scanner links (the scanner does not know the Arc pair).
- `jurorGuide`: the lightbulb keys whose requests get Track's juror line (default `["GatewayLightbulbV2"]`; Arc's `GatewayLightbulb` is registered with template 199).
- `manualRelay`: `true` when no relay service runs the route's delivery steps, so Track promises none (Arc).

Each route has its own clients and data: a contract is always read on its own chain. The same address can be a different contract on each chain (`0x9b2F…Cff37` is the Base `GatewayLightbulb`, HomeGateway 1 on Arbitrum Sepolia and the Arc ForeignGateway), and no address is ever looked up on another route's chain. A chain two routes share (Arbitrum Sepolia) must have the same RPC, name, explorer and gas token in both.

URLs: request IDs are per route (each ForeignGateway counts from 1), so the URL names the route, except on the default one, whose links keep working as they were:

- `/track/<id>`: a request of the default route (`/track/1`, `/track/2`); `/track/base/<id>` redirects there.
- `/track/<route>/<id>`: a request of another route, e.g. `/track/arc/1`.
- `/case/<number>`: a Kleros court case. Every route's HomeGateway is asked (`disputeIDtoHash`); the routes share one court, so one of them opened it, and the page opens that route's request. The court template's link `/case/{{arbitratorDisputeID}}` lands on the right request whichever route it came from.
- `/?route=arc`: opens the Request page on that route.

The Request page picks the route first (step 1); the oracles, fee, token and wallet network follow it, and the pick is remembered on the device. Track's list and Find cover every route; Find asks for the network of a request ID.

### A second lightbulb (`GatewayLightbulbV2`)

`routes[0].foreign.addresses.GatewayLightbulbV2` (the Base route) is optional and ships blank, which leaves it off. A lightbulb's dispute template is fixed when it is deployed, so a new template needs a new `GatewayLightbulb`; this key lets the site move to it without breaking the first one's links.

- **Blank:** everything uses `GatewayLightbulb`, as before.
- **Set:** new requests, the fee quote, the USDC approval and the Request page's bulb use `GatewayLightbulbV2`. `GatewayLightbulb` stays readable: Track, Find, the request list and `/case/<number>` look a request up on both, so `/track/<id>` and `/case/<number>` keep working for the first lightbulb's requests and cases.
- Request numbers are the ForeignGateway's dispute IDs. Both lightbulbs must use the configured `ForeignGateway`, which never gives out an ID twice, so a number names one request whichever lightbulb it is on.
- Each lightbulb contract keeps its own bulbs. Track reads the bulb on the request's own lightbulb; the Request page shows your bulb on the active one, where your next request goes.
- `GatewayLightbulbV2` is the lightbulb registered with the court template in [docs/court-template.md](docs/court-template.md). While its requests are in court, Track tells jurors which answer flips the bulb. Requests on `GatewayLightbulb` (template 197, with other answers) get no such line.

The switch, once the new lightbulb is deployed, is one line in `config/testnet.json`:

```diff
-      "GatewayLightbulbV2": "",
+      "GatewayLightbulbV2": "0x<the new GatewayLightbulb>",
```

Leave `GatewayLightbulb` and `foreign.fromBlock` as they are. Moving `fromBlock` to the new lightbulb's deploy block would hide the first lightbulb's requests from Track (event scans start there).

The HomeGateway's `CrossChainDisputeIncoming`, which gives the transaction that opened a court case, is read in both shapes it has had: the eight-argument one of the pinned kleros-v2 commit (the devnet, and the testnet up to its HomeGateway upgrade) and the six-argument one of kleros-v2 `dev`, which the upgraded HomeGateway emits. The court case number itself is read from the HomeGateway's state, so it does not depend on either.

`scannerUrl` (optional, https) is the base URL of [Veashi Scanner](https://github.com/kleros/vea/tree/dev/veashi-scanner) (`kleros/vea`), the Hashi cross-chain message explorer. When it is set, Track links each leg's message there, by the transaction that dispatched it: the request on the foreign chain, and the ruling or the creation failure on the home chain (`<scannerUrl>/tx/<chainId>/<txHash>`). Without it, or on the devnet, there are no scanner links.

Optional build variables: `VITE_VEASHI_RPC_<chainId>` replaces one chain's RPC URL in every route that uses it; `VITE_VEASHI_FOREIGN_RPC` the default route's foreign chain and `VITE_VEASHI_HOME_RPC` its home chain (still https only), for example with a provider key's URL; note that anything in a `VITE_` variable ends up in the public bundle.

RPCs and `eth_getLogs`: Track reads events, and public RPCs cap the block range of one `eth_getLogs` call. Measured on 2026-11-11: Base Sepolia's own `https://sepolia.base.org` allows only 200 blocks (a week of Base Sepolia is about 300,000 blocks), publicnode 50,000, and drpc's free plan 10,000. Arbitrum Sepolia's own RPC answered 2,000,000 blocks in one call. The config therefore uses `https://base-sepolia-rpc.publicnode.com` for Base Sepolia. The reader splits a refused range in chunks of the limit the error names, caches the logs per query so a poll only reads the blocks since the last one, and starts a request's foreign-chain reads at the request's own block. With publicnode, a request 300,000 blocks after `fromBlock` takes about 9 calls per query on first load and 2 per poll.

What Netlify relies on:

- `package.json` has `"packageManager": "yarn@4.9.2"` and a `yarn.lock` is committed, so Netlify installs Yarn and runs `yarn install`; `.yarnrc.yml` sets `nodeLinker: node-modules` (required on Netlify) and `yarnPath` to the committed release.
- `netlify.toml` sets the build command (`yarn build`), publish directory (`dist`), Node 22, and a `/*` to `/index.html` rewrite (status 200) so that `/track/<id>` works on reload. `public/_headers` adds basic security headers, without a CSP that could block wallet extensions.
- The `contracts/lib/kleros-v2` submodule is only for the local devnet's contracts; the web build does not read it. Check a build without submodules with `git clone <repo> && cd <repo> && yarn install --immutable && VITE_VEASHI_NETWORK=testnet yarn build`.

Local check of a testnet build: `VITE_VEASHI_NETWORK=testnet yarn build && yarn preview`.

## x402 demo

The `/x402` pages sell a test picture for 0.01 USDC on Arc testnet through [x402](https://x402.org), paid into the Kleros escrow, so the buyer can dispute it in Kleros Court. Three Netlify functions serve the shop:

- `/.netlify/functions/x402-offer`: the offer as JSON (the picture's SHA-256, price, merchant, operator, network).
- `/.netlify/functions/x402-picture`: answers `402` with the x402 offer; paid, it has the payment authorized on Arc, then sends the picture. The merchant cheats at random and sometimes sends a cracked bulb instead.
- `/.netlify/functions/x402-pin`: for the payer of a payment that can still be disputed, pins the agreement and the received file to IPFS for the court.

Set these on Netlify (Site settings, Environment variables), never in the repo:

| Variable | What it does | Without it |
| --- | --- | --- |
| `X402_FACILITATOR_KEY` | Key of the account that sends the `authorize` transaction on Arc and pays its gas in USDC. | The shop shows its offer, and refuses payments with a 503 before anything is charged. |
| `PINATA_JWT` | Pinata key the pin function uploads with. | The pin function refuses with a 503. |
| `X402_CHEAT` | `random` (the default), `always` or `never`: whether the merchant sends the wrong picture. | `random`. |

`@x402/evm@2.32.0` is patched (`.yarn/patches`): on Arc gas is paid in USDC, and without the patch x402 refuses every settle there because the relayer's USDC balance falls by the gas.

Run it locally (the functions, and Vite against the testnets with `/.netlify/functions` proxied to them; everything on 127.0.0.1):

```bash
X402_FUNCTIONS_PORT=5332 X402_APP_PORT=5331 bash scripts/x402-dev.sh
# then open http://127.0.0.1:5331/x402
```

The script holds no secret: the functions read `X402_FACILITATOR_KEY`, `PINATA_JWT` and `X402_CHEAT` from the environment it is started with. For browser tests without a wallet extension, also set `X402_TEST_SIGNER_PORT` and `X402_TEST_SIGNER_KEY` (a throwaway testnet key): the script then starts `scripts/x402-test-signer.ts`, a local wallet that signs only this demo's Arc payments, pin texts and the operator's release, dispute and refund-claim calls, and answers only the app on `X402_APP_PORT`; the dev server offers it as the wallet to connect on the x402 pages. A site build never includes it.

## Origin

This app was first developed inside the [kleros-v2](https://github.com/kleros/kleros-v2) monorepo, on a branch that was not published, and moved to its own repository on 2026-10-15 with its history. The Kleros v2 contracts its devnet deploys come from the kleros-v2 submodule.
