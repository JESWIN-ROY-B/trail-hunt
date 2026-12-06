import { BASE_POINTS, PARTIAL_POINTS, type EventState, type GameTeamDto, type StageKey, type StageNumber, type TeamStageDto, type TeamView } from "@trailhunt/shared";
import type { Event, Location, Puzzle, Prisma, Team, TeamStage } from "@prisma/client";

export function round2(value: number) { return Math.round((value + Number.EPSILON) * 100) / 100; }
export function scoreStage(stage: StageNumber, startedAt: Date, codeAt: Date, durationSec: number) {
  const elapsedSec = Math.max(0, Math.floor((codeAt.getTime() - startedAt.getTime()) / 1000));
  const speedBonus = Math.min(50, round2(50 * Math.max(0, (durationSec - elapsedSec) / durationSec)));
  return { elapsedSec, speedBonus, points: round2(BASE_POINTS[stage] + speedBonus) };
}
export function phaseStage(phase: Event["currentPhase"]): StageNumber | null {
  if (phase === "STAGE_1") return 1;
  if (phase === "STAGE_2") return 2;
  if (phase === "STAGE_3") return 3;
  return null;
}
export function keyFor(stage: StageNumber): StageKey { return String(stage) as StageKey; }
export function eventDto(event: Event): EventState {
  return { id: event.id, currentPhase: event.currentPhase, activeStage: phaseStage(event.currentPhase), stageLaunchTime: event.stageLaunchTime?.toISOString() ?? null, bufferEndTime: event.bufferEndTime?.toISOString() ?? null, globalCutoffTime: event.globalCutoffTime?.toISOString() ?? null, stageDurationSec: event.stageDurationSec, bufferDurationSec: event.bufferDurationSec, breakMessage: event.breakMessage, version: event.version };
}
export function emptyStageDto(stage: StageNumber): TeamStageDto { return { stage, puzzleId: null, locationId: null, startedAt: null, startMode: null, puzzleSolvedAt: null, codeEnteredAt: null, elapsedSec: null, points: 0, fastClaimFlag: false, version: 0 }; }
export function teamDto(team: Team & { stages?: TeamStage[] }, rank?: number): GameTeamDto {
  const stageRows = new Map((team.stages ?? []).map((row) => [row.stage, row]));
  const stages = Object.fromEntries(([1, 2, 3] as const).map((stage) => {
    const row = stageRows.get(stage);
    return [keyFor(stage), row ? { stage, puzzleId: row.puzzleId, locationId: row.locationId, startedAt: row.startedAt?.toISOString() ?? null, startMode: row.startMode, puzzleSolvedAt: row.puzzleSolvedAt?.toISOString() ?? null, codeEnteredAt: row.codeEnteredAt?.toISOString() ?? null, elapsedSec: row.elapsedSec, points: Number(row.points), fastClaimFlag: row.fastClaimFlag, reroutedFromLocationId: row.reroutedFromLocationId, version: row.version } : emptyStageDto(stage)];
  })) as Record<StageKey, TeamStageDto>;
  return { teamCode: team.teamCode, teamName: team.teamName, members: team.members, checkedIn: team.checkedIn, activeSession: Boolean(team.activeSessionHash), totalScore: Number(team.totalScore), totalElapsedSec: team.totalElapsedSec, stages, rank, createdAt: team.createdAt.toISOString() };
}
export function rankTeams<T extends { teamCode: string; totalScore: number; totalElapsedSec: number }>(teams: T[]) {
  return [...teams].sort((a, b) => b.totalScore - a.totalScore || a.totalElapsedSec - b.totalElapsedSec || a.teamCode.localeCompare(b.teamCode)).map((team, index) => ({ ...team, rank: index + 1 }));
}

export function createTeamView(team: Team & { stages: TeamStage[] }, event: Event, puzzle?: Puzzle | null, location?: Location | null, alertBanner?: string): TeamView {
  const stage = phaseStage(event.currentPhase);
  const record = stage ? team.stages.find((row) => row.stage === stage) : undefined;
  const now = Date.now();
  let status: TeamView["status"] = "WAITING";
  if (event.currentPhase.startsWith("BREAK")) status = "BREAK";
  else if (event.currentPhase === "ENDED") status = "ENDED";
  else if (event.activeStage && event.bufferEndTime && now < event.bufferEndTime.getTime()) status = "READY";
  else if (record?.codeEnteredAt) status = "COMPLETED";
  else if (record?.puzzleSolvedAt) status = "PUZZLE_SOLVED";
  else if (record?.startedAt) status = "ACTIVE";
  const view: TeamView = { teamCode: team.teamCode, teamName: team.teamName, status, activeStage: stage, cumulativeScore: Number(team.totalScore), version: record?.version ?? event.version, updatedAt: new Date().toISOString() };
  if (event.currentPhase.startsWith("BREAK")) view.breakMessage = event.breakMessage;
  if (alertBanner) view.alertBanner = alertBanner;
  if (record?.startedAt) {
    view.stageStartedAt = record.startedAt.toISOString(); view.startMode = record.startMode;
    if (puzzle) view.puzzleText = puzzle.promptText;
    if (record.puzzleSolvedAt && location) { view.puzzleSolvedAt = record.puzzleSolvedAt.toISOString(); view.directions = location.directions; view.sketchUrl = location.sketchUrl; view.canSubmitCode = true; }
    if (record.codeEnteredAt) { view.stageCompleted = true; view.codeEnteredAt = record.codeEnteredAt.toISOString(); view.stagePoints = Number(record.points); view.canSubmitCode = false; }
  }
  return view;
}
export async function loadTeamView(tx: Prisma.TransactionClient | PrismaClientLike, teamCode: string, event: Event): Promise<TeamView> {
  const team = await tx.team.findUnique({ where: { teamCode }, include: { stages: true } });
  if (!team) throw new Error("Team missing while projecting safe view");
  const stage = phaseStage(event.currentPhase);
  const row = stage ? team.stages.find((item) => item.stage === stage) : undefined;
  const puzzle = row?.puzzleId ? await tx.puzzle.findUnique({ where: { puzzleId: row.puzzleId } }) : null;
  const location = row?.locationId ? await tx.location.findUnique({ where: { locationId: row.locationId } }) : null;
  return createTeamView(team, event, puzzle, location);
}
type PrismaClientLike = Pick<Prisma.TransactionClient, "team" | "puzzle" | "location">;
export function validateStage(input: unknown): StageNumber {
  const stage = Number(input);
  if (stage !== 1 && stage !== 2 && stage !== 3) throw new Error("Choose Stage 1, 2, or 3");
  return stage;
}
export function allocateBalanced(teamCodes: string[], locations: Location[], puzzles: Puzzle[]) {
  const result = new Map<string, Array<{ stage: StageNumber; locationId: string; puzzleId: string }>>();
  const sortedTeams = [...teamCodes].sort((a, b) => a.localeCompare(b));
  for (const stage of [1, 2, 3] as const) {
    const pairs = locations.filter((location) => location.stage === stage && location.status === "ACTIVE").flatMap((location) => puzzles.filter((puzzle) => puzzle.stage === stage && puzzle.locationId === location.locationId).map((puzzle) => ({ locationId: location.locationId, puzzleId: puzzle.puzzleId })));
    if (!pairs.length && sortedTeams.length) throw new Error(`No active location with a linked puzzle for Stage ${stage}`);
    sortedTeams.forEach((teamCode, index) => { const current = result.get(teamCode) ?? []; current.push({ stage, ...pairs[index % pairs.length] }); result.set(teamCode, current); });
  }
  return result;
}
