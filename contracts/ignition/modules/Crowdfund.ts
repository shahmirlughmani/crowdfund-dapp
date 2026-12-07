import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

// Deploys Crowdfund. No constructor arguments and no admin: every campaign has its own creator.
export default buildModule("CrowdfundModule", (m) => {
  const crowdfund = m.contract("Crowdfund");
  return { crowdfund };
});
