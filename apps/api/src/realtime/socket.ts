import type { Server } from "socket.io";
import { z } from "zod";
import type { RealtimeAck, RealtimeSubscribeRequest, StageNumber } from "@trailhunt/shared";
import { prisma } from "../db.js";
import { authenticateSocket, type AuthenticatedSocket, type Principal } from "../auth.js";
import { HttpError } from "../http.js";
import { startStage, submitLocationCode, submitPuzzle } from "../services/team.js";
import { setRealtimeServer, startOutboxWorker } from "./outbox.js";

const subscriptionSchema = z.object({ resource: z.enum(["event", "stage", "team", "admin"]), eventId: z.string().optional(), stage: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(), teamCode: z.string().optional() });
const commandSchema = z.object({ idempotencyKey: z.string().min(12).max(128) });
function errorText(error: unknown) { return error instanceof Error ? error.message : "Request failed"; }
function principalRooms(principal: Principal) { return principal.kind === "TEAM" ? [`team:${principal.teamCode}`] : [`admins:${principal.eventId}`]; }
async function authorizeSubscription(principal: Principal, request: RealtimeSubscribeRequest) {
  if (request.resource === "admin") {
    if (principal.kind !== "ADMIN") throw new HttpError(403, "Administrator subscription required");
    return `admins:${principal.eventId}`;
  }
  if (request.resource === "team") {
    const code = request.teamCode?.trim().toUpperCase();
    if (!code) throw new HttpError(400, "Team Code is required");
    if (principal.kind === "TEAM" && principal.teamCode !== code) throw new HttpError(403, "You may only subscribe to your own team.");
    const team = await prisma.team.findUnique({ where: { teamCode: code }, select: { eventId: true } });
    if (!team || (principal.kind === "ADMIN" && team.eventId !== principal.eventId)) throw new HttpError(404, "Team was not found");
    return `team:${code}`;
  }
  const eventId = request.eventId ?? (principal.kind === "ADMIN" ? principal.eventId : "default");
  if (principal.kind === "ADMIN" && eventId !== principal.eventId) throw new HttpError(403, "This administrator cannot subscribe to another event.");
  const event = await prisma.event.findUnique({ where: { id: eventId }, select: { id: true } });
  if (!event) throw new HttpError(404, "Event was not found");
  if (principal.kind === "TEAM") {
    const team = await prisma.team.findUnique({ where: { teamCode: principal.teamCode }, select: { eventId: true, checkedIn: true } });
    if (!team?.checkedIn || team.eventId !== eventId) throw new HttpError(403, "This team is not authorized for this event.");
  }
  if (request.resource === "stage") {
    if (!request.stage) throw new HttpError(400, "Stage number is required");
    return `stage:${eventId}:${request.stage}`;
  }
  return `event:${eventId}`;
}

export function installSocketHandlers(io: Server) {
  setRealtimeServer(io);
  io.use(async (socket, next) => {
    try { (socket as AuthenticatedSocket).data.principal = await authenticateSocket(socket as AuthenticatedSocket); next(); }
    catch { next(new Error("Authentication required")); }
  });
  io.on("connection", (rawSocket) => {
    const socket = rawSocket as AuthenticatedSocket;
    const principal = socket.data.principal;
    if (!principal) { socket.disconnect(true); return; }
    for (const room of principalRooms(principal)) void socket.join(room);
    socket.on("realtime:subscribe", (raw: unknown, ack?: (result: RealtimeAck) => void) => {
      void (async () => {
        try {
          const request = subscriptionSchema.parse(raw);
          const room = await authorizeSubscription(principal, request);
          await socket.join(room);
          ack?.({ ok: true, data: { room } });
        } catch (error) { ack?.({ ok: false, error: errorText(error) }); }
      })();
    });
    socket.on("realtime:unsubscribe", (raw: unknown, ack?: (result: RealtimeAck) => void) => {
      void (async () => {
        try {
          const request = subscriptionSchema.parse(raw);
          const room = await authorizeSubscription(principal, request);
          if (!principalRooms(principal).includes(room)) await socket.leave(room);
          ack?.({ ok: true });
        } catch (error) { ack?.({ ok: false, error: errorText(error) }); }
      })();
    });
    socket.on("team:stage.start", (raw: unknown, ack?: (result: RealtimeAck) => void) => {
      void (async () => {
        if (principal.kind !== "TEAM") return ack?.({ ok: false, error: "Team authentication required" });
        try { commandSchema.parse(raw); const result = await startStage(principal.teamCode, "MANUAL"); ack?.({ ok: true, data: result }); }
        catch (error) { ack?.({ ok: false, error: errorText(error) }); }
      })();
    });
    socket.on("team:puzzle.submit", (raw: unknown, ack?: (result: RealtimeAck) => void) => {
      void (async () => {
        if (principal.kind !== "TEAM") return ack?.({ ok: false, error: "Team authentication required" });
        try { const input = z.object({ answer: z.string().min(1).max(300), idempotencyKey: commandSchema.shape.idempotencyKey }).parse(raw); const result = await submitPuzzle(principal.teamCode, input.answer); ack?.({ ok: true, data: result }); }
        catch (error) { ack?.({ ok: false, error: errorText(error) }); }
      })();
    });
    socket.on("team:code.submit", (raw: unknown, ack?: (result: RealtimeAck) => void) => {
      void (async () => {
        if (principal.kind !== "TEAM") return ack?.({ ok: false, error: "Team authentication required" });
        try { const input = z.object({ code: z.string().length(6), idempotencyKey: commandSchema.shape.idempotencyKey }).parse(raw); const result = await submitLocationCode(principal.teamCode, input.code); ack?.({ ok: true, data: result }); }
        catch (error) { ack?.({ ok: false, error: errorText(error) }); }
      })();
    });
  });
  const stopOutbox = startOutboxWorker();
  return stopOutbox;
}
