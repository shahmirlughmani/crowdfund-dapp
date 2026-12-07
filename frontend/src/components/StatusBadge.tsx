import type { CampaignStatus } from "../lib/types";

const LABEL: Record<CampaignStatus, string> = {
  active: "active",
  successful: "goal met",
  failed: "failed · refunds open",
  claimed: "claimed",
  cancelled: "cancelled · refunds open",
};

export function StatusBadge({ status }: { status: CampaignStatus }) {
  return <span className={`badge badge-${status}`}>{LABEL[status]}</span>;
}

/** The stretch-feature progress bar: raised / goal, green once the goal is reached. */
export function ProgressBar({ pct }: { pct: number }) {
  return (
    <div className="bar" role="progressbar" aria-valuenow={Math.min(pct, 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className={pct >= 100 ? "done" : ""} style={{ width: `${Math.min(pct, 100)}%` }} />
    </div>
  );
}
