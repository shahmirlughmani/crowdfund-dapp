import { useState } from "react";
import { Link } from "react-router";
import { short } from "../components/ConnectButton";
import { ProgressBar, StatusBadge } from "../components/StatusBadge";
import { useCampaigns } from "../hooks/queries";
import { deadlineText, formatEth } from "../lib/format";
import type { CampaignStatus } from "../lib/types";

const FILTERS: (CampaignStatus | undefined)[] = [undefined, "active", "successful", "failed", "claimed", "cancelled"];

export function CampaignsPage() {
  const [status, setStatus] = useState<CampaignStatus>();
  const { data, isPending, error } = useCampaigns(status);

  return (
    <section>
      <div className="row">
        <h1>Campaigns</h1>
        <div className="filters">
          {FILTERS.map((f) => (
            <button key={f ?? "all"} className={f === status ? "chip active" : "chip"} onClick={() => setStatus(f)}>
              {f ?? "all"}
            </button>
          ))}
        </div>
      </div>
      {isPending && <p className="muted">Loading…</p>}
      {error && <p className="error">{error.message}</p>}
      {data?.items.length === 0 && (
        <p className="muted">
          No campaigns here yet. <Link to="/new">Start one</Link>.
        </p>
      )}
      <div className="cards">
        {data?.items.map((c) => (
          <Link key={c.id} to={`/campaigns/${c.id}`} className="card campaign-card">
            <div className="row">
              <h3>
                #{c.id} {c.title}
              </h3>
              <StatusBadge status={c.status} />
            </div>
            <p className="amount">
              <b>{formatEth(c.raisedWei)}</b> <span className="muted">of {formatEth(c.goalWei)} · {Math.floor(c.progressPct)}%</span>
            </p>
            <ProgressBar pct={c.progressPct} />
            <p className="muted">
              {c.donors} donor{c.donors === 1 ? "" : "s"} · by {short(c.creator)} · {deadlineText(c.status, c.deadline)}
            </p>
          </Link>
        ))}
      </div>
    </section>
  );
}
