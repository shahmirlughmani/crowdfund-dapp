// Shared helpers for the API: wei maths, campaign status and the per-campaign totals that every endpoint needs.
// (The frontend imports nothing from here - it has its own typed client in frontend/src/lib.)
import type { Db } from "../lib/db.ts";

/** Prisma returns NUMERIC columns as Decimal objects; we only need their exact integer text. */
type Dec = { toFixed(): string };
export const wei = (d: Dec | null | undefined): bigint => (d ? BigInt(d.toFixed()) : 0n);

export type CampaignStatus = "active" | "successful" | "failed" | "claimed" | "cancelled";
export const STATUSES = ["active", "successful", "failed", "claimed", "cancelled"] as const;

/** Same rules as the contract: claimed/cancelled close it; otherwise the deadline and the goal decide. */
export function campaignStatus(
  c: { deadline: Date; claimedEventId: string | null; cancelledEventId: string | null },
  raised: bigint,
  goal: bigint,
  now = new Date(),
): CampaignStatus {
  if (c.claimedEventId) return "claimed";
  if (c.cancelledEventId) return "cancelled";
  if (now < c.deadline) return "active";
  return raised >= goal ? "successful" : "failed";
}

/** Percentage with 2 decimals, computed in bigint so huge wei values stay exact. */
export const progressPct = (raised: bigint, goal: bigint) => (goal === 0n ? 0 : Number((raised * 10_000n) / goal) / 100);

export interface Totals {
  donatedWei: bigint;
  refundedWei: bigint;
  raisedWei: bigint; // currently held by the contract for this campaign = donated - refunded
  donations: number;
  donors: number;
}

/** Totals per campaign, aggregated by PostgreSQL (SUM over NUMERIC, so no rounding). */
export async function loadTotals(db: Db, campaignIds?: number[]): Promise<Map<number, Totals>> {
  const where = campaignIds ? { campaignId: { in: campaignIds } } : {};
  const [donated, refunded, donorPairs] = await Promise.all([
    db.donation.groupBy({ by: ["campaignId"], where, _sum: { amountWei: true }, _count: { _all: true } }),
    db.refund.groupBy({ by: ["campaignId"], where, _sum: { amountWei: true } }),
    db.donation.groupBy({ by: ["campaignId", "donor"], where }),
  ]);
  const out = new Map<number, Totals>();
  const get = (id: number) => {
    let t = out.get(id);
    if (!t) out.set(id, (t = { donatedWei: 0n, refundedWei: 0n, raisedWei: 0n, donations: 0, donors: 0 }));
    return t;
  };
  for (const d of donated) Object.assign(get(d.campaignId), { donatedWei: wei(d._sum.amountWei), donations: d._count._all });
  for (const r of refunded) get(r.campaignId).refundedWei = wei(r._sum.amountWei);
  for (const p of donorPairs) get(p.campaignId).donors += 1;
  for (const t of out.values()) t.raisedWei = t.donatedWei - t.refundedWei;
  return out;
}

export const EMPTY_TOTALS: Totals = { donatedWei: 0n, refundedWei: 0n, raisedWei: 0n, donations: 0, donors: 0 };

type CampaignRow = {
  id: number;
  title: string;
  creator: string;
  goalWei: Dec;
  deadline: Date;
  claimedEventId: string | null;
  cancelledEventId: string | null;
};

/** The JSON shape of a campaign in every list. */
export function campaignSummary(c: CampaignRow, t: Totals = EMPTY_TOTALS, now = new Date()) {
  const goal = wei(c.goalWei);
  return {
    id: c.id,
    title: c.title,
    creator: c.creator,
    goalWei: goal.toString(),
    raisedWei: t.raisedWei.toString(),
    progressPct: progressPct(t.raisedWei, goal),
    goalReached: t.raisedWei >= goal,
    donors: t.donors,
    deadline: c.deadline,
    status: campaignStatus(c, t.raisedWei, goal, now),
  };
}

/** Net amount per donor (donated - refunded), biggest first. Used by the per-campaign and global leaderboards. */
export async function topDonors(db: Db, limit: number, campaignId?: number) {
  const where = campaignId === undefined ? {} : { campaignId };
  const [donated, refunded] = await Promise.all([
    db.donation.groupBy({ by: ["donor"], where, _sum: { amountWei: true }, _count: { _all: true } }),
    db.refund.groupBy({ by: ["donor"], where, _sum: { amountWei: true } }),
  ]);
  const back = new Map(refunded.map((r) => [r.donor, wei(r._sum.amountWei)]));
  return donated
    .map((d) => ({ donor: d.donor, donations: d._count._all, totalWei: wei(d._sum.amountWei) - (back.get(d.donor) ?? 0n) }))
    .filter((d) => d.totalWei > 0n)
    .sort((a, b) => (b.totalWei > a.totalWei ? 1 : b.totalWei < a.totalWei ? -1 : a.donor.localeCompare(b.donor)))
    .slice(0, limit)
    .map((d, i) => ({ rank: i + 1, donor: d.donor, donations: d.donations, totalWei: d.totalWei.toString() }));
}
