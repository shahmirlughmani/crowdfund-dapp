import { Contract, Interface, type Signer } from "ethers";
import { CONTRACT_ABI, CONTRACT_ADDRESS } from "../generated/contract";

export const contractInterface = new Interface(CONTRACT_ABI);
export const isContractConfigured = !/^0x0{40}$/.test(CONTRACT_ADDRESS);

export function appContract(signer: Signer) {
  return new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
}

const FRIENDLY: Record<string, string> = {
  InvalidTitle: "Title must be 1–80 characters.",
  InvalidDescription: "Description must be at most 500 characters.",
  InvalidGoal: "The goal must be more than 0 ETH.",
  InvalidDeadline: "The deadline must be between 1 minute and 90 days from now.",
  CampaignNotFound: "This campaign does not exist.",
  NotCreator: "Only the campaign's creator can do this.",
  ZeroDonation: "Enter an amount greater than 0.",
  CampaignEnded: "This campaign's deadline has passed, so it no longer accepts donations.",
  CampaignClosed: "This campaign is closed (already claimed or cancelled).",
  GoalNotReached: "The goal has not been reached yet, so the money cannot be claimed.",
  RefundNotAvailable: "Refunds open only if the campaign is cancelled, or its deadline passes without reaching the goal.",
  NothingToRefund: "You have nothing to refund in this campaign.",
  TransferFailed: "The ETH transfer failed.",
  ReentrancyGuardReentrantCall: "Re-entrant call blocked.",
};

/** Turn wallet / RPC / contract errors into a sentence a user understands. */
export function explainError(err: unknown): string {
  const e = err as { code?: string | number; data?: string; info?: { error?: { data?: string; code?: number } }; shortMessage?: string; message?: string };
  if (e.code === "ACTION_REJECTED" || e.code === 4001 || e.info?.error?.code === 4001) return "You rejected the request in your wallet.";
  if (e.code === "INSUFFICIENT_FUNDS") return "Not enough ETH for this amount plus gas. Get SepoliaETH from a faucet.";
  const data = e.data ?? e.info?.error?.data;
  if (typeof data === "string" && data.startsWith("0x") && data.length >= 10) {
    try {
      const parsed = contractInterface.parseError(data);
      if (parsed) return FRIENDLY[parsed.name] ?? `Contract rejected the transaction: ${parsed.name}`;
    } catch {
      /* not one of our errors */
    }
  }
  return e.shortMessage ?? e.message ?? "Something went wrong.";
}
