# Viva cheat sheet: CampusFund

The viva asks every member to: show the app working · explain one contract function and its event · find where the backend stores
that event · explain one test · answer "same webhook twice?" or "why does the user sign, not the server?". Practise all of these.

## 1. Follow one donation through the code (the most likely question)
| Step | File | What happens |
|---|---|---|
| 1 | `frontend/src/pages/CampaignPage.tsx` → `donate()` | `parseEther("0.01")` → `appContract(signer).getFunction("donate")(id, { value })` inside `useTransaction().run` |
| 2 | `frontend/src/hooks/useTransaction.ts` | state machine: *wallet* → *pending (hash)* → *confirmed* / *failed* (error decoded by `explainError`) |
| 3 | `contracts/contracts/Crowdfund.sol` → `donate()` | checks (exists, not closed, before deadline, value > 0) → `contributions += value`, `raised += value` → `emit Donated(id, donor, amount)` |
| 4 | `backend/src/webhooks/alchemy.ts` | Alchemy POSTs the log; HMAC signature checked on the raw body; delivery id stored (duplicates ignored) |
| 5 | `backend/src/indexer/decode.ts` | `parseLog` → `{ name: "Donated", args: { campaignId, donor (lower-case), amount (string) } }`, id = `txHash:logIndex` |
| 6 | `backend/src/indexer/ingest.ts` → `ingest()` / `project()` | upsert `ChainEvent`, then `case "Donated"`: upsert a `Donation` row (deferred if the campaign isn't indexed yet) |
| 7 | `backend/src/api/dto.ts` → `loadTotals()` | `SUM(amountWei)` of donations − refunds per campaign, in PostgreSQL |
| 8 | `backend/src/api/campaigns.ts` → `GET /api/campaigns/:id` | JSON with `raisedWei`, `progressPct`, `topDonors`, `pendingDonations` |
| 9 | `frontend/src/hooks/queries.ts` → `useCampaign` | polls every 5 s while active/pending → progress bar moves, row goes ⏳ pending → ✔ final |

## 2. Contract questions
- **Why all-or-nothing?** Donors only lose their ETH if the project actually got its full goal. Otherwise `refund()` returns it.
- **Who can claim?** Only `creator` (`if (msg.sender != c.creator) revert NotCreator()`), and only when `raised >= goal`. Claim closes the campaign.
- **When can a donor refund?** If `cancelled`, or `block.timestamp >= deadline && raised < goal`. Never after a claim (`CampaignClosed`).
- **Checks-Effects-Interactions:** in `claim`/`refund` we set `claimed = true` / `contributions = 0` and emit the event *before*
  `call{value: amount}`. If an attacker re-enters, their balance is already 0, and `nonReentrant` blocks it anyway
  (test: `Crowdfund.t.sol → test_ReentrantRefundFails`).
- **Why custom errors and not `require("text")`?** Cheaper gas, and the frontend decodes them (`contractInterface.parseError`) into friendly text (`FRIENDLY` map in `frontend/src/lib/contract.ts`).
- **Why is `description` only in the event, not in storage?** Storage is expensive; the backend gets it from the event anyway.
- **Why does `Refunded` exist if the contract already knows balances?** The backend learns *only* from events: without `Refunded`, the API would show money the contract no longer holds.
- **`raised`** = ETH currently held for the campaign (donations − refunds). Each campaign is separate, so claiming #1 can't touch #2's ETH (test "keeps the money of different campaigns apart").

## 3. Backend questions
- **What if the same webhook arrives twice?** (1) `WebhookDelivery` id already stored → `{ ok: true, duplicate: true }`. (2) Even with a new
  delivery id, every event has id `txHash:logIndex` and we **upsert**, so the same donation is never counted twice. Test: *"is idempotent"*.
- **Why two ways in (webhook + reconciler)?** Webhook = fast (seconds) but can be lost, late or out of order. Reconciler = pulls `eth_getLogs`
  from the deploy block, fills gaps, marks events `confirmed` after `CONFIRMATIONS` blocks, removes events that a **reorg** dropped.
- **Reorg?** The chain replaced a recent block. Our rows point to their `ChainEvent` with `ON DELETE CASCADE`: delete the event → its `Donation` disappears, and totals are recomputed with `SUM`, so nothing drifts. Test: *"removes a webhook donation that was reorged out"*.
- **Why is wei stored as `NUMERIC(78,0)` and sent as strings?** uint256 is up to 78 digits; JS `Number` is exact only to ~9·10^15 (0.009 ETH in wei!). NUMERIC is exact *and* lets SQL sum/sort for the leaderboard.
- **Why is `status` computed, not stored?** It depends on the clock (deadline) and on money raised, so it would go stale. `campaignStatus()` in `dto.ts` uses the same rules as the contract.
- **Out-of-order events?** A `Donated` that arrives before its `CampaignCreated` is stored raw and `defer`red; the reconciler re-applies it in block order. Test: *"defers a donation that arrives before its campaign"*.
- **Input validation:** zod on every param/query → 400 for bad input, 404 for unknown ids.

## 4. Frontend / general questions
- **Why does the user sign, not the server?** The money is the user's; only their private key (in MetaMask) can authorise spending it. If the server signed, it would need users' keys (a huge security risk) or would pay with its own ETH, and the contract would see the *server* as `msg.sender`, so `contributions`, `creator` and refunds would all belong to the wrong address.
- **Why read from the backend and not the chain?** Lists, sums, leaderboards and history need many calls on-chain; the backend has them indexed in one SQL query.
- **Transaction status:** *Confirm in your wallet…* → *⏳ Waiting for the next block* (hash, Etherscan link) → *✔ Confirmed* or *✘ readable error*. ethers simulates first, so a revert is shown **before** any gas is spent.
- **Pending vs final:** webhook rows have `confirmed=false` until the reconciler sees them `CONFIRMATIONS` (6) blocks deep.

## 5. Explain one test (pick one and know it line by line)
`contracts/test/Crowdfund.ts → "gives donors their ETH back when the deadline passes without reaching the goal"`:
ali donates 0.4 and sara 0.1 (goal 1 ETH) → `time.increaseTo(deadline)` moves the chain clock → ali's `refund(1)` must emit
`Refunded(1, ali, 0.4 ETH)`, increase ali's balance by 0.4 ETH and decrease the contract's by 0.4 (`changeEtherBalances`) → her
contribution becomes 0 and `raised` drops to 0.1 → a second refund reverts with `NothingToRefund`.

## 6. Demo script (3–5 min)
1. `npm test` → 24 + 15 + 4 passing.
2. Etherscan: contract address, a `Donated` event in the *Events* tab.
3. App: create a campaign (5-minute demo duration) → donate from a 2nd account (show pending → confirmed, progress bar, top donors) →
   reach the goal and **claim** from the creator *or* let it fail and **refund** → leaderboard / my activity.
