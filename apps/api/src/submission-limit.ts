import { createHash } from "node:crypto";
import { ipKeyGenerator } from "express-rate-limit";

const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,160}$/;

export function submissionLimitKey(sessionToken: string | undefined, ip: string | undefined): string {
  if (sessionToken && SESSION_TOKEN_PATTERN.test(sessionToken)) {
    const digest = createHash("sha256").update(sessionToken).digest("hex");
    return `team-session:${digest}`;
  }
  return `ip:${ipKeyGenerator(ip || "127.0.0.1")}`;
}
