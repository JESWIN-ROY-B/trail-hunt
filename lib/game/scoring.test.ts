import { describe, expect, it } from "vitest";
import { buildBalancedAllocations } from "@/lib/game/allocator";
import { calculateStageScore, PARTIAL_POINTS, rankTeams } from "@/lib/game/scoring";
import type { PrivateLocation, PrivatePuzzle } from "@/types/game";

describe("scoring", () => {
  it("awards partial stage credit exactly", () => {
    expect(PARTIAL_POINTS).toEqual({ 1: 20, 2: 40, 3: 60 });
  });
  it("adds a capped two-decimal speed bonus", () => {
    expect(calculateStageScore(2, 0, 600_000, 1800)).toEqual({ elapsedSec: 600, speedBonus: 33.33, points: 233.33 });
    expect(calculateStageScore(1, 0, 0, 1800).speedBonus).toBe(50);
    expect(calculateStageScore(3, 0, 1_800_000, 1800).speedBonus).toBe(0);
  });
  it("ranks by score then lowest cumulative elapsed time", () => {
    expect(rankTeams([{ teamCode: "TH-2", totalScore: 100, totalElapsedSec: 60 }, { teamCode: "TH-1", totalScore: 100, totalElapsedSec: 30 }]).map((t) => t.teamCode)).toEqual(["TH-1", "TH-2"]);
  });
});

describe("balanced allocation", () => {
  it("assigns teams evenly across active linked location-puzzle pairs", () => {
    const locations: PrivateLocation[] = [1, 2].map((n) => ({ locationId: `L${n}`, stage: 1, name: `Location ${n}`, displayCode: `ABCD0${n}`, directions: "", sketchUrl: "", minTransitSeconds: 60, status: "ACTIVE", isBackup: false }));
    const puzzles: PrivatePuzzle[] = locations.map((location) => ({ puzzleId: `P${location.locationId}`, stage: 1, locationId: location.locationId, promptText: "", acceptedAnswers: ["yes"] }));
    const allocation = buildBalancedAllocations(["A", "B", "C", "D"].map((teamCode) => ({ teamCode })), [1, 2, 3].flatMap((stage) => locations.map((location) => ({ ...location, stage: stage as 1 | 2 | 3 }))), [1, 2, 3].flatMap((stage) => puzzles.map((puzzle) => ({ ...puzzle, stage: stage as 1 | 2 | 3 }))));
    const stage1 = Object.values(allocation).map((a) => a["1"].locationId);
    expect(stage1.filter((id) => id === "L1")).toHaveLength(2);
    expect(stage1.filter((id) => id === "L2")).toHaveLength(2);
  });
});
