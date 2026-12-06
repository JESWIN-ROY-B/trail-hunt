import { afterEach, describe, expect, it, vi } from "vitest";
import { errorHandler } from "./http.js";

afterEach(() => vi.restoreAllMocks());

describe("API transaction failure responses", () => {
  it("maps Prisma P2028 to a safe retryable service-unavailable response", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = {
      status: vi.fn().mockReturnThis(),
      setHeader: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    };

    errorHandler({ code: "P2028", meta: { error: "private database details" } }, {} as never, response as never, (() => undefined) as never);

    expect(response.status).toHaveBeenCalledWith(503);
    expect(response.setHeader).toHaveBeenCalledWith("Retry-After", "2");
    expect(response.json).toHaveBeenCalledWith({
      error: "The hunt database is temporarily busy. Refresh your team view and try again in a moment.",
      code: "DATABASE_BUSY",
    });
    expect(JSON.stringify(response.json.mock.calls)).not.toContain("private database details");
  });
});
