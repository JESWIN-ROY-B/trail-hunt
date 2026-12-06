import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    outboxEvent: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
    },
  },
}));

vi.mock("../db.js", () => ({ prisma: prismaMock }));

import { dispatchOutboxOnce, setRealtimeServer } from "./outbox.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

const ioStub = { to: () => ({ emit: () => undefined }) } as never;

describe("outbox worker single-flight polling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.outboxEvent.findMany.mockResolvedValue([]);
    setRealtimeServer(ioStub);
  });

  it("coalesces concurrent polls into the active database batch", async () => {
    const pending = deferred<never[]>();
    prismaMock.outboxEvent.findMany.mockReturnValueOnce(pending.promise);

    const first = dispatchOutboxOnce();
    const overlapping = dispatchOutboxOnce();
    expect(overlapping).toBe(first);
    expect(prismaMock.outboxEvent.findMany).toHaveBeenCalledTimes(1);

    pending.resolve([]);
    await Promise.all([first, overlapping]);
    await dispatchOutboxOnce();
    expect(prismaMock.outboxEvent.findMany).toHaveBeenCalledTimes(2);
  });

  it("releases the single-flight guard when a poll fails", async () => {
    prismaMock.outboxEvent.findMany
      .mockRejectedValueOnce(new Error("temporary database failure"))
      .mockResolvedValueOnce([]);

    await expect(dispatchOutboxOnce()).rejects.toThrow("temporary database failure");
    await expect(dispatchOutboxOnce()).resolves.toBeUndefined();
    expect(prismaMock.outboxEvent.findMany).toHaveBeenCalledTimes(2);
  });
});
