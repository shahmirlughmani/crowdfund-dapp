// End-to-end backend tests: Alchemy webhook -> PostgreSQL -> REST API, plus reconciler confirmation and reorg handling.
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { Reconciler } from "../src/indexer/reconciler.ts";
import { blockHash, db, encodeLog, FakeChain, now, resetDb, txHash, webhookDelivery } from "./helpers.ts";

const CREATOR = "0x00000000000000000000000000000000000000c1";
const ALI = "0x00000000000000000000000000000000000000a1";
const SARA = "0x00000000000000000000000000000000000000b2";
const ETH = 10n ** 18n;

function setup() {
  const chain = new FakeChain();
  const reconciler = new Reconciler(db, chain, { deployBlock: 100, confirmations: 2, logChunkBlocks: 10, maxBlocksPerTick: 1000, intervalMs: 1000 });
  const app = createApp({ db, chain, getLastConfirmedBlock: () => reconciler.lastConfirmedBlock() });
  return { chain, reconciler, app };
}

/** CampaignCreated log: goal 1 ETH, ends in 1 hour (or `endsIn` seconds; negative = already over). */
const created = (id: number, block: number, endsIn = 3600, goal = ETH, creator = CREATOR) =>
  encodeLog("CampaignCreated", [id, creator, `Campaign ${id}`, "Books for the lab", goal, now() + endsIn], block);
const donated = (id: number, donor: string, amount: bigint, block: number, logIndex = 0, hash?: string) =>
  encodeLog("Donated", [id, donor, amount], block, logIndex, hash);

async function deliver(app: ReturnType<typeof setup>["app"], id: string, block: number, logs: ReturnType<typeof encodeLog>[], hash?: string) {
  const { body, signature } = webhookDelivery(id, block, logs, hash);
  return request(app).post("/webhooks/alchemy").set("content-type", "application/json").set("x-alchemy-signature", signature).send(body);
}

beforeEach(resetDb);
afterAll(() => db.$disconnect());

describe("Alchemy webhook ingestion", () => {
  it("indexes a campaign and its donations from signed deliveries and serves them via the API", async () => {
    const { app } = setup();
    expect((await deliver(app, "whevt_1", 101, [created(1, 101)])).status).toBe(200);
    const res = await deliver(app, "whevt_2", 102, [donated(1, ALI, (3n * ETH) / 10n, 102), donated(1, SARA, ETH / 10n, 102, 1), donated(1, ALI, ETH / 10n, 102, 2)]);
    expect(res.status).toBe(200);

    const list = await request(app).get("/api/campaigns?status=active");
    expect(list.body.total).toBe(1);
    expect(list.body.items[0]).toMatchObject({ id: 1, title: "Campaign 1", status: "active", raisedWei: "500000000000000000", progressPct: 50, donors: 2 });

    const detail = await request(app).get("/api/campaigns/1");
    expect(detail.body).toMatchObject({
      creator: CREATOR,
      description: "Books for the lab",
      goalWei: ETH.toString(),
      raisedWei: "500000000000000000",
      goalReached: false,
      claimable: false,
      refundsOpen: false,
      donations: 3,
      pendingDonations: 3, // seen via webhook, not yet confirmed by the reconciler
    });
    // top donors: ALI gave 0.3 + 0.1, SARA 0.1
    expect(detail.body.topDonors).toEqual([
      { rank: 1, donor: ALI, donations: 2, totalWei: "400000000000000000" },
      { rank: 2, donor: SARA, donations: 1, totalWei: "100000000000000000" },
    ]);

    const donations = await request(app).get("/api/campaigns/1/donations");
    expect(donations.body.total).toBe(3);
    expect(donations.body.items[0]).toMatchObject({ confirmed: false });
  });

  it("rejects forged deliveries", async () => {
    const { app } = setup();
    const { body } = webhookDelivery("whevt_x", 101, [created(1, 101)]);
    const res = await request(app).post("/webhooks/alchemy").set("content-type", "application/json").set("x-alchemy-signature", "00".repeat(32)).send(body);
    expect(res.status).toBe(401);
    expect(await db.campaign.count()).toBe(0);
  });

  it("is idempotent: a retried delivery changes nothing", async () => {
    const { app } = setup();
    const logs = [created(1, 101), donated(1, ALI, ETH, 101, 1)];
    await deliver(app, "whevt_1", 101, logs);
    const again = await deliver(app, "whevt_1", 101, logs);
    expect(again.body).toEqual({ ok: true, duplicate: true });
    // even under a NEW delivery id the same logs are not counted twice (ids = txHash:logIndex)
    await deliver(app, "whevt_1_retry", 101, logs);
    expect(await db.chainEvent.count()).toBe(2);
    expect((await request(app).get("/api/campaigns/1")).body.raisedWei).toBe(ETH.toString());
  });

  it("defers a donation that arrives before its campaign, and the reconciler repairs it", async () => {
    const { app, chain, reconciler } = setup();
    const campaign = created(1, 101);
    const gift = donated(1, ALI, ETH / 2n, 102);
    await deliver(app, "whevt_d", 102, [gift]); // out of order
    expect(await db.donation.count()).toBe(0);

    chain.logs = [campaign, gift];
    chain.head = 110;
    await reconciler.tick();
    expect(await db.donation.count()).toBe(1);
  });
});

describe("Campaign lifecycle", () => {
  it("claim: goal reached -> creator claims -> status 'claimed'", async () => {
    const { app } = setup();
    await deliver(app, "whevt_1", 101, [created(1, 101), donated(1, ALI, ETH, 101, 1)]);
    expect((await request(app).get("/api/campaigns/1")).body).toMatchObject({ goalReached: true, claimable: true, status: "active" });
    await deliver(app, "whevt_2", 102, [encodeLog("FundsClaimed", [1, CREATOR, ETH], 102)]);
    const detail = await request(app).get("/api/campaigns/1");
    expect(detail.body).toMatchObject({ status: "claimed", claimable: false, refundsOpen: false });
    expect(detail.body.claimedTx).toMatch(/^0x/);
  });

  it("refund: failed campaign -> donors refund -> raised goes down and the account page shows it", async () => {
    const { app } = setup();
    // deadline already passed and only 0.5 of 1 ETH raised -> failed
    await deliver(app, "whevt_1", 101, [created(1, 101, -60), donated(1, ALI, ETH / 2n, 101, 1)]);
    let detail = await request(app).get("/api/campaigns/1");
    expect(detail.body).toMatchObject({ status: "failed", refundsOpen: true });

    let me = await request(app).get(`/api/accounts/${ALI}`);
    expect(me.body.contributions).toEqual([
      { campaignId: 1, title: "Campaign 1", status: "failed", donatedWei: (ETH / 2n).toString(), refundedWei: "0", balanceWei: (ETH / 2n).toString(), canRefund: true, pending: true },
    ]);

    await deliver(app, "whevt_2", 102, [encodeLog("Refunded", [1, ALI, ETH / 2n], 102)]);
    detail = await request(app).get("/api/campaigns/1");
    expect(detail.body).toMatchObject({ raisedWei: "0", refundedWei: (ETH / 2n).toString(), topDonors: [] });
    me = await request(app).get(`/api/accounts/${ALI}`);
    expect(me.body.contributions[0]).toMatchObject({ balanceWei: "0", canRefund: false });
  });

  it("cancel: status 'cancelled' and refunds open immediately", async () => {
    const { app } = setup();
    await deliver(app, "whevt_1", 101, [created(1, 101), donated(1, SARA, ETH / 4n, 101, 1)]);
    await deliver(app, "whevt_2", 102, [encodeLog("CampaignCancelled", [1], 102)]);
    expect((await request(app).get("/api/campaigns/1")).body).toMatchObject({ status: "cancelled", refundsOpen: true });
    expect((await request(app).get(`/api/accounts/${SARA}`)).body.contributions[0]).toMatchObject({ canRefund: true });
  });

  it("filters by status and creator, ranks the leaderboard and counts stats", async () => {
    const { app } = setup();
    await deliver(app, "whevt_1", 101, [
      created(1, 101), // active
      created(2, 101, -60, ETH, ALI), // ended without money -> failed
      created(3, 101, -60, ETH / 10n), // ended, funded -> successful
    ].map((l, i) => ({ ...l, logIndex: i })));
    await deliver(app, "whevt_2", 102, [donated(3, SARA, ETH, 102), donated(1, ALI, ETH / 2n, 102, 1)]);

    const ids = async (q: string) => (await request(app).get(`/api/campaigns${q}`)).body.items.map((c: { id: number }) => c.id);
    expect(await ids("")).toEqual([3, 2, 1]);
    expect(await ids("?status=active")).toEqual([1]);
    expect(await ids("?status=failed")).toEqual([2]);
    expect(await ids("?status=successful")).toEqual([3]);
    expect(await ids(`?creator=${ALI}`)).toEqual([2]);

    const board = await request(app).get("/api/leaderboard?limit=3");
    expect(board.body.topDonors.map((d: { donor: string }) => d.donor)).toEqual([SARA, ALI]);
    expect(board.body.topCampaigns[0]).toMatchObject({ id: 3, progressPct: 1000 }); // 1 ETH of a 0.1 ETH goal

    const stats = await request(app).get("/api/stats");
    expect(stats.body).toMatchObject({ campaigns: 3, activeCampaigns: 1, donations: 2, uniqueDonors: 2, totalDonatedWei: (ETH + ETH / 2n).toString() });
  });
});

describe("Reconciler", () => {
  it("backfills history from the deploy block and confirms events", async () => {
    const { chain, reconciler, app } = setup();
    chain.logs = [created(1, 101), donated(1, ALI, ETH / 10n, 105), donated(1, SARA, ETH / 10n, 130)];
    chain.head = 131; // confirmations = 2 -> safe head 129
    const r = await reconciler.tick();
    expect(r).toMatchObject({ from: 100, to: 129 });
    expect(await db.donation.count()).toBe(1); // block 130 not final yet
    expect(await db.chainEvent.count({ where: { confirmed: false } })).toBe(0);

    chain.head = 140;
    await reconciler.tick();
    const detail = await request(app).get("/api/campaigns/1");
    expect(detail.body.donations).toBe(2);
    expect(detail.body.pendingDonations).toBe(0);
  });

  it("removes a webhook donation that was reorged out of the canonical chain", async () => {
    const { app, chain, reconciler } = setup();
    const campaign = created(1, 101);
    const orphan = donated(1, ALI, ETH / 2n, 105, 0, blockHash(105, "f")); // on a fork
    await deliver(app, "whevt_c", 101, [campaign]);
    await deliver(app, "whevt_o", 105, [orphan], blockHash(105, "f"));
    expect((await request(app).get("/api/campaigns/1")).body.raisedWei).toBe((ETH / 2n).toString());

    chain.logs = [campaign]; // canonical chain: the donation never happened
    chain.head = 120;
    const r = await reconciler.tick();
    expect(r?.removed).toBe(1);
    expect((await request(app).get("/api/campaigns/1")).body.raisedWei).toBe("0");
  });

  it("ignores late webhook retries for blocks already finalized", async () => {
    const { app, chain, reconciler } = setup();
    chain.logs = [created(1, 101)];
    chain.head = 150;
    await reconciler.tick(); // finalized up to 148
    await deliver(app, "whevt_late", 120, [encodeLog("Donated", [1, ALI, ETH], 120, 0, blockHash(120), txHash())]);
    expect(await db.donation.count()).toBe(0); // reconciler data is authoritative for finalized blocks
  });
});

describe("API validation", () => {
  it("returns 400 for invalid input and 404 for unknown resources", async () => {
    const { app } = setup();
    expect((await request(app).get("/api/campaigns/abc")).status).toBe(400);
    expect((await request(app).get("/api/campaigns?pageSize=1000")).status).toBe(400);
    expect((await request(app).get("/api/campaigns?status=bogus")).status).toBe(400);
    expect((await request(app).get("/api/campaigns?creator=not-an-address")).status).toBe(400);
    expect((await request(app).get("/api/accounts/not-an-address")).status).toBe(400);
    expect((await request(app).get("/api/campaigns/999")).status).toBe(404);
    expect((await request(app).get("/api/campaigns/999/top-donors")).status).toBe(404);
    expect((await request(app).get("/api/nope")).status).toBe(404);
  });
});
