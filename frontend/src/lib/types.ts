// Types of the backend API responses (keep in sync with backend/src/api). Wei amounts are decimal strings.
export type CampaignStatus = "active" | "successful" | "failed" | "claimed" | "cancelled";

export interface Page<T> {
  page: number;
  pageSize: number;
  total: number;
  items: T[];
}

export interface CampaignSummary {
  id: number;
  title: string;
  creator: string;
  goalWei: string;
  raisedWei: string;
  progressPct: number;
  goalReached: boolean;
  donors: number;
  deadline: string;
  status: CampaignStatus;
}

export interface TopDonor {
  rank: number;
  donor: string;
  donations: number;
  totalWei: string;
}

export interface CampaignDetail extends CampaignSummary {
  description: string;
  donatedWei: string;
  refundedWei: string;
  claimable: boolean;
  refundsOpen: boolean;
  donations: number;
  pendingDonations: number;
  topDonors: TopDonor[];
  createdTx: string;
  claimedTx: string | null;
  cancelledTx: string | null;
}

export interface DonationItem {
  donor: string;
  amountWei: string;
  txHash: string;
  blockNumber: number;
  donatedAt: string;
  confirmed: boolean;
}

export interface Contribution {
  campaignId: number;
  title: string;
  status: CampaignStatus;
  donatedWei: string;
  refundedWei: string;
  balanceWei: string;
  canRefund: boolean;
  pending: boolean;
}

export interface Account {
  address: string;
  created: CampaignSummary[];
  contributions: Contribution[];
}

export interface Leaderboard {
  topDonors: TopDonor[];
  topCampaigns: CampaignSummary[];
}

export interface Stats {
  campaigns: number;
  activeCampaigns: number;
  donations: number;
  uniqueDonors: number;
  totalDonatedWei: string;
  totalRefundedWei: string;
  sync: { lastConfirmedBlock: number; chainHead: number | null; lagBlocks: number | null; webhookEnabled: boolean };
}
