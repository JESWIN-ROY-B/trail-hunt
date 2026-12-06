import type { GameTeam } from "@/types/game";
import { rankTeams } from "@/lib/game/scoring";
import { stageKey, timestampMs } from "@/lib/game/time";

function cell(value: string | number | boolean | null | undefined): string {
  const raw = value == null ? "" : String(value);
  return `"${raw.replaceAll('"', '""')}"`;
}
function time(value: unknown): string {
  const ms = timestampMs(value as never);
  return ms === null ? "" : new Date(ms).toISOString();
}

export function buildResultsCsv(teams: GameTeam[]): string {
  const headers = ["Rank", "Team Code", "Team Name", "Checked In", "Device Locked", ...[1, 2, 3].flatMap((stage) => [`Stage ${stage} Start Time`, `Stage ${stage} Start Mode`, `Stage ${stage} Puzzle Solve Time`, `Stage ${stage} Code Entry Time`, `Stage ${stage} Points`, `Stage ${stage} Fast Claim Flag`]), "Cumulative Score", "Total Elapsed Time (sec)"];
  const ranked = rankTeams(teams);
  const rows = ranked.map((team) => [team.rank, team.teamCode, team.teamName, team.checkedIn, Boolean(team.activeSessionId), ...[1, 2, 3].flatMap((stage) => {
    const record = team.stages[stageKey(stage as 1 | 2 | 3)];
    return [time(record?.startedAt), record?.startMode ?? "", time(record?.puzzleSolvedAt), time(record?.codeEnteredAt), record?.points ?? 0, record?.fastClaimFlag ?? false];
  }), team.totalScore, team.totalElapsedSec].map(cell).join(","));
  return [headers.map(cell).join(","), ...rows].join("\r\n");
}
