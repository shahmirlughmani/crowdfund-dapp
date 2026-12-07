// TypeScript tests: how the backend/frontend experience the contract (events, custom errors, ETH movements).
import { expect } from "chai";
import { network } from "hardhat";

const { ethers, networkHelpers } = await network.create();
const { time, loadFixture } = networkHelpers;

const ONE_DAY = 24 * 60 * 60;
const eth = (v: string) => ethers.parseEther(v);

describe("Crowdfund", function () {
  // One campaign (#1): goal 1 ETH, ends in 1 day, created by `creator`.
  async function deployFixture() {
    const [creator, ali, sara, mallory] = await ethers.getSigners();
    const fund = await ethers.deployContract("Crowdfund");
    const deadline = (await time.latest()) + ONE_DAY;
    await fund.connect(creator).createCampaign("Library books for the CS lab", "Buy 20 algorithm books", eth("1"), deadline);
    return { fund, creator, ali, sara, mallory, deadline };
  }

  // ---------------------------------------------------------------- create
  describe("createCampaign", function () {
    it("emits CampaignCreated with everything the indexer needs", async function () {
      const { fund, ali } = await loadFixture(deployFixture);
      const deadline = (await time.latest()) + 3600;
      await expect(fund.connect(ali).createCampaign("Robotics kit", "Arduino + sensors", eth("0.5"), deadline))
        .to.emit(fund, "CampaignCreated")
        .withArgs(2n, ali.address, "Robotics kit", "Arduino + sensors", eth("0.5"), BigInt(deadline));
    });

    it("stores the campaign and numbers ids from 1", async function () {
      const { fund, creator, deadline } = await loadFixture(deployFixture);
      expect(await fund.campaignCount()).to.equal(1n);
      const c = await fund.getCampaign(1);
      expect(c.creator).to.equal(creator.address);
      expect(c.title).to.equal("Library books for the CS lab");
      expect(c.goal).to.equal(eth("1"));
      expect(c.deadline).to.equal(BigInt(deadline));
      expect(c.raised).to.equal(0n);
    });

    it("rejects an empty or too-long title", async function () {
      const { fund } = await loadFixture(deployFixture);
      const deadline = (await time.latest()) + 3600;
      await expect(fund.createCampaign("", "", eth("1"), deadline)).to.be.revertedWithCustomError(fund, "InvalidTitle");
      await expect(fund.createCampaign("x".repeat(81), "", eth("1"), deadline)).to.be.revertedWithCustomError(fund, "InvalidTitle");
    });

    it("rejects a description longer than 500 characters", async function () {
      const { fund } = await loadFixture(deployFixture);
      const deadline = (await time.latest()) + 3600;
      await expect(fund.createCampaign("Ok", "d".repeat(501), eth("1"), deadline)).to.be.revertedWithCustomError(fund, "InvalidDescription");
    });

    it("rejects a goal of zero", async function () {
      const { fund } = await loadFixture(deployFixture);
      const deadline = (await time.latest()) + 3600;
      await expect(fund.createCampaign("Zero", "", 0n, deadline)).to.be.revertedWithCustomError(fund, "InvalidGoal");
    });

    it("rejects deadlines in the past, too soon, or more than 90 days away", async function () {
      const { fund } = await loadFixture(deployFixture);
      const now = await time.latest();
      await expect(fund.createCampaign("Past", "", eth("1"), now - 1)).to.be.revertedWithCustomError(fund, "InvalidDeadline");
      await expect(fund.createCampaign("Soon", "", eth("1"), now + 10)).to.be.revertedWithCustomError(fund, "InvalidDeadline");
      await expect(fund.createCampaign("Far", "", eth("1"), now + 91 * ONE_DAY)).to.be.revertedWithCustomError(fund, "InvalidDeadline");
    });
  });

  // ---------------------------------------------------------------- donate
  describe("donate", function () {
    it("records the donation, emits Donated and holds the ETH", async function () {
      const { fund, ali, sara } = await loadFixture(deployFixture);
      await expect(fund.connect(ali).donate(1, { value: eth("0.3") }))
        .to.emit(fund, "Donated")
        .withArgs(1n, ali.address, eth("0.3"));
      await fund.connect(ali).donate(1, { value: eth("0.2") });
      await fund.connect(sara).donate(1, { value: eth("0.1") });
      expect(await fund.contributions(1, ali.address)).to.equal(eth("0.5"));
      expect((await fund.getCampaign(1)).raised).to.equal(eth("0.6"));
      expect(await ethers.provider.getBalance(await fund.getAddress())).to.equal(eth("0.6"));
    });

    it("rejects a donation of zero", async function () {
      const { fund, ali } = await loadFixture(deployFixture);
      await expect(fund.connect(ali).donate(1, { value: 0n })).to.be.revertedWithCustomError(fund, "ZeroDonation");
    });

    it("rejects donations after the deadline", async function () {
      const { fund, ali, deadline } = await loadFixture(deployFixture);
      await time.increaseTo(deadline);
      await expect(fund.connect(ali).donate(1, { value: eth("0.1") }))
        .to.be.revertedWithCustomError(fund, "CampaignEnded")
        .withArgs(1n);
    });

    it("rejects donations to a campaign that does not exist", async function () {
      const { fund, ali } = await loadFixture(deployFixture);
      await expect(fund.connect(ali).donate(99, { value: eth("0.1") }))
        .to.be.revertedWithCustomError(fund, "CampaignNotFound")
        .withArgs(99n);
    });
  });

  // ---------------------------------------------------------------- claim
  describe("claim", function () {
    it("pays the creator once the goal is reached and closes the campaign", async function () {
      const { fund, creator, ali, sara } = await loadFixture(deployFixture);
      await fund.connect(ali).donate(1, { value: eth("0.7") });
      await fund.connect(sara).donate(1, { value: eth("0.5") });
      const tx = fund.connect(creator).claim(1);
      await expect(tx).to.emit(fund, "FundsClaimed").withArgs(1n, creator.address, eth("1.2"));
      await expect(tx).to.changeEtherBalances(ethers, [creator, fund], [eth("1.2"), -eth("1.2")]);
      expect((await fund.getCampaign(1)).claimed).to.equal(true);
      // closed: no more donations, no second claim
      await expect(fund.connect(ali).donate(1, { value: 1n })).to.be.revertedWithCustomError(fund, "CampaignClosed");
      await expect(fund.connect(creator).claim(1)).to.be.revertedWithCustomError(fund, "CampaignClosed");
    });

    it("only the creator can claim", async function () {
      const { fund, ali, mallory } = await loadFixture(deployFixture);
      await fund.connect(ali).donate(1, { value: eth("1") });
      await expect(fund.connect(mallory).claim(1)).to.be.revertedWithCustomError(fund, "NotCreator");
    });

    it("cannot claim before the goal is reached", async function () {
      const { fund, creator, ali } = await loadFixture(deployFixture);
      await fund.connect(ali).donate(1, { value: eth("0.99") });
      await expect(fund.connect(creator).claim(1)).to.be.revertedWithCustomError(fund, "GoalNotReached").withArgs(1n);
    });
  });

  // ---------------------------------------------------------------- refund
  describe("refund", function () {
    it("gives donors their ETH back when the deadline passes without reaching the goal", async function () {
      const { fund, ali, sara, deadline } = await loadFixture(deployFixture);
      await fund.connect(ali).donate(1, { value: eth("0.4") });
      await fund.connect(sara).donate(1, { value: eth("0.1") });
      await time.increaseTo(deadline);
      const tx = fund.connect(ali).refund(1);
      await expect(tx).to.emit(fund, "Refunded").withArgs(1n, ali.address, eth("0.4"));
      await expect(tx).to.changeEtherBalances(ethers, [ali, fund], [eth("0.4"), -eth("0.4")]);
      expect(await fund.contributions(1, ali.address)).to.equal(0n);
      expect((await fund.getCampaign(1)).raised).to.equal(eth("0.1"));
      // a second refund has nothing left
      await expect(fund.connect(ali).refund(1)).to.be.revertedWithCustomError(fund, "NothingToRefund");
    });

    it("is not available while the campaign is still running", async function () {
      const { fund, ali } = await loadFixture(deployFixture);
      await fund.connect(ali).donate(1, { value: eth("0.4") });
      await expect(fund.connect(ali).refund(1)).to.be.revertedWithCustomError(fund, "RefundNotAvailable").withArgs(1n);
    });

    it("is not available when the goal was reached, even after the deadline", async function () {
      const { fund, ali, deadline } = await loadFixture(deployFixture);
      await fund.connect(ali).donate(1, { value: eth("1") });
      await time.increaseTo(deadline);
      await expect(fund.connect(ali).refund(1)).to.be.revertedWithCustomError(fund, "RefundNotAvailable");
    });

    it("rejects a refund from someone who never donated", async function () {
      const { fund, ali, mallory, deadline } = await loadFixture(deployFixture);
      await fund.connect(ali).donate(1, { value: eth("0.1") });
      await time.increaseTo(deadline);
      await expect(fund.connect(mallory).refund(1)).to.be.revertedWithCustomError(fund, "NothingToRefund");
    });
  });

  // ---------------------------------------------------------------- cancel
  describe("cancelCampaign", function () {
    it("lets the creator cancel; donors can refund at once and nobody can donate or claim", async function () {
      const { fund, creator, ali } = await loadFixture(deployFixture);
      await fund.connect(ali).donate(1, { value: eth("1") }); // goal reached, but creator cancels anyway
      await expect(fund.connect(creator).cancelCampaign(1)).to.emit(fund, "CampaignCancelled").withArgs(1n);
      await expect(fund.connect(ali).refund(1)).to.changeEtherBalance(ethers, ali, eth("1"));
      await expect(fund.connect(ali).donate(1, { value: 1n })).to.be.revertedWithCustomError(fund, "CampaignClosed");
      await expect(fund.connect(creator).claim(1)).to.be.revertedWithCustomError(fund, "CampaignClosed");
      await expect(fund.connect(creator).cancelCampaign(1)).to.be.revertedWithCustomError(fund, "CampaignClosed");
    });

    it("only the creator can cancel", async function () {
      const { fund, mallory } = await loadFixture(deployFixture);
      await expect(fund.connect(mallory).cancelCampaign(1)).to.be.revertedWithCustomError(fund, "NotCreator");
    });

    it("cannot cancel after the money was claimed (donors cannot refund either)", async function () {
      const { fund, creator, ali } = await loadFixture(deployFixture);
      await fund.connect(ali).donate(1, { value: eth("1") });
      await fund.connect(creator).claim(1);
      await expect(fund.connect(creator).cancelCampaign(1)).to.be.revertedWithCustomError(fund, "CampaignClosed");
      await expect(fund.connect(ali).refund(1)).to.be.revertedWithCustomError(fund, "CampaignClosed");
    });
  });

  // ---------------------------------------------------------------- accounting
  it("keeps the money of different campaigns apart", async function () {
    const { fund, creator, ali, sara } = await loadFixture(deployFixture);
    const deadline = (await time.latest()) + 3600;
    await fund.connect(sara).createCampaign("Second", "", eth("5"), deadline);
    await fund.connect(ali).donate(1, { value: eth("1") });
    await fund.connect(ali).donate(2, { value: eth("2") });
    await fund.connect(creator).claim(1); // takes only campaign #1's 1 ETH
    expect(await ethers.provider.getBalance(await fund.getAddress())).to.equal(eth("2"));
    await time.increaseTo(deadline);
    await expect(fund.connect(ali).refund(2)).to.changeEtherBalance(ethers, ali, eth("2"));
    expect(await ethers.provider.getBalance(await fund.getAddress())).to.equal(0n);
  });
});
