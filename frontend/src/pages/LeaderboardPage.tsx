import { Link } from "react-router";
import { short } from "../components/ConnectButton";
import { ProgressBar, StatusBadge } from "../components/StatusBadge";
import { useLeaderboard } from "../hooks/queries";
import { formatEth } from "../lib/format";
import { useWallet } from "../wallet/WalletProvider";

export function LeaderboardPage() {
  const { account } = useWallet();
  const { data, isPending, error } = useLeaderboard();
  if (isPending) return <p className="muted">Loading…</p>;
  if (error || !data) return <p className="error">{error?.message}</p>;
  return (
    <section>
      <h1>Leaderboard</h1>
      <div className="grid2">
        <div className="card">
          <h2>🏆 Top donors (all campaigns)</h2>
          {data.topDonors.length === 0 && <p className="muted">No donations yet.</p>}
          <ol className="leaders">
            {data.topDonors.map((d) => (
              <li key={d.donor}>
                <span>
                  {short(d.donor)}
                  {d.donor === account && " (you)"} <span className="muted">· {d.donations} donation{d.donations === 1 ? "" : "s"}</span>
                </span>
                <b>{formatEth(d.totalWei)}</b>
              </li>
            ))}
          </ol>
          <p className="muted">Net amount: donations minus refunds.</p>
        </div>
        <div className="card">
          <h2>📈 Best-funded campaigns</h2>
          {data.topCampaigns.map((c) => (
            <Link key={c.id} to={`/campaigns/${c.id}`} className="leader-campaign">
              <div className="row">
                <span>
                  #{c.id} {c.title}
                </span>
                <StatusBadge status={c.status} />
              </div>
              <ProgressBar pct={c.progressPct} />
              <p className="muted">
                {formatEth(c.raisedWei)} of {formatEth(c.goalWei)} · {c.progressPct}%
              </p>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
