import { Link } from "react-router";
import { ProgressBar, StatusBadge } from "../components/StatusBadge";
import { TxStatus } from "../components/TxStatus";
import { useAccount } from "../hooks/queries";
import { useTransaction } from "../hooks/useTransaction";
import { appContract } from "../lib/contract";
import { formatEth } from "../lib/format";
import type { Contribution } from "../lib/types";
import { useWallet } from "../wallet/WalletProvider";

function RefundRow({ c }: { c: Contribution }) {
  const { chainOk, getSigner } = useWallet();
  const tx = useTransaction();
  const busy = tx.state.kind === "wallet" || tx.state.kind === "pending";
  return (
    <li className="card">
      <div className="row">
        <span>
          <Link to={`/campaigns/${c.campaignId}`}>
            #{c.campaignId} {c.title}
          </Link>{" "}
          <StatusBadge status={c.status} />
        </span>
        <span>
          gave <b>{formatEth(c.donatedWei)}</b>
          {c.refundedWei !== "0" && <span className="muted"> · refunded {formatEth(c.refundedWei)}</span>}
          {c.pending && <span className="muted"> · ⏳ pending</span>}
        </span>
      </div>
      {c.canRefund && (
        <button
          disabled={!chainOk || busy}
          onClick={() => void tx.run(async () => appContract(await getSigner()).getFunction("refund")(c.campaignId))}
        >
          Refund my {formatEth(c.balanceWei)}
        </button>
      )}
      <TxStatus state={tx.state} />
    </li>
  );
}

export function MyPage() {
  const { account } = useWallet();
  const { data, isPending, error } = useAccount(account);
  if (!account) return <p className="muted">Connect your wallet to see your campaigns and donations.</p>;
  if (isPending) return <p className="muted">Loading…</p>;
  if (error || !data) return <p className="error">{error?.message}</p>;
  return (
    <section>
      <h1>My activity</h1>
      <h2>Campaigns I started</h2>
      {data.created.length === 0 && (
        <p className="muted">
          None yet. <Link to="/new">Start a campaign</Link>.
        </p>
      )}
      <div className="cards">
        {data.created.map((c) => (
          <Link key={c.id} to={`/campaigns/${c.id}`} className="card campaign-card">
            <div className="row">
              <h3>
                #{c.id} {c.title}
              </h3>
              <StatusBadge status={c.status} />
            </div>
            <p className="muted">
              {formatEth(c.raisedWei)} of {formatEth(c.goalWei)}
              {c.goalReached && c.status !== "claimed" && c.status !== "cancelled" && " · ready to claim"}
            </p>
            <ProgressBar pct={c.progressPct} />
          </Link>
        ))}
      </div>

      <h2>Campaigns I donated to</h2>
      {data.contributions.length === 0 && <p className="muted">You haven't donated yet.</p>}
      <ul className="list">
        {data.contributions.map((c) => (
          <RefundRow key={c.campaignId} c={c} />
        ))}
      </ul>
    </section>
  );
}
