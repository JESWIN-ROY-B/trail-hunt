import type { StageNumber, TimestampValue } from "@/types/game";

export function timestampMs(value: TimestampValue | undefined): number | null {
  if (value == null) return null;
  if (value instanceof Date) return value.getTime();
  if (typeof value.toDate === "function") return value.toDate().getTime();
  if (typeof value.seconds === "number") return value.seconds * 1000 + Math.floor((value.nanoseconds ?? 0) / 1_000_000);
  return null;
}

export function stageKey(stage: StageNumber): "1" | "2" | "3" {
  return String(stage) as "1" | "2" | "3";
}

export function stageFromPhase(phase: string): StageNumber | null {
  if (phase === "STAGE_1") return 1;
  if (phase === "STAGE_2") return 2;
  if (phase === "STAGE_3") return 3;
  return null;
}
