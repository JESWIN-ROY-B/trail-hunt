import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import type { EventState, GameTeam, PrivateLocation, PrivatePuzzle, StageNumber, TeamView } from "@/types/game";
import { createTeamView } from "@/lib/game/views";
import { stageKey } from "@/lib/game/time";

export const eventRef = () => getAdminDb().collection("event_state").doc("global");
export const teamRef = (teamCode: string) => getAdminDb().collection("teams").doc(teamCode);
export const viewRef = (teamCode: string) => getAdminDb().collection("team_views").doc(teamCode);
export const locationRef = (locationId: string) => getAdminDb().collection("locations_private").doc(locationId);
export const puzzleRef = (puzzleId: string) => getAdminDb().collection("puzzles_private").doc(puzzleId);

export function defaultEventState(): EventState {
  return { currentPhase: "LOBBY", activeStage: null, stageLaunchTime: null, bufferEndTime: null, globalCutoffTime: null, stageDurationSec: 1800, bufferDurationSec: 120, breakMessage: "Take a breather, refill your water, and get ready for the next trail." };
}

export async function getEventState(): Promise<EventState> {
  const snap = await eventRef().get();
  return snap.exists ? { ...defaultEventState(), ...(snap.data() as Partial<EventState>) } : defaultEventState();
}

export async function publishTeamView(team: GameTeam, event?: EventState, alertBanner?: string): Promise<TeamView> {
  const state = event ?? await getEventState();
  const stage = state.activeStage;
  let puzzle: PrivatePuzzle | undefined;
  let location: PrivateLocation | undefined;
  if (stage) {
    const record = team.stages[stageKey(stage)];
    if (record?.puzzleId) {
      const snap = await puzzleRef(record.puzzleId).get();
      if (snap.exists) puzzle = snap.data() as PrivatePuzzle;
    }
    if (record?.locationId) {
      const snap = await locationRef(record.locationId).get();
      if (snap.exists) location = snap.data() as PrivateLocation;
    }
  }
  const view = createTeamView(team, state, puzzle, location, alertBanner);
  await viewRef(team.teamCode).set({ ...view, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  return view;
}

export function stageRecord(team: GameTeam, stage: StageNumber) {
  return team.stages[stageKey(stage)];
}

export function readTimestamp(value: unknown): Timestamp | null {
  if (!value) return null;
  if (value instanceof Timestamp) return value;
  if (value instanceof Date) return Timestamp.fromDate(value);
  if (typeof value === "object" && value !== null && "seconds" in value) {
    const data = value as { seconds: number; nanoseconds?: number };
    return new Timestamp(data.seconds, data.nanoseconds ?? 0);
  }
  return null;
}
