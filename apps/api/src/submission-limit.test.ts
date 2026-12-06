import { describe, expect, it } from "vitest";
import { ipKeyGenerator } from "express-rate-limit";
import { submissionLimitKey } from "./submission-limit.js";

describe("team submission rate-limit keys", () => {
  it("separates teams behind the same campus IP by their session token", () => {
    const ipKey = ipKeyGenerator("192.0.2.5");
    const first = submissionLimitKey("a".repeat(43), ipKey);
    const second = submissionLimitKey("b".repeat(43), ipKey);
    expect(first).not.toBe(second);
    expect(first).not.toContain("a".repeat(32));
  });

  it("uses an IP fallback for missing or malformed session tokens", () => {
    const firstIpKey = ipKeyGenerator("192.0.2.5");
    const secondIpKey = ipKeyGenerator("192.0.2.6");
    expect(submissionLimitKey(undefined, firstIpKey)).toBe(submissionLimitKey("short", firstIpKey));
    expect(submissionLimitKey(undefined, firstIpKey)).not.toBe(submissionLimitKey(undefined, secondIpKey));
  });

  it("normalizes IPv6 fallback addresses safely", () => {
    const first = submissionLimitKey(undefined, ipKeyGenerator("2001:db8:abcd:1200::1"));
    const sameSubnet = submissionLimitKey(undefined, ipKeyGenerator("2001:db8:abcd:12ff::1"));
    expect(first).toMatch(/^ip:/);
    expect(first).toBe(sameSubnet);
  });
});
