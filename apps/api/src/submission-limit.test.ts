import { describe, expect, it } from "vitest";
import { submissionLimitKey } from "./submission-limit.js";

describe("team submission rate-limit keys", () => {
  it("separates teams behind the same campus IP by their session token", () => {
    const first = submissionLimitKey("a".repeat(43), "192.0.2.5");
    const second = submissionLimitKey("b".repeat(43), "192.0.2.5");
    expect(first).not.toBe(second);
    expect(first).not.toContain("a".repeat(32));
  });

  it("uses an IP fallback for missing or malformed session tokens", () => {
    expect(submissionLimitKey(undefined, "192.0.2.5")).toBe(submissionLimitKey("short", "192.0.2.5"));
    expect(submissionLimitKey(undefined, "192.0.2.5")).not.toBe(submissionLimitKey(undefined, "192.0.2.6"));
  });

  it("normalizes IPv6 fallback addresses safely", () => {
    const first = submissionLimitKey(undefined, "2001:db8:abcd:1200::1");
    const sameSubnet = submissionLimitKey(undefined, "2001:db8:abcd:12ff::1");
    expect(first).toMatch(/^ip:/);
    expect(first).toBe(sameSubnet);
  });
});
