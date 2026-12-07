import { Router } from "express";
import { isAddress } from "ethers";
import { z } from "zod";
import type { Db } from "../lib/db.ts";
import { campaignStatus, campaignSummary, EMPTY_TOTALS, loadTotals, progressPct, STATUSES, topDonors, wei } from "./dto.ts";

const address = z.string().refine((a) => isAddress(a), "invalid address").transform((a) => a.toLowerCase());
const listQuery = z.object({
  status: z.enum(STATUSES).optional(),
  creator: address.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
const idParam = z.object({ id: z.coerce.number().int().positive() });
const pageQuery = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25) });
const limitQuery = z.object({ limit: z.coerce.number().int().min(1).max(50).default(5) });

export function campaignsRouter(db: Db) {
  const r = Router();

  // GET /api/campaigns?status=active&creator=0x..&page=1&pageSize=20   (filter endpoint)
  r.get("/", async (req, res) => {
    const q = listQuery.parse(req.query);
    const now = new Date();
    // Status depends on money raised (an aggregate), so we compute it in code. Fine for a small app; a big one would cache it.
    const rows = await db.campaign.findMany({ where: q.creator ? { creator: q.creator } : {}, orderBy: { id: "desc" } });
    const totals = await loadTotals(db, rows.map((c) => c.id));
    const all = rows.map((c) => campaignSummary(c, totals.get(c.id), now));
    const filtered = q.status ? all.filter((c) => c.status === q.status) : all;
    res.json({
      page: q.page,
      pageSize: q.pageSize,
      total: filtered.length,
      items: filtered.slice((q.page - 1) * q.pageSize, q.page * q.pageSize),
    });
  });

  // GET /api/campaigns/:id  -> details, progress, top donors   (detail endpoint)
  r.get("/:id", async (req, res) => {
    const { id } = idParam.parse(req.params);
    const c = await db.campaign.findUnique({
      where: { id },
      include: { createdEvent: true, claimedEvent: true, cancelledEvent: true },
    });
    if (!c) {
      res.status(404).json({ error: `campaign ${id} not found` });
      return;
    }
    const [totals, pending, donors] = await Promise.all([
      loadTotals(db, [id]),
      db.donation.count({ where: { campaignId: id, event: { confirmed: false } } }),
      topDonors(db, 5, id),
    ]);
    const t = totals.get(id) ?? EMPTY_TOTALS;
    const goal = wei(c.goalWei);
    const status = campaignStatus(c, t.raisedWei, goal);
    res.json({
      id: c.id,
      title: c.title,
      description: c.description,
      creator: c.creator,
      goalWei: goal.toString(),
      raisedWei: t.raisedWei.toString(),
      donatedWei: t.donatedWei.toString(),
      refundedWei: t.refundedWei.toString(),
      progressPct: progressPct(t.raisedWei, goal),
      goalReached: t.raisedWei >= goal,
      deadline: c.deadline,
      status,
      claimable: t.raisedWei >= goal && !c.claimedEventId && !c.cancelledEventId, // by the creator
      refundsOpen: status === "failed" || status === "cancelled",
      donations: t.donations,
      donors: t.donors,
      pendingDonations: pending, // seen via webhook, not yet final (CONFIRMATIONS)
      topDonors: donors,
      createdTx: c.createdEvent.txHash,
      claimedTx: c.claimedEvent?.txHash ?? null,
      cancelledTx: c.cancelledEvent?.txHash ?? null,
    });
  });

  // GET /api/campaigns/:id/donations?page=1
  r.get("/:id/donations", async (req, res) => {
    const { id } = idParam.parse(req.params);
    const q = pageQuery.parse(req.query);
    const [total, rows] = await Promise.all([
      db.donation.count({ where: { campaignId: id } }),
      db.donation.findMany({
        where: { campaignId: id },
        orderBy: [{ blockNumber: "desc" }, { id: "desc" }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { event: { select: { confirmed: true } } },
      }),
    ]);
    res.json({
      page: q.page,
      pageSize: q.pageSize,
      total,
      items: rows.map((d) => ({
        donor: d.donor,
        amountWei: wei(d.amountWei).toString(),
        txHash: d.txHash,
        blockNumber: d.blockNumber,
        donatedAt: d.donatedAt,
        confirmed: d.event.confirmed,
      })),
    });
  });

  // GET /api/campaigns/:id/top-donors?limit=10   (stats endpoint, stretch feature)
  r.get("/:id/top-donors", async (req, res) => {
    const { id } = idParam.parse(req.params);
    const { limit } = limitQuery.parse(req.query);
    if (!(await db.campaign.findUnique({ where: { id } }))) {
      res.status(404).json({ error: `campaign ${id} not found` });
      return;
    }
    res.json(await topDonors(db, limit, id));
  });

  return r;
}

export function leaderboardRouter(db: Db) {
  const r = Router();

  // GET /api/leaderboard?limit=10 -> top donors across all campaigns + best-funded campaigns
  r.get("/", async (req, res) => {
    const { limit } = limitQuery.parse(req.query);
    const [donors, campaigns] = await Promise.all([topDonors(db, limit), db.campaign.findMany()]);
    const totals = await loadTotals(db);
    const now = new Date();
    const top = campaigns
      .map((c) => campaignSummary(c, totals.get(c.id), now))
      .sort((a, b) => b.progressPct - a.progressPct || a.id - b.id)
      .slice(0, limit);
    res.json({ topDonors: donors, topCampaigns: top });
  });

  return r;
}
