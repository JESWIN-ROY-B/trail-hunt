import { HttpError } from "@/lib/http";
import { teamRef } from "@/lib/game/store";
import type { GameTeam } from "@/types/game";

export async function validateTeamSession(teamCodeInput: unknown, sessionIdInput: unknown): Promise<GameTeam> {
  const teamCode = typeof teamCodeInput === "string" ? teamCodeInput.trim().toUpperCase() : "";
  const sessionId = typeof sessionIdInput === "string" ? sessionIdInput : "";
  if (!teamCode || !sessionId) throw new HttpError(400, "Team code and session ID are required");
  const snap = await teamRef(teamCode).get();
  if (!snap.exists) throw new HttpError(401, "Team session is not valid");
  const team = snap.data() as GameTeam;
  if (!team.activeSessionId || team.activeSessionId !== sessionId) throw new HttpError(401, "This team session is no longer active. Contact an organizer.");
  if (!team.checkedIn) throw new HttpError(403, "This team has not checked in. Contact an organizer.");
  return team;
}
