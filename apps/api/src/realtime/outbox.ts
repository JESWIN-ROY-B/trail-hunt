import { Prisma, type OutboxEvent, type PrismaClient } from "@prisma/client";
import type { RealtimeEnvelope, RealtimeEventType } from "@trailhunt/shared";
import type { Server } from "socket.io";
import { prisma } from "../db.js";

let ioRef: Server | undefined;
let dispatchInFlight: Promise<void> | undefined;
export function setRealtimeServer(io: Server) { ioRef = io; }
export interface OutboxInput {
  type: RealtimeEventType | string;
  aggregateType: string;
  aggregateId: string;
  aggregateVersion: number;
  audience: "TEAM" | "ADMIN" | "EVENT";
  targetTeamCode?: string;
  payload: Prisma.InputJsonValue;
  actorType?: "TEAM" | "ADMIN" | "SYSTEM";
}
export async function enqueue(tx: Prisma.TransactionClient, event: OutboxInput) {
  await tx.outboxEvent.create({ data: { eventId: "default", type: event.type, aggregateType: event.aggregateType, aggregateId: event.aggregateId, aggregateVersion: event.aggregateVersion, audience: event.audience, targetTeamCode: event.targetTeamCode, payload: event.payload } });
}
function envelope(row: OutboxEvent): RealtimeEnvelope {
  return { eventId: row.id, type: row.type as RealtimeEventType, schemaVersion: 1, occurredAt: row.createdAt.toISOString(), eventScope: row.eventId, resourceId: row.aggregateId, resourceVersion: row.aggregateVersion, actorType: "SYSTEM", payload: row.payload };
}
async function claimBatch(): Promise<OutboxEvent[]> {
  const candidates = await prisma.outboxEvent.findMany({ where: { publishedAt: null, availableAt: { lte: new Date() } }, orderBy: { createdAt: "asc" }, take: 30 });
  const claimed: OutboxEvent[] = [];
  for (const row of candidates) {
    const updated = await prisma.outboxEvent.updateMany({ where: { id: row.id, publishedAt: null, availableAt: { lte: new Date() } }, data: { attempts: { increment: 1 }, availableAt: new Date(Date.now() + 60_000) } });
    if (updated.count === 1) claimed.push({ ...row, attempts: row.attempts + 1 });
  }
  return claimed;
}
export function dispatchOutboxOnce(): Promise<void> {
  if (!ioRef) return Promise.resolve();
  if (dispatchInFlight) return dispatchInFlight;
  dispatchInFlight = dispatchOutboxBatch().finally(() => { dispatchInFlight = undefined; });
  return dispatchInFlight;
}
async function dispatchOutboxBatch() {
  const rows = await claimBatch();
  for (const row of rows) {
    try {
      const io = ioRef; if (!io) return;
      const message = envelope(row);
      if (row.audience === "TEAM" && row.targetTeamCode) io.to(`team:${row.targetTeamCode}`).emit("realtime:event", message);
      else if (row.audience === "ADMIN") io.to(`admins:${row.eventId}`).emit("realtime:event", message);
      else if (row.audience === "EVENT") io.to(`event:${row.eventId}`).emit("realtime:event", message);
      await prisma.outboxEvent.update({ where: { id: row.id }, data: { publishedAt: new Date(), lastError: null } });
    } catch (error) {
      const delayMs = Math.min(60_000, 1000 * (2 ** Math.min(row.attempts, 6)));
      await prisma.outboxEvent.update({ where: { id: row.id }, data: { availableAt: new Date(Date.now() + delayMs), lastError: error instanceof Error ? error.message.slice(0, 1000) : "Unknown publish error" } }).catch(() => undefined);
    }
  }
}
export function startOutboxWorker() {
  if (!process.env.DATABASE_URL) return () => undefined;
  const timer = setInterval(() => void dispatchOutboxOnce().catch((error) => console.error("Outbox dispatch failed", error)), 500);
  timer.unref();
  return () => clearInterval(timer);
}
