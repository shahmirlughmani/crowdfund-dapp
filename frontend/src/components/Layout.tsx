import { NavLink, Outlet } from "react-router";
import { useStats } from "../hooks/queries";
import { formatEth } from "../lib/format";
import { useWallet } from "../wallet/WalletProvider";
import { ConnectButton } from "./ConnectButton";

export function Layout() {
  const { account, error } = useWallet();
  const { data: stats } = useStats();
  return (
    <div className="app">
      <header>
        <NavLink to="/" className="brand">
          🤝 CampusFund
        </NavLink>
        <nav>
          <NavLink to="/" end>
            Campaigns
          </NavLink>
          <NavLink to="/new">Start a campaign</NavLink>
          <NavLink to="/leaderboard">Leaderboard</NavLink>
          {account && <NavLink to="/me">My activity</NavLink>}
        </nav>
        <ConnectButton />
      </header>
      {error && <p className="error banner">{error}</p>}
      <main>
        <Outlet />
      </main>
      <footer className="muted">
        {stats
          ? `${stats.campaigns} campaigns (${stats.activeCampaigns} active) · ${stats.donations} donations from ${stats.uniqueDonors} donors · ${formatEth(stats.totalDonatedWei)} donated · indexed to block ${stats.sync.lastConfirmedBlock}${stats.sync.lagBlocks !== null ? ` (${stats.sync.lagBlocks} behind head)` : ""}`
          : "connecting to backend…"}
      </footer>
    </div>
  );
}
