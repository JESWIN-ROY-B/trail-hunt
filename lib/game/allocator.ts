import type { AllocationInputTeam, PrivateLocation, PrivatePuzzle, StageAllocation, StageKey, TeamAllocation } from "@/types/game";
import { STAGE_KEYS } from "@/types/game";

export function buildBalancedAllocations(
  teams: AllocationInputTeam[],
  locations: PrivateLocation[],
  puzzles: PrivatePuzzle[],
): Record<string, TeamAllocation> {
  const sortedTeams = [...teams].sort((a, b) => a.teamCode.localeCompare(b.teamCode));
  const result: Record<string, TeamAllocation> = {};
  const pairsByStage = new Map<StageKey, StageAllocation[]>();

  for (const stageKey of STAGE_KEYS) {
    const stage = Number(stageKey) as 1 | 2 | 3;
    const active = locations.filter((location) => location.stage === stage && location.status === "ACTIVE").sort((a, b) => a.locationId.localeCompare(b.locationId));
    const pairs = active.flatMap((location) => puzzles
      .filter((puzzle) => puzzle.stage === stage && puzzle.locationId === location.locationId)
      .sort((a, b) => a.puzzleId.localeCompare(b.puzzleId))
      .map((puzzle) => ({ puzzleId: puzzle.puzzleId, locationId: location.locationId })));
    if (active.length === 0 || pairs.length === 0) throw new Error(`Stage ${stage} needs an active location with at least one linked puzzle`);
    pairsByStage.set(stageKey, pairs);
  }

  sortedTeams.forEach((team, teamIndex) => {
    const allocation = {} as TeamAllocation;
    for (const stageKey of STAGE_KEYS) {
      const pairs = pairsByStage.get(stageKey)!;
      allocation[stageKey] = pairs[teamIndex % pairs.length];
    }
    result[team.teamCode] = allocation;
  });
  return result;
}
