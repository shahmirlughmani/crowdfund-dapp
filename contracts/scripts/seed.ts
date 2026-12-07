// Creates a campaign from the command line (creator = the deployer wallet).
//   npm run seed:local        -> on the local chain: 3 demo campaigns + donations from test accounts #1 and #2
//   npm run campaign:sepolia  -> on Sepolia: ONE campaign from your deployer wallet (no donations, to save test ETH)
// Custom values via environment variables (Sepolia):
//   bash:        TITLE="Lab books" GOAL=0.01 MINUTES=30 npm run campaign:sepolia
//   PowerShell:  $env:TITLE="Lab books"; $env:GOAL="0.01"; $env:MINUTES="30"; npm run campaign:sepolia
import { readFileSync } from "node:fs";
import path from "node:path";
import { network } from "hardhat";
import { CONTRACT_NAME, IGNITION_MODULE } from "./dapp.config.js";

const { ethers, networkName } = await network.create();
const { chainId } = await ethers.provider.getNetwork();
const deployed = JSON.parse(
  readFileSync(path.resolve(import.meta.dirname, `../ignition/deployments/chain-${chainId}/deployed_addresses.json`), "utf8"),
);
const fund = await ethers.getContractAt(CONTRACT_NAME, deployed[`${IGNITION_MODULE}#${CONTRACT_NAME}`]);
const now = async () => (await ethers.provider.getBlock("latest"))!.timestamp;

async function create(title: string, description: string, goalEth: string, minutes: number) {
  const tx = await fund.createCampaign(title, description, ethers.parseEther(goalEth), (await now()) + Math.round(minutes * 60));
  const receipt = await tx.wait();
  const log = receipt!.logs.map((l) => fund.interface.parseLog(l)).find((p) => p?.name === "CampaignCreated");
  const id = log?.args.campaignId as bigint;
  console.log(`✔ campaign #${id} "${title}" (goal ${goalEth} ETH, ${minutes} min)  tx ${tx.hash}`);
  return id;
}

if (networkName === "localhost") {
  const [, ali, sara] = await ethers.getSigners();
  const books = await create("Library books for the CS lab", "20 algorithms & systems books for the FAST CS lab shelf.", "2", 60 * 24 * 3);
  const robots = await create("Robotics society kit", "Arduino boards, sensors and servos for the robotics society.", "1", 60 * 24);
  await create("Charity iftar drive", "Food packs for 100 families. Short demo campaign that ends in 5 minutes.", "5", 5);
  await (await fund.connect(ali).donate(books, { value: ethers.parseEther("0.8") })).wait();
  await (await fund.connect(sara).donate(books, { value: ethers.parseEther("0.5") })).wait();
  await (await fund.connect(ali).donate(robots, { value: ethers.parseEther("1.1") })).wait(); // goal reached
  console.log("✔ donations from test accounts #1 and #2");
} else {
  await create(
    process.env.TITLE ?? "Library books for the CS lab",
    process.env.DESCRIPTION ?? "20 algorithms & systems books for the FAST CS lab shelf.",
    process.env.GOAL ?? "0.01",
    Number(process.env.MINUTES ?? 60 * 24),
  );
}
