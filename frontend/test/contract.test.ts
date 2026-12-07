import { describe, expect, it } from "vitest";
import { explainError, contractInterface } from "../src/lib/contract";
import { formatEth } from "../src/lib/format";

describe("explainError", () => {
  it("decodes our custom errors into friendly messages", () => {
    const data = contractInterface.encodeErrorResult("GoalNotReached", [1]);
    expect(explainError({ data })).toBe("The goal has not been reached yet, so the money cannot be claimed.");
    const nested = { info: { error: { data: contractInterface.encodeErrorResult("ZeroDonation", []) } } };
    expect(explainError(nested)).toBe("Enter an amount greater than 0.");
  });
  it("detects a wallet rejection", () => {
    expect(explainError({ code: "ACTION_REJECTED" })).toBe("You rejected the request in your wallet.");
    expect(explainError({ code: 4001 })).toBe("You rejected the request in your wallet.");
  });
  it("falls back to the RPC message", () => {
    expect(explainError({ shortMessage: "network error" })).toBe("network error");
  });
});

describe("formatEth", () => {
  it("shows wei strings as short ETH amounts", () => {
    expect(formatEth("1000000000000000000")).toBe("1 ETH");
    expect(formatEth("1234500000000000000")).toBe("1.2345 ETH");
    expect(formatEth("100000000000000")).toBe("0.0001 ETH");
    expect(formatEth("1")).toBe("<0.0001 ETH");
    expect(formatEth("0")).toBe("0 ETH");
  });
});
