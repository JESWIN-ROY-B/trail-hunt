import { createHash } from "node:crypto";

const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,160}$/;

export function submissionLimitKey(sessionToken: string | undefined, ipKey: string): string {
  if (sessionToken && SESSION_TOKEN_PATTERN.test(sessionToken)) {
    const digest = createHash("sha256").update(sessionToken).digest("hex");
    return `team-session:${digest}`;
  }
  return `ip:${ipKey}`;
}
