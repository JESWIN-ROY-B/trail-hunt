import { createHash, randomBytes } from "node:crypto";
import { Prisma, type Team } from "@prisma/client";
import { BASE_POINTS, PARTIAL_POINTS, type StageNumber } from "@trailhunt/shared";
import { prisma } from "../db.js";
import { HttpError } from "../http.js";
import { createTeamView, keyFor, loadTeamView, scoreStage, teamDto } from "../game.js";
import { enqueue } from "../realtime/outbox.js";

export const DEVICE_LOCK_MESSAGE = "This Team Code is already active on another device. Contact an organizer if your phone died.";
export const hashSecret = (secret: string) => createHash("sha256").update(secret).digest("hex");
const eventId = "default";

async function teamInTx(tx: Prisma.TransactionClient, teamCode: string) {
  const team = await tx.team.findUnique({ where: { teamCode }, include: { stages: true } });
  if (!team) throw new HttpError(404, "Team Code was not found. Check with an organizer.", "TEAM_NOT_FOUND");
  return team;
}
async function activeEvent(tx: Prisma.TransactionClient) {
  const event = await tx.event.findUnique({ where: { id: eventId } });
  if (!event) throw new HttpError(503, "The event is not initialized.", "EVENT_NOT_READY");
  return event;
}
async function projectAndEnqueueTeam(tx: Prisma.TransactionClient, teamCode: string, actorType: "TEAM" | "ADMIN" | "SYSTEM" = "SYSTEM", alert?: string) {
  const event = await activeEvent(tx);
  const team = await teamInTx(tx, teamCode);
  const stage = event.activeStage as StageNumber | null;
  const record = stage ? team.stages.find((row) => row.stage === stage) : undefined;
  const puzzle = record?.puzzleId ? await tx.puzzle.findUnique({ where: { puzzleId: record.puzzleId } }) : null;
  const location = record?.locationId ? await tx.location.findUnique({ where: { locationId: record.locationId } }) : null;
  const view = createTeamView(team, event, puzzle, location, alert);
  await enqueue(tx, { type: "team.view.updated", aggregateType: "team", aggregateId: teamCode, aggregateVersion: view.version, audience: "TEAM", targetTeamCode: teamCode, payload: view as unknown as Prisma.InputJsonValue, actorType });
  await enqueue(tx, { type: "admin.dashboard.updated", aggregateType: "team", aggregateId: teamCode, aggregateVersion: team.version, audience: "ADMIN", payload: { teamCode, version: team.version, stage: event.activeStage } });
  return view;
}

export async function teamLogin(teamCodeRaw: unknown, existingCookie?: string) {
  const teamCode = typeof teamCodeRaw === "string" ? teamCodeRaw.trim().toUpperCase() : "";
  if (!/^[A-Z0-9-]{3,24}$/.test(teamCode)) throw new HttpError(400, "Enter a valid Team Code", "INVALID_TEAM_CODE");
  const token = existingCookie && /^[A-Za-z0-9_-]{32,160}$/.test(existingCookie) ? existingCookie : null;
  const newToken = randomBytes(32).toString("base64url");
  const result = await prisma.$transaction(async (tx) => {
    const team = await tx.team.findUnique({ where: { teamCode } });
    if (!team) throw new HttpError(404, "Invalid Team Code. Please check the code provided by your organizer.", "TEAM_NOT_FOUND");
    if (!team.checkedIn) throw new HttpError(403, "This team is not checked in yet. Contact an organizer.", "TEAM_NOT_CHECKED_IN");
    const config = await tx.eventConfig.findUnique({ where: { eventId } });
    const oldHash = team.activeSessionHash;
    if (config?.singleDeviceLock !== false && oldHash && (!token || hashSecret(token) !== oldHash)) throw new HttpError(409, DEVICE_LOCK_MESSAGE, "DEVICE_LOCKED");
    const sessionToken = token ?? newToken;
    if (!oldHash || config?.singleDeviceLock === false) {
      await tx.team.update({ where: { teamCode }, data: { activeSessionHash: hashSecret(sessionToken), version: { increment: 1 } } });
      await enqueue(tx, { type: "admin.dashboard.updated", aggregateType: "team", aggregateId: teamCode, aggregateVersion: team.version + 1, audience: "ADMIN", payload: { teamCode, sessionActive: true } });
    }
    return { teamCode, teamName: team.teamName, sessionToken };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  return result;
}

export async function verifyTeamCookie(teamCodeRaw: unknown, token?: string) {
  const teamCode = typeof teamCodeRaw === "string" ? teamCodeRaw.trim().toUpperCase() : "";
  if (!token) throw new HttpError(401, "Your team session has expired. Sign in again.", "TEAM_SESSION_REQUIRED");
  const team = await prisma.team.findUnique({ where: { teamCode } });
  if (!team || !team.activeSessionHash || hashSecret(token) !== team.activeSessionHash) throw new HttpError(401, "Your team session has expired. Sign in again.", "TEAM_SESSION_INVALID");
  if (!team.checkedIn) throw new HttpError(403, "This team is not checked in yet. Contact an organizer.", "TEAM_NOT_CHECKED_IN");
  return team;
}

export async function getTeamSnapshot(teamCode: string) {
  let [team, event] = await Promise.all([prisma.team.findUnique({ where: { teamCode }, include: { stages: true } }), prisma.event.findUnique({ where: { id: eventId } })]);
  if (!team || !event) throw new HttpError(404, "Team state was not found.");
  const stage = event.activeStage as StageNumber | null;
  const currentStage = stage ? team.stages.find((row) => row.stage === stage) : undefined;
  if (stage && event.currentPhase === `STAGE_${stage}` && event.bufferEndTime && event.globalCutoffTime && Date.now() >= event.bufferEndTime.getTime() && Date.now() < event.globalCutoffTime.getTime() && !currentStage?.startedAt) {
    await startStage(teamCode, "AUTO");
    [team, event] = await Promise.all([prisma.team.findUnique({ where: { teamCode }, include: { stages: true } }), prisma.event.findUnique({ where: { id: eventId } })]);
    if (!team || !event) throw new HttpError(404, "Team state was not found.");
  }
  return { event: (await import("../game.js")).eventDto(event), team: teamDto(team), view: await loadTeamView(prisma, teamCode, event) };
}

export async function startStage(teamCode: string, mode: "MANUAL" | "AUTO" = "MANUAL") {
  return prisma.$transaction(async (tx) => {
    const event = await activeEvent(tx);
    const stage = event.activeStage as StageNumber | null;
    if (!stage || event.currentPhase !== `STAGE_${stage}` || !event.globalCutoffTime || Date.now() >= event.globalCutoffTime.getTime()) throw new HttpError(409, "There is no active stage to start.", "STAGE_NOT_ACTIVE");
    const team = await teamInTx(tx, teamCode);
    const key = keyFor(stage);
    const record = team.stages.find((row) => row.stage === stage);
    if (!record?.puzzleId || !record.locationId) throw new HttpError(409, "Your team has not been pre-allocated for this stage.", "NOT_ALLOCATED");
    if (record.startedAt) return { ok: true, alreadyStarted: true, stageStartedAt: record.startedAt.toISOString(), view: createTeamView(team, event, await tx.puzzle.findUnique({ where: { puzzleId: record.puzzleId } }), await tx.location.findUnique({ where: { locationId: record.locationId } })) };
    const now = new Date();
    const buffer = event.bufferEndTime ?? now;
    const startedAt = mode === "AUTO" || now >= buffer ? buffer : now;
    const startMode = mode === "AUTO" || now >= buffer ? "AUTO" : "MANUAL";
    await tx.teamStage.update({ where: { teamCode_stage: { teamCode, stage } }, data: { startedAt, startMode, version: { increment: 1 } } });
    await tx.team.update({ where: { teamCode }, data: { version: { increment: 1 } } });
    await projectAndEnqueueTeam(tx, teamCode, "TEAM");
    return { ok: true, alreadyStarted: false, stageStartedAt: startedAt.toISOString(), startMode, stage: key };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function submitPuzzle(teamCode: string, answerRaw: unknown) {
  const answer = typeof answerRaw === "string" ? answerRaw.trim().toLowerCase() : "";
  if (!answer || answer.length > 300) throw new HttpError(400, "Enter a puzzle answer.", "INVALID_ANSWER");
  return prisma.$transaction(async (tx) => {
    const event = await activeEvent(tx); const stage = event.activeStage as StageNumber | null;
    if (!stage || event.currentPhase !== `STAGE_${stage}` || !event.globalCutoffTime || Date.now() >= event.globalCutoffTime.getTime()) throw new HttpError(409, "This stage has ended. Puzzle submissions are closed.", "STAGE_CLOSED");
    const team = await teamInTx(tx, teamCode); const record = team.stages.find((row) => row.stage === stage);
    if (!record?.startedAt) throw new HttpError(409, "Start your stage before submitting a puzzle answer.", "STAGE_NOT_STARTED");
    if (record.puzzleSolvedAt) return { correct: true, alreadySolved: true, points: Number(record.points) };
    if (!record.puzzleId) throw new HttpError(409, "Your team has not been allocated a puzzle.", "NOT_ALLOCATED");
    const puzzle = await tx.puzzle.findUnique({ where: { puzzleId: record.puzzleId } });
    if (!puzzle) throw new HttpError(409, "Your assigned puzzle is unavailable.", "PUZZLE_MISSING");
    const normalize = (value: string) => value.toLocaleLowerCase().trim().replace(/[\p{P}\p{S}]/gu, "").replace(/\s+/g, " ");
    const normalized = puzzle.acceptedAnswers.map(normalize);
    const correct = normalized.includes(normalize(answer));
    if (!correct) return { correct: false, points: Number(record.points) };
    const now = new Date(); const partial = 5;
    const delta = partial - Number(record.points);
    await tx.teamStage.update({ where: { teamCode_stage: { teamCode, stage } }, data: { puzzleSolvedAt: now, points: partial, version: { increment: 1 } } });
    await tx.team.update({ where: { teamCode }, data: { totalScore: { increment: delta }, version: { increment: 1 } } });
    const view = await projectAndEnqueueTeam(tx, teamCode, "TEAM");
    return { correct: true, points: partial, view };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function submitLocationCode(teamCode: string, codeRaw: unknown) {
  const code = typeof codeRaw === "string" ? codeRaw.trim().toUpperCase() : "";
  if (!/^[A-Z0-9]{3,6}$/.test(code)) throw new HttpError(400, "Enter the location code.", "INVALID_CODE");
  return prisma.$transaction(async (tx) => {
    const event = await activeEvent(tx); const stage = event.activeStage as StageNumber | null;
    if (!stage || event.currentPhase !== `STAGE_${stage}` || !event.globalCutoffTime || Date.now() >= event.globalCutoffTime.getTime()) throw new HttpError(409, "This stage has ended. Code submissions are closed.", "STAGE_CLOSED");
    const team = await teamInTx(tx, teamCode); const record = team.stages.find((row) => row.stage === stage);
    if (!record?.startedAt) throw new HttpError(409, "Start your stage before submitting a location code.", "STAGE_NOT_STARTED");
    if (!record.puzzleSolvedAt) throw new HttpError(409, "Solve your assigned puzzle before entering a location code.", "PUZZLE_NOT_SOLVED");
    if (record.codeEnteredAt) throw new HttpError(409, "Your team has already completed this stage.", "ALREADY_COMPLETED");
    if (!record.locationId) throw new HttpError(409, "Your team has no assigned location.", "NOT_ALLOCATED");
    const location = await tx.location.findUnique({ where: { locationId: record.locationId } });
    if (!location || location.stage !== stage || code !== location.displayCode) return { correct: false };
    const now = new Date(); const elapsedSec = Math.max(0, Math.floor((now.getTime() - record.startedAt.getTime()) / 1000));
    const transitSeconds = Math.max(0, Math.floor((now.getTime() - record.puzzleSolvedAt.getTime()) / 1000));
    const config = await tx.eventConfig.findUnique({ where: { eventId } });
    const fastClaimFlag = transitSeconds < Math.max(config?.minimumTransitSec ?? 20, location.minTransitSeconds);
    const points = 10;
    const delta = points - Number(record.points);
    await tx.teamStage.update({ where: { teamCode_stage: { teamCode, stage } }, data: { codeEnteredAt: now, elapsedSec, points, fastClaimFlag, version: { increment: 1 } } });
    await tx.team.update({ where: { teamCode }, data: { totalScore: { increment: delta }, totalElapsedSec: { increment: elapsedSec }, version: { increment: 1 } } });
    const view = await projectAndEnqueueTeam(tx, teamCode, "TEAM");
    return { correct: true, points, fastClaimFlag, view };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
