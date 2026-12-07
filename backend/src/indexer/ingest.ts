// Idempotent event ingestion + projection into read-models.
// Safe to call many times with the same log (webhook retries, reconciler re-scans).
import type { Db } from "../lib/db.ts";
import { logger } from "../lib/logger.ts";
import type { DecodedLog } from "./decode.ts";

export type IngestSource = "WEBHOOK" | "RECONCILER";
export type IngestResult = "applied" | "deferred";

type Tx = Parameters<Parameters<Db["$transaction"]>[0]>[0];

export async function ingest(db: Db, ev: DecodedLog, source: IngestSource): Promise<IngestResult> {
  return db.$transaction(async (tx) => {
    const existing = await tx.chainEvent.findUnique({ where: { id: ev.id } });
    if (existing && existing.blockHash !== ev.blockHash) {
      // Same tx re-included in a different block after a reorg: drop the stale version (cascades to read-models).
      await tx.chainEvent.delete({ where: { id: ev.id } });
    }
    const confirmed = source === "RECONCILER";
    await tx.chainEvent.upsert({
      where: { id: ev.id },
      create: {
        id: ev.id,
        eventName: ev.name,
        blockNumber: ev.blockNumber,
        blockHash: ev.blockHash,
        blockTimestamp: new Date(ev.blockTimestamp * 1000),
        txHash: ev.txHash,
        logIndex: ev.logIndex,
        args: ev.args,
        source,
        confirmed,
      },
      update: confirmed ? { confirmed: true } : {},
    });
    return project(tx, ev);
  });
}

// How each event changes OUR tables. Upserts/updates only, so applying the same event twice is harmless.
async function project(tx: Tx, ev: DecodedLog): Promise<IngestResult> {
  switch (ev.name) {
    case "CampaignCreated": {
      const a = ev.args;
      const data = {
        creator: a.creator,
        title: a.title,
        description: a.description,
        goalWei: a.goal,
        deadline: new Date(a.deadline * 1000),
        createdEventId: ev.id,
      };
      await tx.campaign.upsert({ where: { id: a.campaignId }, create: { id: a.campaignId, ...data }, update: data });
      return "applied";
    }
    case "Donated": {
      if (!(await tx.campaign.findUnique({ where: { id: ev.args.campaignId } }))) return defer(ev); // arrived early -> reconciler retries
      await tx.donation.upsert({
        where: { id: ev.id },
        create: {
          id: ev.id,
          campaignId: ev.args.campaignId,
          donor: ev.args.donor,
          amountWei: ev.args.amount,
          blockNumber: ev.blockNumber,
          txHash: ev.txHash,
          donatedAt: new Date(ev.blockTimestamp * 1000),
        },
        update: {},
      });
      return "applied";
    }
    case "Refunded": {
      if (!(await tx.campaign.findUnique({ where: { id: ev.args.campaignId } }))) return defer(ev);
      await tx.refund.upsert({
        where: { id: ev.id },
        create: {
          id: ev.id,
          campaignId: ev.args.campaignId,
          donor: ev.args.donor,
          amountWei: ev.args.amount,
          blockNumber: ev.blockNumber,
          txHash: ev.txHash,
          refundedAt: new Date(ev.blockTimestamp * 1000),
        },
        update: {},
      });
      return "applied";
    }
    case "FundsClaimed": {
      const updated = await tx.campaign.updateMany({ where: { id: ev.args.campaignId }, data: { claimedEventId: ev.id } });
      return updated.count ? "applied" : defer(ev);
    }
    case "CampaignCancelled": {
      const updated = await tx.campaign.updateMany({ where: { id: ev.args.campaignId }, data: { cancelledEventId: ev.id } });
      return updated.count ? "applied" : defer(ev);
    }
  }
}

function defer(ev: DecodedLog): IngestResult {
  // The parent record this event refers to is not indexed yet - out-of-order delivery.
  // The raw event is stored; the reconciler re-applies it when it processes the block range in order.
  logger.warn({ event: ev.name, id: ev.id, args: ev.args }, "projection deferred: parent record not indexed yet");
  return "deferred";
}
