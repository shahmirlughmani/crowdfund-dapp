// Server state via TanStack Query: caching, background refetch, polling while donations are pending.
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { CampaignStatus } from "../lib/types";

export const keys = {
  campaigns: (status?: CampaignStatus) => ["campaigns", status ?? "all"] as const,
  campaign: (id: number) => ["campaign", id] as const,
  donations: (id: number) => ["donations", id] as const,
  leaderboard: ["leaderboard"] as const,
  account: (address?: string) => ["account", address] as const,
  stats: ["stats"] as const,
};

export const useCampaigns = (status?: CampaignStatus) =>
  useQuery({ queryKey: keys.campaigns(status), queryFn: ({ signal }) => api.campaigns(status, 1, signal), refetchInterval: 15_000 });

export const useCampaign = (id: number) =>
  useQuery({
    queryKey: keys.campaign(id),
    queryFn: ({ signal }) => api.campaign(id, signal),
    // Poll faster while some donations are unconfirmed or the campaign is live
    refetchInterval: (q) => (q.state.data?.pendingDonations || q.state.data?.status === "active" ? 5_000 : 30_000),
  });

export const useDonations = (id: number) =>
  useQuery({ queryKey: keys.donations(id), queryFn: ({ signal }) => api.donations(id, 1, signal), refetchInterval: 10_000 });

export const useLeaderboard = () => useQuery({ queryKey: keys.leaderboard, queryFn: ({ signal }) => api.leaderboard(signal), refetchInterval: 30_000 });

export const useAccount = (address?: string) =>
  useQuery({ queryKey: keys.account(address), queryFn: ({ signal }) => api.account(address!, signal), enabled: !!address, refetchInterval: 10_000 });

export const useStats = () => useQuery({ queryKey: keys.stats, queryFn: ({ signal }) => api.stats(signal), refetchInterval: 15_000 });
