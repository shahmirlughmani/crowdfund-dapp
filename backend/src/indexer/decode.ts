import { contractInterface, type RawLog } from "../lib/chain.ts";

// uint256 amounts are kept as decimal strings (never Number(): wei does not fit in a JS number).
export type AppEvent =
  | {
      name: "CampaignCreated";
      args: { campaignId: number; creator: string; title: string; description: string; goal: string; deadline: number };
    }
  | { name: "Donated"; args: { campaignId: number; donor: string; amount: string } }
  | { name: "FundsClaimed"; args: { campaignId: number; creator: string; amount: string } }
  | { name: "Refunded"; args: { campaignId: number; donor: string; amount: string } }
  | { name: "CampaignCancelled"; args: { campaignId: number } };

export type DecodedLog = AppEvent & {
  id: string; // `${txHash}:${logIndex}`
  blockNumber: number;
  blockHash: string;
  blockTimestamp: number;
  txHash: string;
  logIndex: number;
};

/** Decode one of OUR five events; returns null for anything else. */
export function decodeLog(log: RawLog, blockTimestamp: number): DecodedLog | null {
  let parsed;
  try {
    parsed = contractInterface.parseLog({ topics: log.topics, data: log.data });
  } catch {
    return null;
  }
  if (!parsed) return null;

  const base = {
    id: `${log.transactionHash.toLowerCase()}:${log.logIndex}`,
    blockNumber: log.blockNumber,
    blockHash: log.blockHash.toLowerCase(),
    blockTimestamp,
    txHash: log.transactionHash.toLowerCase(),
    logIndex: log.logIndex,
  };
  const a = parsed.args;
  switch (parsed.name) {
    case "CampaignCreated":
      return {
        ...base,
        name: "CampaignCreated",
        args: {
          campaignId: Number(a.campaignId),
          creator: String(a.creator).toLowerCase(),
          title: String(a.title),
          description: String(a.description),
          goal: a.goal.toString(),
          deadline: Number(a.deadline),
        },
      };
    case "Donated":
      return { ...base, name: "Donated", args: { campaignId: Number(a.campaignId), donor: String(a.donor).toLowerCase(), amount: a.amount.toString() } };
    case "FundsClaimed":
      return { ...base, name: "FundsClaimed", args: { campaignId: Number(a.campaignId), creator: String(a.creator).toLowerCase(), amount: a.amount.toString() } };
    case "Refunded":
      return { ...base, name: "Refunded", args: { campaignId: Number(a.campaignId), donor: String(a.donor).toLowerCase(), amount: a.amount.toString() } };
    case "CampaignCancelled":
      return { ...base, name: "CampaignCancelled", args: { campaignId: Number(a.campaignId) } };
    default:
      return null;
  }
}
