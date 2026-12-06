export type StageNumber = 1 | 2 | 3;
export type StageKey = "1" | "2" | "3";
export type EventPhase = "LOBBY" | "STAGE_1" | "BREAK_1" | "STAGE_2" | "BREAK_2" | "STAGE_3" | "ENDED";
export type StartMode = "MANUAL" | "AUTO";
export type LocationStatus = "ACTIVE" | "DISABLED";
export type TeamViewStatus = "WAITING" | "READY" | "ACTIVE" | "PUZZLE_SOLVED" | "COMPLETED" | "BREAK" | "ENDED";

export interface EventState {
  id: string;
  currentPhase: EventPhase;
  activeStage: StageNumber | null;
  stageLaunchTime: string | null;
  bufferEndTime: string | null;
  globalCutoffTime: string | null;
  stageDurationSec: number;
  bufferDurationSec: number;
  breakMessage: string;
  version: number;
}

export interface LocationDto {
  locationId: string;
  stage: StageNumber;
  name: string;
  displayCode?: string;
  directions: string;
  sketchUrl: string;
  minTransitSeconds: number;
  status: LocationStatus;
  isBackup: boolean;
}
export interface PuzzleDto { puzzleId: string; stage: StageNumber; locationId: string; promptText: string; acceptedAnswers?: string[]; }
export interface TeamStageDto {
  stage: StageNumber;
  puzzleId: string | null;
  locationId: string | null;
  startedAt: string | null;
  startMode: StartMode | null;
  puzzleSolvedAt: string | null;
  codeEnteredAt: string | null;
  elapsedSec: number | null;
  points: number;
  fastClaimFlag: boolean;
  reroutedFromLocationId?: string | null;
  version: number;
}
export interface GameTeamDto {
  teamCode: string;
  teamName: string;
  members: string[];
  checkedIn: boolean;
  activeSession: boolean;
  totalScore: number;
  totalElapsedSec: number;
  stages: Record<StageKey, TeamStageDto>;
  rank?: number;
  createdAt?: string;
}
export interface TeamView {
  teamCode: string;
  teamName: string;
  status: TeamViewStatus;
  activeStage: StageNumber | null;
  stageStartedAt?: string | null;
  startMode?: StartMode | null;
  puzzleText?: string;
  directions?: string;
  sketchUrl?: string;
  puzzleSolvedAt?: string | null;
  canSubmitCode?: boolean;
  stageCompleted?: boolean;
  codeEnteredAt?: string | null;
  stagePoints?: number;
  cumulativeScore: number;
  alertBanner?: string;
  breakMessage?: string;
  version: number;
  updatedAt: string;
}
export interface AdminSnapshot {
  event: EventState;
  teams: GameTeamDto[];
  locations: LocationDto[];
  puzzles: PuzzleDto[];
}

export type RealtimeEventType =
  | "event.phase.changed" | "stage.launched" | "stage.ended"
  | "team.view.updated" | "team.score.updated" | "team.checkin.changed"
  | "team.session.reset" | "team.assignment.rerouted" | "location.status.changed"
  | "admin.dashboard.updated";
export interface RealtimeEnvelope<T = unknown> {
  eventId: string;
  type: RealtimeEventType;
  schemaVersion: 1;
  occurredAt: string;
  eventScope: string;
  resourceId: string;
  resourceVersion: number;
  actorType: "SYSTEM" | "TEAM" | "ADMIN";
  payload: T;
}
export interface RealtimeSubscribeRequest { resource: "event" | "stage" | "team" | "admin"; eventId?: string; stage?: StageNumber; teamCode?: string; }
export interface RealtimeAck<T = unknown> { ok: boolean; data?: T; error?: string; }
export interface ApiError { error: string; code?: string; }

export const STAGES: readonly StageNumber[] = [1, 2, 3];
export const STAGE_KEYS: readonly StageKey[] = ["1", "2", "3"];
export const PARTIAL_POINTS: Record<StageNumber, number> = { 1: 20, 2: 40, 3: 60 };
export const BASE_POINTS: Record<StageNumber, number> = { 1: 100, 2: 200, 3: 300 };
