import type { EventState, GameTeam, PrivateLocation, PrivatePuzzle, StageNumber, TeamView } from "@/types/game";
import { stageKey, timestampMs } from "@/lib/game/time";

export function createTeamView(
  team: GameTeam,
  event: EventState,
  puzzle?: PrivatePuzzle,
  location?: PrivateLocation,
  alertBanner?: string,
): TeamView {
  const stage = event.activeStage;
  const key = stage ? stageKey(stage) : null;
  const record = key ? team.stages[key] : undefined;
  const stageStart = record?.startedAt ?? null;
  const solvedAt = record?.puzzleSolvedAt ?? null;
  const codeAt = record?.codeEnteredAt ?? null;
  let status: TeamView["status"] = "WAITING";
  if (event.currentPhase.startsWith("BREAK")) status = "BREAK";
  else if (event.currentPhase === "ENDED") status = "ENDED";
  else if (!team.checkedIn) status = "WAITING";
  else if (event.activeStage && timestampMs(event.bufferEndTime) !== null && Date.now() < (timestampMs(event.bufferEndTime) ?? 0)) status = "READY";
  else if (stageStart && codeAt) status = "COMPLETED";
  else if (stageStart && solvedAt) status = "PUZZLE_SOLVED";
  else if (stageStart) status = "ACTIVE";

  const view: TeamView = {
    teamCode: team.teamCode,
    teamName: team.teamName,
    status,
    activeStage: stage,
    cumulativeScore: team.totalScore,
    updatedAt: new Date(),
  };
  if (event.currentPhase.startsWith("BREAK")) view.breakMessage = event.breakMessage;
  if (alertBanner) view.alertBanner = alertBanner;
  if (stageStart) {
    view.stageStartedAt = stageStart;
    view.startMode = record?.startMode ?? null;
    if (puzzle?.promptText) view.puzzleText = puzzle.promptText;
    if (solvedAt && location) {
      view.puzzleSolvedAt = solvedAt;
      view.directions = location.directions;
      view.sketchUrl = location.sketchUrl;
      view.canSubmitCode = true;
    }
    if (codeAt) {
      view.stageCompleted = true;
      view.codeEnteredAt = codeAt;
      view.stagePoints = record?.points ?? 0;
      view.canSubmitCode = false;
    }
  }
  return view;
}

export function emptyTeamStage(): GameTeam["stages"]["1"] {
  return { puzzleId: "", locationId: "", startedAt: null, startMode: null, puzzleSolvedAt: null, codeEnteredAt: null, elapsedSec: null, points: 0, fastClaimFlag: false };
}

export function stageDefaults(stage: StageNumber) {
  return { stage, partialPoints: stage === 1 ? 20 : stage === 2 ? 40 : 60 };
}
