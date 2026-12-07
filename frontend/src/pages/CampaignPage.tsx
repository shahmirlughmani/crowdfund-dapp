import { parseEther } from "ethers";
import { useState, type FormEvent } from "react";
import { useParams } from "react-router";
import { short } from "../components/ConnectButton";
import { ProgressBar, StatusBadge } from "../components/StatusBadge";
import { TxStatus } from "../components/TxStatus";
import { EXPLORER } from "../config";
import { useAccount, useCampaign, useDonations } from "../hooks/queries";
import { useTransaction } from "../hooks/useTransaction";
import { appContract } from "../lib/contract";
import { deadlineText, formatEth, relativeTime } from "../lib/format";
import { useWallet } from "../wallet/WalletProvider";

const txLink = (hash: string, text = short(hash)) => (
  <a href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">
    {text}
  </a>
);

export function CampaignPage() {
  const id = Number(useParams().id);
  const { account, chainOk, getSigner } = useWallet();
  const { data: c, isPending, error } = useCampaign(id);
  const { data: donations } = useDonations(id);
  const { data: me } = useAccount(account);
  // One transaction state per action, so each button shows its own status
  const donateTx = useTransaction();
  const claimTx = useTransaction();
  const cancelTx = useTransaction();
  const refundTx = useTransaction();
  const [amount, setAmount] = useState("0.01");

  if (isPending) return <p className="muted">Loading…</p>;
  if (error || !c) return <p className="error">{error?.message ?? "Not found"}</p>;

  const isCreator = !!account && account === c.creator;
  const mine = me?.contributions.find((x) => x.campaignId === id);
  const ready = !!account && chainOk;
  const busy = (t: ReturnType<typeof useTransaction>) => t.state.kind === "wallet" || t.state.kind === "pending";
  const open = c.status === "active";
  const contract = async () => appContract(await getSigner());

  // ---- the four write actions (each one = one MetaMask transaction)
  async function donate(e: FormEvent) {
    e.preventDefault();
    let value: bigint;
    try {
      value = parseEther(amount.trim());
    } catch {
      donateTx.fail("Enter an amount like 0.01");
      return;
    }
    await donateTx.run(async () => (await contract()).getFunction("donate")(id, { value }));
  }
  const claim = () => claimTx.run(async () => (await contract()).getFunction("claim")(id));
  const cancel = () => {
    if (window.confirm("Cancel this campaign? Every donor will be able to take their ETH back.")) void cancelTx.run(async () => (await contract()).getFunction("cancelCampaign")(id));
  };
  const refund = () => refundTx.run(async () => (await contract()).getFunction("refund")(id));

  return (
    <section>
      <div className="row">
        <h1>
          #{c.id} {c.title}
        </h1>
        <StatusBadge status={c.status} />
      </div>
      {c.description && <p>{c.description}</p>}
      <p className="muted">
        by {short(c.creator)}
        {isCreator && " (you)"} · {deadlineText(c.status, c.deadline)} (deadline {new Date(c.deadline).toLocaleString()}) · created in{" "}
        {txLink(c.createdTx)}
        {c.claimedTx && <> · claimed in {txLink(c.claimedTx)}</>}
        {c.cancelledTx && <> · cancelled in {txLink(c.cancelledTx)}</>}
      </p>

      <div className="grid2">
        <div className="card">
          <p className="big">
            <b>{formatEth(c.raisedWei)}</b> <span className="muted">raised of {formatEth(c.goalWei)} goal</span>
          </p>
          <ProgressBar pct={c.progressPct} />
          <p className="muted">
            {c.progressPct}% · {c.donations} donation{c.donations === 1 ? "" : "s"} from {c.donors} donor{c.donors === 1 ? "" : "s"}
            {c.pendingDonations > 0 && ` · ${c.pendingDonations} awaiting confirmation`}
            {c.refundedWei !== "0" && ` · ${formatEth(c.refundedWei)} refunded`}
          </p>

          {open && (
            <form onSubmit={(e) => void donate(e)} className="inline">
              <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" aria-label="Amount in ETH" />
              <span className="muted">ETH</span>
              <button type="submit" disabled={!ready || busy(donateTx)}>
                Donate
              </button>
            </form>
          )}
          <TxStatus state={donateTx.state} />
          {open && !account && <p className="muted">Connect your wallet to donate.</p>}

          {isCreator && c.claimable && (
            <div className="action">
              <button className="ok-btn" disabled={!ready || busy(claimTx)} onClick={() => void claim()}>
                Claim {formatEth(c.raisedWei)}
              </button>
              <span className="muted"> Goal reached: take the money (closes the campaign).</span>
              <TxStatus state={claimTx.state} />
            </div>
          )}
          {isCreator && (c.status === "active" || c.status === "successful" || c.status === "failed") && (
            <div className="action">
              <button className="danger" disabled={!ready || busy(cancelTx)} onClick={cancel}>
                Cancel campaign
              </button>
              <TxStatus state={cancelTx.state} />
            </div>
          )}
          {mine && mine.balanceWei !== "0" && (
            <div className="action">
              <p className="muted">
                You gave {formatEth(mine.donatedWei)}
                {mine.refundedWei !== "0" && ` (${formatEth(mine.refundedWei)} already refunded)`}.
              </p>
              {c.refundsOpen && (
                <button disabled={!ready || busy(refundTx)} onClick={() => void refund()}>
                  Refund my {formatEth(mine.balanceWei)}
                </button>
              )}
              <TxStatus state={refundTx.state} />
            </div>
          )}
        </div>

        <div className="card">
          <h2>🏆 Top donors</h2>
          {c.topDonors.length === 0 && <p className="muted">No donations yet. Be the first!</p>}
          <ol className="leaders">
            {c.topDonors.map((d) => (
              <li key={d.donor}>
                <span>
                  {short(d.donor)}
                  {d.donor === account && " (you)"}
                </span>
                <b>{formatEth(d.totalWei)}</b>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="card">
        <h2>Latest donations</h2>
        {donations?.items.length === 0 && <p className="muted">None yet.</p>}
        {!!donations?.items.length && (
          <table>
            <thead>
              <tr>
                <th>Donor</th>
                <th>Amount</th>
                <th>When</th>
                <th>Block</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {donations.items.map((d) => (
                <tr key={`${d.txHash}`}>
                  <td>{short(d.donor)}</td>
                  <td>{formatEth(d.amountWei)}</td>
                  <td>{relativeTime(d.donatedAt)}</td>
                  <td>{txLink(d.txHash, String(d.blockNumber))}</td>
                  <td>{d.confirmed ? "✔ final" : "⏳ pending"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
