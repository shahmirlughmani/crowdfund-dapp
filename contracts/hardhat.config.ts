import hardhatToolboxMochaEthersPlugin from "@nomicfoundation/hardhat-toolbox-mocha-ethers";
import { configVariable, defineConfig } from "hardhat/config";

export default defineConfig({
  plugins: [hardhatToolboxMochaEthersPlugin],
  solidity: {
    version: "0.8.28",
    settings: { optimizer: { enabled: true, runs: 200 } },
  },
  networks: {
    sepolia: {
      type: "http",
      chainType: "l1",
      // Your Alchemy URL: npx hardhat keystore set SEPOLIA_RPC_URL  (https://eth-sepolia.g.alchemy.com/v2/<KEY>)
      url: configVariable("SEPOLIA_RPC_URL"),
      // Your PRACTICE wallet key: npx hardhat keystore set SEPOLIA_PRIVATE_KEY
      accounts: [configVariable("SEPOLIA_PRIVATE_KEY")],
    },
  },
  // Bonus: verified source on Etherscan. Free key at etherscan.io/myapikey -> npx hardhat keystore set ETHERSCAN_API_KEY
  //        then (from contracts/): npx hardhat verify --network sepolia <CONTRACT_ADDRESS>
  verify: {
    etherscan: { apiKey: configVariable("ETHERSCAN_API_KEY") },
  },
});
