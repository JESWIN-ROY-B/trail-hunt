export type StageNumber = 1 | 2 | 3;
export type EventPhase = "LOBBY" | "STAGE_1" | "BREAK_1" | "STAGE_2" | "BREAK_2" | "STAGE_3" | "ENDED";
export type StageKey = "1" | "2" | "3";
export type StartMode = "MANUAL" | "AUTO";
export type LocationStatus = "ACTIVE" | "DISABLED";
export type TimestampValue = Date | { seconds: number; nanoseconds?: number; toDate?: () => Date } | null;

export interface EventState {
  currentPhase: EventPhase;
  activeStage: StageNumber | null;
  stageLaunchTime: TimestampValue;
  bufferEndTime: TimestampValue;
  globalCutoffTime: TimestampValue;
  stageDurationSec: number;
  bufferDurationSec: number;
  breakMessage: string;
}

export interface PrivateLocation {
  locationId: string;
  stage: StageNumber;
  name: string;
  displayCode: string;
  directions: string;
  sketchUrl: string;
  minTransitSeconds: number;
  status: LocationStatus;
  isBackup: boolean;
}

export interface PrivatePuzzle {
  puzzleId: string;
  stage: StageNumber;
  locationId: string;
  promptText: string;
  acceptedAnswers: string[];
}

export interface TeamStage {
  puzzleId: string;
  locationId: string;
  startedAt: TimestampValue;
  startMode: StartMode | null;
  puzzleSolvedAt: TimestampValue;
  codeEnteredAt: TimestampValue;
  elapsedSec: number | null;
  points: number;
  fastClaimFlag: boolean;
  reroutedFromLocationId?: string;
}

export interface GameTeam {
  teamCode: string;
  teamName: string;
  members: string[];
  checkedIn: boolean;
  activeSessionId: string | null;
  totalScore: number;
  totalElapsedSec: number;
  stages: Record<StageKey, TeamStage>;
  createdAt?: TimestampValue;
}

export interface TeamView {
  teamCode: string;
  teamName: string;
  status: "WAITING" | "READY" | "ACTIVE" | "PUZZLE_SOLVED" | "COMPLETED" | "BREAK" | "ENDED";
  activeStage: StageNumber | null;
  stageStartedAt?: TimestampValue;
  startMode?: StartMode | null;
  puzzleText?: string;
  directions?: string;
  sketchUrl?: string;
  puzzleSolvedAt?: TimestampValue;
  canSubmitCode?: boolean;
  stageCompleted?: boolean;
  codeEnteredAt?: TimestampValue;
  stagePoints?: number;
  cumulativeScore: number;
  alertBanner?: string;
  breakMessage?: string;
  updatedAt?: TimestampValue;
}

export interface AllocationInputTeam { teamCode: string; }
export interface StageAllocation { puzzleId: string; locationId: string; }
export type TeamAllocation = Record<StageKey, StageAllocation>;

export const STAGES: readonly StageNumber[] = [1, 2, 3];
export const STAGE_KEYS: readonly StageKey[] = ["1", "2", "3"];
