// Typed client for the Express backend. The frontend never reads the chain for data - the backend is the read layer.
import { API_URL } from "../config";
import type { Account, CampaignDetail, CampaignStatus, CampaignSummary, DonationItem, Leaderboard, Page, Stats } from "./types";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { signal, headers: { accept: "application/json" } });
  } catch {
    throw new ApiError(0, "Cannot reach the backend. Is it running?");
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(res.status, body.error ?? `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  campaigns: (status?: CampaignStatus, page = 1, signal?: AbortSignal) =>
    get<Page<CampaignSummary>>(`/api/campaigns?page=${page}${status ? `&status=${status}` : ""}`, signal),
  campaign: (id: number, signal?: AbortSignal) => get<CampaignDetail>(`/api/campaigns/${id}`, signal),
  donations: (id: number, page = 1, signal?: AbortSignal) => get<Page<DonationItem>>(`/api/campaigns/${id}/donations?page=${page}`, signal),
  leaderboard: (signal?: AbortSignal) => get<Leaderboard>("/api/leaderboard?limit=10", signal),
  account: (address: string, signal?: AbortSignal) => get<Account>(`/api/accounts/${address}`, signal),
  stats: (signal?: AbortSignal) => get<Stats>("/api/stats", signal),
};
