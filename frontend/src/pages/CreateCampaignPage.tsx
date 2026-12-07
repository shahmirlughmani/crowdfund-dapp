import { parseEther, type ContractTransactionResponse } from "ethers";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { TxStatus } from "../components/TxStatus";
import { useTransaction } from "../hooks/useTransaction";
import { appContract, contractInterface } from "../lib/contract";
import { useWallet } from "../wallet/WalletProvider";

const DURATIONS = [
  { label: "5 minutes (demo)", minutes: 5 },
  { label: "1 hour", minutes: 60 },
  { label: "1 day", minutes: 60 * 24 },
  { label: "7 days", minutes: 60 * 24 * 7 },
  { label: "30 days", minutes: 60 * 24 * 30 },
];

export function CreateCampaignPage() {
  const { account, chainOk, getSigner } = useWallet();
  const tx = useTransaction();
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [goal, setGoal] = useState("0.05");
  const [minutes, setMinutes] = useState(60 * 24);

  async function submit(e: FormEvent) {
    e.preventDefault();
    let goalWei: bigint;
    try {
      goalWei = parseEther(goal.trim());
    } catch {
      tx.fail("Enter the goal in ETH, e.g. 0.05");
      return;
    }
    const deadline = Math.floor(Date.now() / 1000) + minutes * 60;
    let newId: number | undefined;
    const ok = await tx.run(async () => {
      const sent: ContractTransactionResponse = await appContract(await getSigner()).getFunction("createCampaign")(title.trim(), description.trim(), goalWei, deadline);
      // Read the new campaign id from the CampaignCreated event once mined, to jump to its page
      void sent.wait().then((receipt) => {
        for (const log of receipt?.logs ?? []) {
          const parsed = contractInterface.parseLog(log);
          if (parsed?.name === "CampaignCreated") newId = Number(parsed.args.campaignId);
        }
      });
      return sent;
    });
    if (ok) setTimeout(() => navigate(newId ? `/campaigns/${newId}` : "/"), 2500); // give the backend a moment to index it
  }

  return (
    <section className="card narrow">
      <h1>Start a campaign</h1>
      <p className="muted">
        All-or-nothing: if the goal is reached you can claim the ETH; if not, every donor can take their money back after the deadline.
      </p>
      <form onSubmit={(e) => void submit(e)}>
        <label>
          Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} required placeholder="Library books for the CS lab" />
        </label>
        <label>
          Description (optional)
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} maxLength={500} />
        </label>
        <label>
          Goal (ETH)
          <input value={goal} onChange={(e) => setGoal(e.target.value)} inputMode="decimal" required />
        </label>
        <label>
          Duration
          <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            {DURATIONS.map((d) => (
              <option key={d.minutes} value={d.minutes}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={!account || !chainOk || tx.state.kind === "wallet" || tx.state.kind === "pending"}>
          Create campaign (sends a transaction)
        </button>
        {!account && <p className="muted">Connect your wallet first.</p>}
      </form>
      <TxStatus state={tx.state} />
    </section>
  );
}
