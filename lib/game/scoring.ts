import type { StageNumber } from "@/types/game";

export const PARTIAL_POINTS: Record<StageNumber, number> = { 1: 20, 2: 40, 3: 60 };
export const BASE_POINTS: Record<StageNumber, number> = { 1: 100, 2: 200, 3: 300 };

export interface StageScoreResult {
  elapsedSec: number;
  speedBonus: number;
  points: number;
}

export function calculateStageScore(stage: StageNumber, startedAtMs: number, codeEnteredAtMs: number, stageDurationSec: number): StageScoreResult {
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(codeEnteredAtMs) || !Number.isFinite(stageDurationSec) || stageDurationSec <= 0) {
    throw new Error("Invalid scoring time inputs");
  }
  const elapsedSec = Math.max(0, Math.floor((codeEnteredAtMs - startedAtMs) / 1000));
  const speedBonus = Math.min(50, Math.round((50 * Math.max(0, (stageDurationSec - elapsedSec) / stageDurationSec)) * 100) / 100);
  const points = Math.round((BASE_POINTS[stage] + speedBonus) * 100) / 100;
  return { elapsedSec, speedBonus, points };
}

export interface RankedTeam { teamCode: string; totalScore: number; totalElapsedSec: number; }

export function rankTeams<T extends RankedTeam>(teams: T[]): Array<T & { rank: number }> {
  return [...teams]
    .sort((a, b) => b.totalScore - a.totalScore || a.totalElapsedSec - b.totalElapsedSec || a.teamCode.localeCompare(b.teamCode))
    .map((team, index) => ({ ...team, rank: index + 1 }));
}
