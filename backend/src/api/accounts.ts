import { Router } from "express";
import { isAddress } from "ethers";
import { z } from "zod";
import type { Db } from "../lib/db.ts";
import { campaignStatus, campaignSummary, loadTotals, wei } from "./dto.ts";

const address = z.string().refine((a) => isAddress(a), "invalid address").transform((a) => a.toLowerCase());

export function accountsRouter(db: Db) {
  const r = Router();

  // GET /api/accounts/:address -> campaigns I created + campaigns I donated to (with what I can still refund)
  r.get("/:address", async (req, res) => {
    const addr = address.parse(req.params.address);
    const [created, donations, refunds] = await Promise.all([
      db.campaign.findMany({ where: { creator: addr }, orderBy: { id: "desc" } }),
      db.donation.findMany({ where: { donor: addr }, include: { event: { select: { confirmed: true } } } }),
      db.refund.findMany({ where: { donor: addr } }),
    ]);

    // My net contribution per campaign = what I gave - what I already took back
    const mine = new Map<number, { donatedWei: bigint; refundedWei: bigint; pending: boolean }>();
    for (const d of donations) {
      const m = mine.get(d.campaignId) ?? { donatedWei: 0n, refundedWei: 0n, pending: false };
      m.donatedWei += wei(d.amountWei);
      m.pending ||= !d.event.confirmed;
      mine.set(d.campaignId, m);
    }
    for (const rf of refunds) {
      const m = mine.get(rf.campaignId);
      if (m) m.refundedWei += wei(rf.amountWei);
    }

    const ids = [...new Set([...created.map((c) => c.id), ...mine.keys()])];
    const [totals, supported] = await Promise.all([loadTotals(db, ids), db.campaign.findMany({ where: { id: { in: [...mine.keys()] } } })]);
    const now = new Date();

    res.json({
      address: addr,
      created: created.map((c) => campaignSummary(c, totals.get(c.id), now)),
      contributions: supported
        .map((c) => {
          const m = mine.get(c.id)!;
          const raised = totals.get(c.id)?.raisedWei ?? 0n;
          const status = campaignStatus(c, raised, wei(c.goalWei), now);
          const balance = m.donatedWei - m.refundedWei;
          return {
            campaignId: c.id,
            title: c.title,
            status,
            donatedWei: m.donatedWei.toString(),
            refundedWei: m.refundedWei.toString(),
            balanceWei: balance.toString(),
            canRefund: balance > 0n && (status === "failed" || status === "cancelled"),
            pending: m.pending,
          };
        })
        .sort((a, b) => b.campaignId - a.campaignId),
    });
  });

  return r;
}
