import { randomInt } from "node:crypto";
import { Router } from "express";
import { EventPhase, LocationStatus, Prisma, StartMode } from "@prisma/client";
import { z } from "zod";
import { clearSessionCookie, cookieFromRequest, createAdminToken, hashToken, requireAdmin, setSessionCookie, verifyAdminCredentials, ADMIN_COOKIE } from "../auth.js";
import { prisma } from "../db.js";
import { eventDto, allocateBalanced, keyFor, rankTeams, teamDto } from "../game.js";
import { asyncRoute, bodyObject, HttpError, parseJsonArrayOrCsv } from "../http.js";
import { enqueue } from "../realtime/outbox.js";
import type { StageNumber } from "@trailhunt/shared";

export const adminRouter: ReturnType<typeof Router> = Router();
const EVENT = "default";
adminRouter.post("/login", asyncRoute(async (request, response) => {
  const body = bodyObject(request.body);
  const username = body.username ?? body.account;
  const admin = await verifyAdminCredentials(username, body.password);
  if (!admin) throw new HttpError(401, "Invalid admin credentials", "INVALID_ADMIN_CREDENTIALS");
  const token = await createAdminToken(admin.id, admin.eventId); const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);
  await prisma.adminSession.create({ data: { eventId: admin.eventId, adminId: admin.id, tokenHash: hashToken(token), role: "ADMIN", expiresAt } });
  setSessionCookie(response, request, ADMIN_COOKIE, token, 12 * 60 * 60);
  return response.json({ ok: true });
}));
adminRouter.post("/logout", asyncRoute(async (request, response) => {
  const principal = await requireAdmin(request); const token = cookieFromRequest(request, ADMIN_COOKIE);
  if (token) await prisma.adminSession.updateMany({ where: { tokenHash: hashToken(token), eventId: principal.eventId }, data: { revokedAt: new Date() } });
  clearSessionCookie(response, request, ADMIN_COOKIE); return response.json({ ok: true });
}));
adminRouter.get("/session", asyncRoute(async (request, response) => { await requireAdmin(request); return response.json({ ok: true }); }));
adminRouter.post("/config", asyncRoute(async (request, response) => {
  await requireAdmin(request);
  const body = z.object({ registrationOpen: z.boolean().optional(), singleDeviceLock: z.boolean().optional(), minimumTransitSec: z.number().int().min(0).max(3600).optional() }).refine((value) => Object.keys(value).length > 0).parse(bodyObject(request.body));
  const config = await prisma.$transaction(async (tx) => {
    const saved = await tx.eventConfig.upsert({ where: { eventId: EVENT }, create: { eventId: EVENT, ...body }, update: { ...body, version: { increment: 1 } } });
    await enqueue(tx, { type: "admin.dashboard.updated", aggregateType: "event", aggregateId: EVENT, aggregateVersion: saved.version, audience: "ADMIN", payload: { eventConfig: { registrationOpen: saved.registrationOpen, singleDeviceLock: saved.singleDeviceLock, minimumTransitSec: saved.minimumTransitSec } } });
    return saved;
  });
  return response.json({ ok: true, registrationOpen: config.registrationOpen, singleDeviceLock: config.singleDeviceLock, minimumTransitSec: config.minimumTransitSec, version: config.version });
}));
adminRouter.post("/demo-reset", asyncRoute(async (request, response) => {
  await requireAdmin(request);
  if (bodyObject(request.body).confirm !== true) throw new HttpError(400, "Explicit confirmation is required before resetting the event.", "RESET_CONFIRMATION_REQUIRED");
  const result = await prisma.$transaction(async (tx) => {
    const teams = await tx.team.findMany({ where: { eventId: EVENT }, select: { teamCode: true } });
    const event = await tx.event.update({ where: { id: EVENT }, data: { currentPhase: EventPhase.LOBBY, activeStage: null, stageLaunchTime: null, bufferEndTime: null, globalCutoffTime: null, breakMessage: "Take a breather, refill your water, and get ready for the next trail.", version: { increment: 1 } } });
    await tx.teamStage.updateMany({ where: { eventId: EVENT }, data: { startedAt: null, startMode: null, puzzleSolvedAt: null, codeEnteredAt: null, elapsedSec: null, points: 0, fastClaimFlag: false, reroutedFromLocationId: null, version: { increment: 1 } } });
    await tx.team.updateMany({ where: { eventId: EVENT }, data: { totalScore: 0, totalElapsedSec: 0, activeSessionHash: null, version: { increment: 1 } } });
    for (const team of teams) await enqueue(tx, { type: "team.view.updated", aggregateType: "team", aggregateId: team.teamCode, aggregateVersion: event.version, audience: "TEAM", targetTeamCode: team.teamCode, payload: { teamCode: team.teamCode, reset: true, eventVersion: event.version }, actorType: "ADMIN" });
    await enqueue(tx, { type: "admin.dashboard.updated", aggregateType: "event", aggregateId: EVENT, aggregateVersion: event.version, audience: "ADMIN", payload: { currentPhase: event.currentPhase, teamCount: teams.length, reset: true }, actorType: "ADMIN" });
    return { ok: true, currentPhase: event.currentPhase, teamsReset: teams.length, accountsRetained: true };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  return response.json(result);
}));
adminRouter.get("/dashboard", asyncRoute(async (request, response) => {
  const principal = await requireAdmin(request); const event = await prisma.event.findUnique({ where: { id: principal.eventId } });
  if (!event) throw new HttpError(503, "The event is not initialized.");
  const [teamsRaw, locations, puzzles, config] = await Promise.all([prisma.team.findMany({ where: { eventId: principal.eventId }, include: { stages: true }, orderBy: { teamCode: "asc" } }), prisma.location.findMany({ where: { eventId: principal.eventId }, orderBy: [{ stage: "asc" }, { name: "asc" }] }), prisma.puzzle.findMany({ where: { eventId: principal.eventId }, include: { teamStages: { select: { teamCode: true, stage: true } } }, orderBy: [{ stage: "asc" }, { puzzleId: "asc" }] }), prisma.eventConfig.findUnique({ where: { eventId: principal.eventId } })]);
  const ranked = rankTeams(teamsRaw.map((team) => ({ ...teamDto(team), totalScore: Number(team.totalScore), totalElapsedSec: team.totalElapsedSec })));
  return response.json({ event: eventDto(event), config: { registrationOpen: config?.registrationOpen ?? false, singleDeviceLock: config?.singleDeviceLock ?? true, minimumTransitSec: config?.minimumTransitSec ?? 20 }, teams: ranked, locations: locations.map(({ locationId, stage, name, directions, sketchUrl, minTransitSeconds, status, isBackup }) => ({ locationId, stage, name, directions, sketchUrl, minTransitSeconds, status, isBackup })), puzzles: puzzles.map(({ puzzleId, stage, locationId, promptText, acceptedAnswers, teamStages }) => ({ puzzleId, stage, locationId, promptText, acceptedAnswers, group: puzzleId.match(/g(\d+)/)?.[1] ?? null, version: puzzleId.match(/-([abc])$/i)?.[1]?.toUpperCase() ?? null, assignedTeams: teamStages.map((x) => x.teamCode) })) });
}));

adminRouter.post("/stage-control", asyncRoute(async (request, response) => {
  await requireAdmin(request); const body = bodyObject(request.body);
  const result = await prisma.$transaction(async (tx) => {
    const event = await tx.event.findUnique({ where: { id: EVENT } }); if (!event) throw new HttpError(503, "Event is not initialized");
    if (body.action === "launch") {
      const stage = Number(body.stage); if (![1, 2, 3].includes(stage)) throw new HttpError(400, "Choose Stage 1, 2, or 3");
      const requiredPhase = stage === 1 ? "LOBBY" : stage === 2 ? "BREAK_1" : "BREAK_2";
      if (event.currentPhase !== requiredPhase) throw new HttpError(409, `Stage ${stage} can only launch after ${requiredPhase.replaceAll("_", " ")}`);
      const buffer = Number(body.bufferDurationSec ?? event.bufferDurationSec), duration = Number(body.stageDurationSec ?? event.stageDurationSec);
      if (!Number.isInteger(buffer) || buffer < 0 || buffer > 900) throw new HttpError(400, "Buffer must be between 0 and 15 minutes");
      if (!Number.isInteger(duration) || duration < 60 || duration > 7200) throw new HttpError(400, "Stage duration must be between 1 and 120 minutes");
      const teams = await tx.team.findMany({ where: { eventId: EVENT, checkedIn: true }, include: { stages: true } });
      if (!teams.length || teams.some((team) => !team.stages.some((row) => row.stage === stage && row.puzzleId && row.locationId))) throw new HttpError(409, "Check in teams and generate pre-allocation before launching a stage");
      const now = new Date(); const next = await tx.event.update({ where: { id: EVENT }, data: { currentPhase: `STAGE_${stage}` as never, activeStage: stage, stageLaunchTime: now, bufferEndTime: new Date(now.getTime() + buffer * 1000), globalCutoffTime: new Date(now.getTime() + duration * 1000), bufferDurationSec: buffer, stageDurationSec: duration, version: { increment: 1 } } });
      for (const team of teams) { await enqueue(tx, { type: "team.view.updated", aggregateType: "team", aggregateId: team.teamCode, aggregateVersion: team.version, audience: "TEAM", targetTeamCode: team.teamCode, payload: { teamCode: team.teamCode, eventVersion: next.version } }); }
      await enqueue(tx, { type: "stage.launched", aggregateType: "event", aggregateId: EVENT, aggregateVersion: next.version, audience: "EVENT", payload: eventDto(next) as unknown as Prisma.InputJsonValue });
      await enqueue(tx, { type: "admin.dashboard.updated", aggregateType: "event", aggregateId: EVENT, aggregateVersion: next.version, audience: "ADMIN", payload: { currentPhase: next.currentPhase, activeStage: stage } });
      return { ok: true, currentPhase: next.currentPhase, activeStage: stage, bufferEndTime: next.bufferEndTime, globalCutoffTime: next.globalCutoffTime };
    }
    if (body.action === "endStage" || body.action === "endEvent") {
      const phase = body.action === "endEvent" ? "ENDED" : event.activeStage === 1 ? "BREAK_1" : event.activeStage === 2 ? "BREAK_2" : "ENDED";
      if (body.action === "endStage" && !event.activeStage) throw new HttpError(409, "There is no active stage to end");
      const breakMessage = typeof body.breakMessage === "string" && body.breakMessage.trim() ? body.breakMessage.trim().slice(0, 300) : event.breakMessage;
      const next = await tx.event.update({ where: { id: EVENT }, data: { currentPhase: phase as never, activeStage: null, breakMessage, version: { increment: 1 } } });
      await enqueue(tx, { type: body.action === "endEvent" ? "event.phase.changed" : "stage.ended", aggregateType: "event", aggregateId: EVENT, aggregateVersion: next.version, audience: "EVENT", payload: eventDto(next) as unknown as Prisma.InputJsonValue });
      await enqueue(tx, { type: "admin.dashboard.updated", aggregateType: "event", aggregateId: EVENT, aggregateVersion: next.version, audience: "ADMIN", payload: eventDto(next) as unknown as Prisma.InputJsonValue });
      return { ok: true, currentPhase: next.currentPhase, breakMessage: next.breakMessage };
    }
    throw new HttpError(400, "Action must be launch, endStage, or endEvent");
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  return response.json(result);
}));

adminRouter.post("/allocate", asyncRoute(async (request, response) => {
  await requireAdmin(request);
  const result = await prisma.$transaction(async (tx) => {
    const teams = await tx.team.findMany({ where: { eventId: EVENT, checkedIn: true }, orderBy: { teamCode: "asc" } });
    const locations = await tx.location.findMany({ where: { eventId: EVENT } }); const puzzles = await tx.puzzle.findMany({ where: { eventId: EVENT } });
    const allocation = allocateBalanced(teams.map((team) => team.teamCode), locations, puzzles);
    for (const team of teams) {
      for (const item of allocation.get(team.teamCode) ?? []) await tx.teamStage.upsert({ where: { teamCode_stage: { teamCode: team.teamCode, stage: item.stage } }, create: { eventId: EVENT, teamCode: team.teamCode, stage: item.stage, puzzleId: item.puzzleId, locationId: item.locationId }, update: { puzzleId: item.puzzleId, locationId: item.locationId, startedAt: null, startMode: null, puzzleSolvedAt: null, codeEnteredAt: null, elapsedSec: null, points: 0, fastClaimFlag: false, version: { increment: 1 } } });
      await tx.team.update({ where: { teamCode: team.teamCode }, data: { totalScore: 0, totalElapsedSec: 0, version: { increment: 1 } } });
    }
    await enqueue(tx, { type: "admin.dashboard.updated", aggregateType: "event", aggregateId: EVENT, aggregateVersion: (await tx.event.findUniqueOrThrow({ where: { id: EVENT } })).version, audience: "ADMIN", payload: { allocatedTeams: teams.length } });
    return { ok: true, allocatedTeams: teams.length };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  return response.json(result);
}));

adminRouter.post("/teams", asyncRoute(async (request, response) => {
  await requireAdmin(request); const body = bodyObject(request.body);
  if (body.action === "checkin") {
    const teamCode = String(body.teamCode ?? "").trim().toUpperCase(); if (!teamCode || typeof body.checkedIn !== "boolean") throw new HttpError(400, "Team Code and checked-in state are required");
    const result = await prisma.$transaction(async (tx) => {
      const team = await tx.team.update({ where: { teamCode }, data: { checkedIn: body.checkedIn as boolean, version: { increment: 1 } } });
      await enqueue(tx, { type: "team.checkin.changed", aggregateType: "team", aggregateId: teamCode, aggregateVersion: team.version, audience: "ADMIN", payload: { teamCode, checkedIn: team.checkedIn } });
      return { ok: true, teamCode, checkedIn: team.checkedIn };
    }); return response.json(result);
  }
  const rows = body.action === "import" ? parseJsonArrayOrCsv(body) : [body];
  if (!rows.length || rows.length > 400) throw new HttpError(400, "Import between 1 and 400 teams at a time");
  const created: string[] = [];
  await prisma.$transaction(async (tx) => {
    for (const row of rows) {
      const teamName = String(row.teamName ?? row.name ?? "").trim(); if (!teamName || teamName.length > 80) throw new HttpError(400, "Every team needs a name of at most 80 characters");
      let teamCode = String(row.teamCode ?? row.code ?? "").trim().toUpperCase();
      if (teamCode && !/^TH-[A-Z0-9]{3,8}$/.test(teamCode)) throw new HttpError(400, "Team Code must use the TH- prefix followed by 3–8 letters or numbers");
      if (!teamCode) { let found = false; for (let i = 0; i < 100 && !found; i++) { const candidate = `TH-${randomInt(100, 1000)}${randomInt(10, 100)}`; if (!await tx.team.findUnique({ where: { teamCode: candidate } })) { teamCode = candidate; found = true; } } if (!found) throw new HttpError(503, "Could not generate a unique Team Code"); }
      const members = Array.isArray(row.members) ? row.members.map(String).map((name) => name.trim()).filter(Boolean).slice(0, 12) : typeof row.members === "string" ? row.members.split(/[|;,]/).map((name) => name.trim()).filter(Boolean).slice(0, 12) : [];
      const checkedIn = typeof row.checkedIn === "boolean" ? row.checkedIn : String(row.checkedIn ?? false).toLowerCase() === "true";
      await tx.team.create({ data: { teamCode, eventId: EVENT, teamName, members, checkedIn } });
      for (const stage of [1, 2, 3]) await tx.teamStage.create({ data: { eventId: EVENT, teamCode, stage } });
      created.push(teamCode);
    }
    const event = await tx.event.findUniqueOrThrow({ where: { id: EVENT } });
    await enqueue(tx, { type: "admin.dashboard.updated", aggregateType: "event", aggregateId: EVENT, aggregateVersion: event.version, audience: "ADMIN", payload: { teamsCreated: created } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  return response.json(body.action === "import" ? { ok: true, imported: created.length, teamCodes: created } : { ok: true, teamCode: created[0], teamName: rows[0]?.teamName ?? rows[0]?.name });
}));


adminRouter.post("/assign-riddle", asyncRoute(async (request, response) => {
  const principal = await requireAdmin(request); const body = z.object({ teamCode: z.string().min(3).max(24), stage: z.number().int().min(1).max(3), puzzleId: z.string().min(1).max(80) }).parse(bodyObject(request.body));
  const result = await prisma.$transaction(async (tx) => {
    const team = await tx.team.findFirst({ where: { teamCode: body.teamCode.toUpperCase(), eventId: principal.eventId } });
    const puzzle = await tx.puzzle.findFirst({ where: { puzzleId: body.puzzleId, eventId: principal.eventId, stage: body.stage } });
    const location = puzzle ? await tx.location.findFirst({ where: { locationId: puzzle.locationId, eventId: principal.eventId, stage: body.stage } }) : null;
    if (!team || !puzzle || !location) throw new HttpError(400, "Choose a valid team and riddle for the selected stage.");
    const prior = await tx.teamStage.findUnique({ where: { teamCode_stage: { teamCode: team.teamCode, stage: body.stage } } });
    if (prior?.startedAt) throw new HttpError(409, "A riddle cannot be reassigned after the team has started the stage.");
    await tx.teamStage.upsert({ where: { teamCode_stage: { teamCode: team.teamCode, stage: body.stage } }, create: { eventId: principal.eventId, teamCode: team.teamCode, stage: body.stage, puzzleId: puzzle.puzzleId, locationId: location.locationId }, update: { puzzleId: puzzle.puzzleId, locationId: location.locationId, version: { increment: 1 } } });
    const event = await tx.event.findUniqueOrThrow({ where: { id: principal.eventId } });
    await enqueue(tx, { type: "admin.dashboard.updated", aggregateType: "team", aggregateId: team.teamCode, aggregateVersion: event.version, audience: "ADMIN", payload: { teamCode: team.teamCode, stage: body.stage, puzzleId: puzzle.puzzleId } });
    return { ok: true, teamCode: team.teamCode, stage: body.stage, puzzleId: puzzle.puzzleId };
  }); return response.json(result);
}));

adminRouter.post("/setup/locations", asyncRoute(async (request, response) => {
  await requireAdmin(request); const body = bodyObject(request.body);
  const rows = body.action === "delete" ? [] : parseJsonArrayOrCsv(body);
  if (body.action === "delete") {
    const locationId = String(body.locationId ?? "");
    await prisma.$transaction(async (tx) => {
      if (await tx.teamStage.count({ where: { locationId } })) throw new HttpError(409, "Location is assigned to teams and cannot be deleted.");
      await tx.location.delete({ where: { locationId } }); const event = await tx.event.findUniqueOrThrow({ where: { id: EVENT } });
      await enqueue(tx, { type: "admin.dashboard.updated", aggregateType: "event", aggregateId: EVENT, aggregateVersion: event.version, audience: "ADMIN", payload: { locationDeleted: locationId } });
    }); return response.json({ ok: true, deleted: locationId });
  }
  if (!rows.length || rows.length > 400) throw new HttpError(400, "Provide between 1 and 400 locations");
  const created: string[] = [];
  await prisma.$transaction(async (tx) => {
    for (const row of rows) {
      const locationId = String(row.locationId ?? "").trim(); const stage = Number(row.stage); const name = String(row.name ?? "").trim(); const displayCode = String(row.displayCode ?? "").trim().toUpperCase();
      if (!locationId || ![1, 2, 3].includes(stage) || !name || !/^[A-Z0-9]{6}$/.test(displayCode)) throw new HttpError(400, "Location needs an ID, stage 1–3, name, and exact six-character alphanumeric code");
      const directions = String(row.directions ?? "").trim(); const sketchUrl = String(row.sketchUrl ?? "").trim(); if (!directions) throw new HttpError(400, "Directions are required");
      if (sketchUrl.startsWith("data:") && sketchUrl.length > 200 * 1024) throw new HttpError(400, "Compressed sketch images must be under 200 KB");
      const location = await tx.location.upsert({ where: { locationId }, create: { locationId, eventId: EVENT, stage, name, displayCode, directions, sketchUrl, minTransitSeconds: Math.max(0, Number(row.minTransitSeconds ?? 60)), isBackup: Boolean(row.isBackup), status: String(row.status) === "DISABLED" ? LocationStatus.DISABLED : LocationStatus.ACTIVE }, update: { stage, name, displayCode, directions, sketchUrl, minTransitSeconds: Math.max(0, Number(row.minTransitSeconds ?? 60)), isBackup: Boolean(row.isBackup), status: String(row.status) === "DISABLED" ? LocationStatus.DISABLED : LocationStatus.ACTIVE, version: { increment: 1 } } });
      created.push(location.locationId);
    }
    const event = await tx.event.findUniqueOrThrow({ where: { id: EVENT } }); await enqueue(tx, { type: "admin.dashboard.updated", aggregateType: "event", aggregateId: EVENT, aggregateVersion: event.version, audience: "ADMIN", payload: { locationsChanged: created } });
  }); return response.json({ ok: true, saved: created.length, locationIds: created });
}));

adminRouter.post("/setup/puzzles", asyncRoute(async (request, response) => {
  await requireAdmin(request); const body = bodyObject(request.body);
  if (body.action === "delete") { const puzzleId = String(body.puzzleId ?? ""); await prisma.$transaction(async (tx) => { if (await tx.teamStage.count({ where: { puzzleId } })) throw new HttpError(409, "Puzzle is assigned and cannot be deleted."); await tx.puzzle.delete({ where: { puzzleId } }); const event = await tx.event.findUniqueOrThrow({ where: { id: EVENT } }); await enqueue(tx, { type: "admin.dashboard.updated", aggregateType: "event", aggregateId: EVENT, aggregateVersion: event.version, audience: "ADMIN", payload: { puzzleDeleted: puzzleId } }); }); return response.json({ ok: true, deleted: puzzleId }); }
  const rows = parseJsonArrayOrCsv(body); if (!rows.length || rows.length > 400) throw new HttpError(400, "Provide between 1 and 400 puzzles"); const saved: string[] = [];
  await prisma.$transaction(async (tx) => {
    for (const row of rows) {
      const puzzleId = String(row.puzzleId ?? "").trim(); const stage = Number(row.stage); const locationId = String(row.locationId ?? "").trim(); const promptText = String(row.promptText ?? row.prompt ?? "").trim();
      const rawAnswers = Array.isArray(row.acceptedAnswers) ? row.acceptedAnswers : String(row.acceptedAnswers ?? "").split("|"); const acceptedAnswers = rawAnswers.map((answer) => String(answer).trim().toLowerCase()).filter(Boolean);
      if (!puzzleId || ![1, 2, 3].includes(stage) || !promptText || !acceptedAnswers.length) throw new HttpError(400, "Puzzle needs an ID, stage, linked location, prompt, and accepted answer(s)");
      const location = await tx.location.findUnique({ where: { locationId } }); if (!location || location.stage !== stage) throw new HttpError(400, "Puzzle must link to a location in the same stage");
      await tx.puzzle.upsert({ where: { puzzleId }, create: { puzzleId, eventId: EVENT, stage, locationId, promptText, acceptedAnswers }, update: { stage, locationId, promptText, acceptedAnswers, version: { increment: 1 } } }); saved.push(puzzleId);
    }
    const event = await tx.event.findUniqueOrThrow({ where: { id: EVENT } }); await enqueue(tx, { type: "admin.dashboard.updated", aggregateType: "event", aggregateId: EVENT, aggregateVersion: event.version, audience: "ADMIN", payload: { puzzlesChanged: saved } });
  }); return response.json({ ok: true, saved: saved.length, puzzleIds: saved });
}));

adminRouter.post("/reset-device", asyncRoute(async (request, response) => {
  await requireAdmin(request); const body = bodyObject(request.body); const teamCode = String(body.teamCode ?? "").trim().toUpperCase(); if (!teamCode) throw new HttpError(400, "Team Code is required");
  const result = await prisma.$transaction(async (tx) => {
    const team = await tx.team.update({ where: { teamCode }, data: { activeSessionHash: null, version: { increment: 1 } } }); const event = await tx.event.findUniqueOrThrow({ where: { id: EVENT } });
    await enqueue(tx, { type: "team.session.reset", aggregateType: "team", aggregateId: teamCode, aggregateVersion: team.version, audience: "ADMIN", payload: { teamCode } });
    await enqueue(tx, { type: "admin.dashboard.updated", aggregateType: "team", aggregateId: teamCode, aggregateVersion: team.version, audience: "ADMIN", payload: { teamCode, sessionActive: false, eventVersion: event.version } }); return { ok: true, teamCode, reset: true };
  }); return response.json(result);
}));

adminRouter.post("/disable-location", asyncRoute(async (request, response) => {
  await requireAdmin(request); const body = bodyObject(request.body); const locationId = String(body.locationId ?? "").trim(); if (!locationId) throw new HttpError(400, "Location ID is required");
  const result = await prisma.$transaction(async (tx) => {
    const location = await tx.location.findUnique({ where: { locationId } }); if (!location) throw new HttpError(404, "Location was not found"); if (location.status === "DISABLED") throw new HttpError(409, "This location is already disabled");
    const event = await tx.event.findUniqueOrThrow({ where: { id: EVENT } });
    const now = new Date(); await tx.location.update({ where: { locationId }, data: { status: LocationStatus.DISABLED, disabledAt: now, version: { increment: 1 } } });
    let affected = 0; const stage = event.activeStage;
    if (stage === location.stage && event.currentPhase === `STAGE_${stage}`) {
      const teams = await tx.teamStage.findMany({ where: { stage, locationId, codeEnteredAt: null }, include: { team: true } });
      const backups = await tx.location.findMany({ where: { eventId: EVENT, stage, status: LocationStatus.ACTIVE, isBackup: true, NOT: { locationId } }, include: { puzzles: true }, orderBy: { locationId: "asc" } });
      const candidates = backups.flatMap((backup) => backup.puzzles.map((puzzle) => ({ backup, puzzle }))).sort((a, b) => a.backup.locationId.localeCompare(b.backup.locationId) || a.puzzle.puzzleId.localeCompare(b.puzzle.puzzleId));
      if (teams.length && !candidates.length) throw new HttpError(409, "Add an active backup location with a linked puzzle before disabling this location.");
      for (let i = 0; i < teams.length; i++) {
        const row = teams[i]!; const { backup, puzzle } = candidates[i % candidates.length]!;
        await tx.teamStage.update({ where: { teamCode_stage: { teamCode: row.teamCode, stage } }, data: { puzzleId: puzzle.puzzleId, locationId: backup.locationId, puzzleSolvedAt: null, codeEnteredAt: null, elapsedSec: null, points: 0, fastClaimFlag: false, reroutedFromLocationId: locationId, version: { increment: 1 } } });
        await tx.team.update({ where: { teamCode: row.teamCode }, data: { totalScore: { decrement: Number(row.points) }, totalElapsedSec: Math.max(0, row.team.totalElapsedSec - (row.elapsedSec ?? 0)), version: { increment: 1 } } });
        await enqueue(tx, { type: "team.assignment.rerouted", aggregateType: "team", aggregateId: row.teamCode, aggregateVersion: row.version + 1, audience: "TEAM", targetTeamCode: row.teamCode, payload: { alertBanner: `${location.name} is unavailable. Your clue has been rerouted to ${backup.name}. Follow the updated directions when they unlock.` } }); affected++;
      }
    }
    await enqueue(tx, { type: "location.status.changed", aggregateType: "location", aggregateId: locationId, aggregateVersion: location.version + 1, audience: "ADMIN", payload: { locationId, status: "DISABLED", affected } });
    return { disabled: locationId, affected, rerouted: affected };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  return response.json({ ok: true, ...result });
}));

adminRouter.get("/export-csv", asyncRoute(async (request, response) => {
  const principal = await requireAdmin(request); const teams = await prisma.team.findMany({ where: { eventId: principal.eventId }, include: { stages: true } });
  const ranked = rankTeams(teams.map((team) => ({ ...teamDto(team), totalScore: Number(team.totalScore), totalElapsedSec: team.totalElapsedSec })));
  const esc = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const headers = ["Rank", "Team Code", "Team Name", "Checked In", "Device Locked", ...[1, 2, 3].flatMap((stage) => [`Stage ${stage} Start`, `Stage ${stage} Puzzle Solved`, `Stage ${stage} Code Entered`, `Stage ${stage} Points`, `Stage ${stage} Fast Claim Flag`]), "Total Score", "Total Elapsed Seconds"];
  const rows = ranked.map((team) => [team.rank, team.teamCode, team.teamName, team.checkedIn, team.activeSession, ...[1, 2, 3].flatMap((stage) => { const record = team.stages[keyFor(stage as StageNumber)]; return [record.startedAt, record.puzzleSolvedAt, record.codeEnteredAt, record.points, record.fastClaimFlag]; }), team.totalScore, team.totalElapsedSec]);
  response.setHeader("Content-Type", "text/csv; charset=utf-8"); response.setHeader("Content-Disposition", "attachment; filename=trail-hunt-results.csv"); response.send([headers, ...rows].map((row) => row.map(esc).join(",")).join("\r\n"));
}));
