# 🤝 CampusFund: Mini Crowdfunding DApp

CampusFund lets students and societies raise small amounts of ETH for campus projects (lab books, robotics kits, charity drives)
**without trusting a middleman to hold the money**. A creator starts a campaign with a **goal** and a **deadline**; anyone can donate.
The smart contract holds the ETH and enforces an *all-or-nothing* rule: if the goal is reached, only the creator can claim the money;
if the deadline passes without reaching the goal (or the creator cancels), every donor can take their own ETH back. Nobody, not even
the app's developers, can move the money any other way.

**Assignment idea #6 (Mini Crowdfunding)**, with the stretch feature (**progress bars + top donors**, per campaign and a global
leaderboard) and an extra **cancel** function.

## Team
| Name | Roll no | Section | Main part |
|---|---|---|---|
| Shahmir Asif | 22i-0556 | B | All parts (contract, backend, frontend), individual submission |

## Architecture

```mermaid
flowchart LR
    FE["React (Vite)<br/>CampusFund UI"] -- "HTTP GET (reads)" --> BE["Express API<br/>:4000"]
    BE <--> DB[("PostgreSQL<br/>Campaign · Donation · Refund")]
    FE -- "MetaMask signs (writes):<br/>createCampaign · donate · claim · refund · cancelCampaign" --> SC["Crowdfund.sol<br/>on Sepolia"]
    SC -- "events: Alchemy webhook (seconds)<br/>+ reconciler eth_getLogs (confirms, backfills, reorgs)" --> BE
```

**Contract → events → backend (Express + PostgreSQL) → API → React.**
1. The user clicks e.g. *Donate*; MetaMask signs `donate(id)` and sends it to the contract (the server never holds a user key).
2. The contract updates its state and emits `Donated(campaignId, donor, amount)`.
3. The backend learns about it from the **Alchemy webhook** (push, seconds) and the **reconciler** (pull, `eth_getLogs`, marks it final after
   `CONFIRMATIONS` blocks). `decode.ts` turns the raw log into a typed event; `ingest.ts → project()` stores it as a `Donation` row.
4. The API sums donations − refunds in PostgreSQL; React polls the API and shows the new total, **pending** first, then **final**.

The database is only an index: delete it and the reconciler rebuilds everything from the contract's events.

## Smart contract
- **Sepolia address:** `0x...` ([Etherscan](https://sepolia.etherscan.io/address/0x...)) ← _fill in after `npm run deploy:sepolia`_
- File: [`contracts/contracts/Crowdfund.sol`](contracts/contracts/Crowdfund.sol) · Solidity 0.8.28 · OpenZeppelin `ReentrancyGuard`

| Function | Who can call | What it does | Event |
|---|---|---|---|
| `createCampaign(title, description, goal, deadline)` | anyone | Starts campaign `#id` (ids from 1). Title 1–80 chars, description ≤ 500, goal > 0, deadline 1 min – 90 days ahead | `CampaignCreated(campaignId, creator, title, description, goal, deadline)` |
| `donate(campaignId)` *payable* | anyone | Adds `msg.value` while the campaign is open and before its deadline | `Donated(campaignId, donor, amount)` |
| `claim(campaignId)` | **creator only** | Once `raised ≥ goal` (before or after the deadline): sends all raised ETH to the creator and closes the campaign | `FundsClaimed(campaignId, creator, amount)` |
| `refund(campaignId)` | a donor | If the campaign was cancelled, or the deadline passed with `raised < goal`: returns that donor's whole contribution | `Refunded(campaignId, donor, amount)` |
| `cancelCampaign(campaignId)` | **creator only** | Stops an unclaimed campaign; donors can refund at once | `CampaignCancelled(campaignId)` |
| `getCampaign(id)`, `contributions(id, donor)`, `campaignCount()` | view | Read state | – |

**Custom errors:** `InvalidTitle`, `InvalidDescription`, `InvalidGoal`, `InvalidDeadline`, `CampaignNotFound(id)`, `NotCreator`, `ZeroDonation`,
`CampaignEnded(id)` (deadline passed), `CampaignClosed(id)` (claimed/cancelled), `GoalNotReached(id)`, `RefundNotAvailable(id)`,
`NothingToRefund`, `TransferFailed`.

**Safety:** `claim` and `refund` follow **Checks → Effects → Interactions** (state is updated and the event emitted *before* ETH is sent)
and are also `nonReentrant`. Each campaign's money is tracked separately (`raised`), so claiming one campaign can never touch another's ETH.

**Tests:** 24 passing = 21 TypeScript (Mocha + ethers) + 3 Solidity (incl. a **fuzz test** and a **re-entrancy attack** contract).
14 tests are dedicated revert cases, and every custom error is covered.

## API
Base URL `http://localhost:4000`. Amounts are **wei as decimal strings** (uint256 doesn't fit in a JS number).

| Method & path | Returns |
|---|---|
| `GET /api/campaigns?status=&creator=&page=&pageSize=` | Paged list; filter by `status` (`active` · `successful` · `failed` · `claimed` · `cancelled`) and/or `creator`. Each item: id, title, creator, goalWei, raisedWei, progressPct, goalReached, donors, deadline, status |
| `GET /api/campaigns/:id` | Detail: description, raised/donated/refunded wei, progress, `claimable`, `refundsOpen`, donation & donor counts, `pendingDonations`, **top 5 donors**, created/claimed/cancelled tx hashes |
| `GET /api/campaigns/:id/donations?page=` | Paged donations (donor, amountWei, txHash, block, time, `confirmed`) |
| `GET /api/campaigns/:id/top-donors?limit=` | Per-campaign leaderboard (net = donated − refunded) |
| `GET /api/leaderboard?limit=` | Global top donors + best-funded campaigns |
| `GET /api/accounts/:address` | Campaigns I created + campaigns I donated to, with my balance and `canRefund` |
| `GET /api/stats` | Totals (campaigns, active, donations, unique donors, ETH donated/refunded) + indexer sync status |
| `GET /health` · `GET /ready` | Liveness · readiness (database + RPC reachable) |
| `POST /webhooks/alchemy` | Alchemy Custom Webhook receiver (HMAC-signed; duplicates ignored) |

Database tables ([`schema.prisma`](backend/prisma/schema.prisma)): `ChainEvent` (every raw event, key `txHash:logIndex`), `Campaign`,
`Donation`, `Refund` (each row points to the event that created it with `ON DELETE CASCADE`, so a chain reorg removes it automatically),
plus `WebhookDelivery` and `SyncState`. Wei is stored as `NUMERIC(78,0)` so PostgreSQL can `SUM` it exactly for totals and leaderboards.

## Run it locally
**Prerequisites:** Node.js **22.13+** (even versions: 22/24/26), Git, Docker Desktop (or a free Neon PostgreSQL URL), MetaMask.

```bash
npm install                      # all three workspaces + Prisma client
npm test                         # contracts (24) + backend (15, needs Postgres: run `npm run db:up` first) + frontend (4)
```

### A. Local chain (free, instant: use this for development)
```bash
# Terminal 1: local blockchain (prints 20 test accounts with 10,000 ETH each; leave it running)
npm run chain

# Terminal 2
npm run deploy:local             # deploy Crowdfund
npm run export:local             # ABI + address + deploy block -> backend/ and frontend/
npm run seed:local               # 3 demo campaigns + donations (one ends after 5 minutes -> shows the refund flow)
npm run db:up                    # PostgreSQL 17 in Docker
cp backend/.env.example backend/.env
```
In `backend/.env` set:
```
DATABASE_URL="postgresql://crowdfund:crowdfund@localhost:5432/crowdfund"
RPC_URL="http://127.0.0.1:8545"
CONFIRMATIONS=0
LOG_CHUNK_BLOCKS=1000
```
```bash
npm run db:migrate               # create the tables
npm run backend                  # http://localhost:4000  ("indexer up to date" in the log)

# Terminal 3
npm run frontend                 # http://localhost:5173
```
MetaMask: **Connect wallet** → it adds "Hardhat Local" → import test account #0 (campaign creator in the seed) and #1/#2 (donors) with the
private keys printed by `npm run chain`. These keys are public test keys: local use only.
*Restarted the chain?* Run `deploy:local`, `export:local`, `seed:local`, `npm run db:reset`, and in MetaMask *Settings → Advanced → Clear activity tab data*.

### B. Sepolia (what the demo uses)
```bash
cd contracts
npx hardhat keystore set SEPOLIA_RPC_URL        # https://eth-sepolia.g.alchemy.com/v2/<KEY>
npx hardhat keystore set SEPOLIA_PRIVATE_KEY    # PRACTICE wallet with SepoliaETH only
cd ..
npm run deploy:sepolia           # type y
npm run export                   # ABI + address -> backend/ and frontend/ (commit these generated files)
npm run campaign:sepolia         # optional: one campaign from the deployer (PowerShell: $env:TITLE="..."; $env:GOAL="0.01"; $env:MINUTES="30")
cd contracts && npx hardhat keystore set ETHERSCAN_API_KEY && npx hardhat verify --network sepolia <ADDRESS> && cd ..   # optional bonus: verified source
```
`backend/.env`: your Alchemy URL as `RPC_URL`, `CONFIRMATIONS=6`, `LOG_CHUNK_BLOCKS=10` (Alchemy free plan). Then `npm run db:reset`
(clears local-chain rows), `npm run backend`, `npm run frontend`, and MetaMask on **Sepolia**.

**Alchemy webhook (real-time events):** `ngrok http 4000` → `npm run webhook:query` (prints the GraphQL query for *our five events*) →
Alchemy → Webhooks → Custom Webhook → Sepolia → URL `https://<ngrok>/webhooks/alchemy` → paste query → create → copy its **signing key** into
`ALCHEMY_WEBHOOK_SIGNING_KEY` in `backend/.env` → restart the backend. Without the webhook the reconciler still indexes everything, ~1–2 min later.

**Changed the contract after deploying?** `npm run deploy:sepolia:reset` → `npm run export` → `npm run db:reset` → new webhook + new signing key.

## Screenshots
_Taken from the app running against a local Hardhat chain with the seeded demo campaigns._

**Campaigns list**: progress bars, status badges and status filters
![Campaigns list](docs/screenshots/campaigns.png)

**Campaign page**: donate box, top donors and the indexed donations (pending → final)
![Campaign page](docs/screenshots/campaign.png)

**Leaderboard**: top donors across all campaigns and the best-funded campaigns
![Leaderboard](docs/screenshots/leaderboard.png)

**Start a campaign**
![Start a campaign](docs/screenshots/new-campaign.png)

## Demo video
▶ **[Watch the 3-minute demo (MP4)](https://github.com/shahmirlughmani/crowdfund-dapp/raw/main/docs/demo/CampusFund-demo.mp4)** · file: [`docs/demo/CampusFund-demo.mp4`](docs/demo/CampusFund-demo.mp4)

What it shows, with captions: architecture → `npm test` output (24 + 15 + 4 passing) → campaign list and filters → connect wallet and
create a campaign → the form rejecting 0 ETH → two donations taking it to 110% → the same data from `GET /api/campaigns/:id` → the creator
claiming → a second campaign cancelled and the donor refunding from *My activity* → leaderboard.
_Recorded on a local Hardhat chain: a test wallet with MetaMask's interface signs with Hardhat's test accounts, so every transaction shown is real on that chain._

## What I learned / what was hard
- **The backend only knows what the contract tells it through events.** At first I had no `Refunded` or `FundsClaimed` event, because the
  contract already tracks balances. But then the API kept showing money that had already left the contract. Every state change that the
  UI cares about needs its own event.
- **Money must never be a JavaScript `Number`.** 0.01 ETH is 10^16 wei, which is already past the range where `Number` is exact. I store wei
  as `NUMERIC(78,0)` in PostgreSQL and send it as a string in JSON, and only `formatEth` turns it into text for people.
- **Update state before sending ETH.** In `claim` and `refund` the contract sets `claimed = true` / `contributions = 0` *before* the
  `call{value: ...}`. The Solidity test with a malicious donor contract that calls `refund` again from its `receive()` proved why this matters.
- **Webhooks are not reliable on their own.** They can arrive twice, late, or before the event they depend on. Using `txHash:logIndex` as
  the id with upserts made duplicates harmless, and the reconciler (`eth_getLogs`) fills gaps and removes events after a reorg.
- **The hardest design question was "status".** Whether a campaign is *active*, *successful* or *failed* depends on the clock and on the sum
  of donations, so storing it would go stale. It is computed when the API is read, using the same rules as the contract.

---
<details>
<summary>Project layout & scripts</summary>

| Folder | Stack | What it does |
|---|---|---|
| `contracts/` | Hardhat 3 · Solidity · OpenZeppelin | `Crowdfund.sol` · 24 tests · Ignition module · `seed.ts`, `export-to-apps.ts`, `print-webhook-query.ts` |
| `backend/` | Express 5 · Prisma 7 · PostgreSQL · ethers · zod | Webhook receiver · decoder · projection · reconciler · REST API · 15 tests |
| `frontend/` | React 19 · Vite · React Router · TanStack Query · ethers | Campaigns · campaign page (donate/claim/cancel/refund) · start campaign · leaderboard · my activity |
| `.github/workflows/ci.yml` | GitHub Actions | Tests (with a Postgres service) + typecheck + build on every push |

| Command | Does |
|---|---|
| `npm test` · `npm run typecheck` · `npm run build` | All tests · type-check all workspaces · production builds |
| `npm run coverage -w contracts` | Contract line coverage |
| `npm run chain` · `deploy:local` · `export:local` · `seed:local` | Local blockchain workflow |
| `npm run deploy:sepolia` · `export` · `campaign:sepolia` · `webhook:query` | Sepolia workflow |
| `npm run db:up` · `db:migrate` · `db:reset` | Docker Postgres · apply migrations · wipe the database |
| `npm run backend` · `npm run frontend` | API on :4000 · web app on :5173 |

Built on the course starter [TahaNaqv/blockchain-dapp-lab](https://github.com/TahaNaqv/blockchain-dapp-lab) (`dapp/`): the webhook
signature check, reconciler, wallet provider and transaction hook are the starter's infrastructure; the contract, data model, projection,
API routes, pages and tests are ours.
</details>

🔐 Practice wallet with test ETH only. `.env` files and private keys are never committed (see `.gitignore`).
