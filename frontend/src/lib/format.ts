import { formatEther } from "ethers";

/** "1234500000000000000" (wei) -> "1.2345 ETH" (max 4 decimals, no trailing zeros). */
export function formatEth(weiStr: string, digits = 4): string {
  const wei = BigInt(weiStr);
  const [whole, frac = ""] = formatEther(wei).split(".");
  const f = frac.slice(0, digits).replace(/0+$/, "");
  const shown = f ? `${whole}.${f}` : whole;
  if (shown === "0" && wei > 0n) return `<0.${"0".repeat(digits - 1)}1 ETH`;
  return `${shown} ETH`;
}

/** "ends in 3 h" (open) · "closed early" (claimed/cancelled before the deadline) · "ended 2 days ago" */
export function deadlineText(status: string, deadline: string, now = Date.now()): string {
  if (status === "active") return `ends ${relativeTime(deadline, now)}`;
  if (new Date(deadline).getTime() > now) return "closed before its deadline";
  return `ended ${relativeTime(deadline, now)}`;
}

/** "in 3 h 5 min" / "2 days ago" */
export function relativeTime(iso: string, now = Date.now()): string {
  const diff = new Date(iso).getTime() - now;
  const abs = Math.abs(diff) / 1000;
  const text =
    abs < 60 ? `${Math.round(abs)} s`
    : abs < 3600 ? `${Math.round(abs / 60)} min`
    : abs < 86400 * 2 ? `${Math.floor(abs / 3600)} h ${Math.floor((abs % 3600) / 60)} min`
    : `${Math.round(abs / 86400)} days`;
  return diff >= 0 ? `in ${text}` : `${text} ago`;
}
