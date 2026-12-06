"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { signInWithCustomToken, signOut } from "firebase/auth";
import { collection, doc, onSnapshot } from "firebase/firestore";
import { getClientAuth, getClientDb, isFirebaseWebConfigured } from "@/lib/firebase/client";
import { rankTeams } from "@/lib/game/scoring";
import { timestampMs } from "@/lib/game/time";
import type { EventState, GameTeam, PrivateLocation, PrivatePuzzle, StageNumber } from "@/types/game";
import { TrailMark } from "@/components/TrailMark";

type Tab = "remote" | "teams" | "locations" | "setup";
const defaultEvent: EventState = { currentPhase: "LOBBY", activeStage: null, stageLaunchTime: null, bufferEndTime: null, globalCutoffTime: null, stageDurationSec: 1800, bufferDurationSec: 120, breakMessage: "Take a breather, refill your water, and get ready for the next trail." };
const emptyTeam: GameTeam["stages"]["1"] = { puzzleId: "", locationId: "", startedAt: null, startMode: null, puzzleSolvedAt: null, codeEnteredAt: null, elapsedSec: null, points: 0, fastClaimFlag: false };

async function api<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  const data = await response.json().catch(() => ({})) as { error?: string } & T;
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}
function ms(value: unknown): number | null { return timestampMs(value as never); }
function formatDate(value: unknown): string { const n = ms(value); return n === null ? "—" : new Date(n).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }); }
function clock(seconds: number) { const n = Math.max(0, Math.floor(seconds)); return `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`; }
function stageTitle(phase: string) { return phase.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function stageRecord(team: GameTeam, stage: StageNumber) { return team.stages[String(stage) as "1" | "2" | "3"] ?? emptyTeam; }

export function AdminDashboard() {
  const [tab, setTab] = useState<Tab>("remote");
  const [event, setEvent] = useState<EventState>(defaultEvent);
  const [teams, setTeams] = useState<GameTeam[]>([]);
  const [locations, setLocations] = useState<PrivateLocation[]>([]);
  const [puzzles, setPuzzles] = useState<PrivatePuzzle[]>([]);
  const [connected, setConnected] = useState(false);
  const [issue, setIssue] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [bufferMinutes, setBufferMinutes] = useState(2);
  const [stageMinutes, setStageMinutes] = useState(30);
  const [search, setSearch] = useState("");
  const [filterStage, setFilterStage] = useState<"all" | "1" | "2" | "3">("all");
  const [newTeamName, setNewTeamName] = useState("");
  const [newTeamCode, setNewTeamCode] = useState("");
  const [newMembers, setNewMembers] = useState("");
  const [locationDraft, setLocationDraft] = useState({ locationId: "", stage: "1", name: "", displayCode: "", directions: "", sketchUrl: "", minTransitSeconds: "60", isBackup: false });
  const [puzzleDraft, setPuzzleDraft] = useState({ puzzleId: "", stage: "1", locationId: "", promptText: "", acceptedAnswers: "" });
  const [locationImport, setLocationImport] = useState("");
  const [puzzleImport, setPuzzleImport] = useState("");
  const [teamImport, setTeamImport] = useState("");

  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(id); }, []);

  const updateNotice = (message: string) => { setNotice(message); window.setTimeout(() => setNotice(""), 5000); };
  const run = useCallback(async (label: string, work: () => Promise<unknown>) => {
    setBusy(true); setIssue(""); setNotice("");
    try { const result = await work(); updateNotice(label); return result; }
    catch (error) { const message = error instanceof Error ? error.message : "Action failed"; setIssue(message); return null; }
    finally { setBusy(false); }
  }, []);

  useEffect(() => {
    let stopped = false;
    let unsubscribers: Array<() => void> = [];
    async function connect() {
      try {
        const snapshot = await api<{ event: EventState; teams: GameTeam[]; locations: PrivateLocation[]; puzzles: PrivatePuzzle[]; firebaseCustomToken: string }>("/api/admin/dashboard");
        if (stopped) return;
        setEvent({ ...defaultEvent, ...snapshot.event }); setTeams(snapshot.teams); setLocations(snapshot.locations); setPuzzles(snapshot.puzzles);
        if (!isFirebaseWebConfigured) throw new Error("Firebase Web settings are missing; admin API reads work, but live Firestore subscriptions are unavailable.");
        const auth = getClientAuth(); const db = getClientDb();
        if (!auth || !db) throw new Error("Firebase client is not configured.");
        await signInWithCustomToken(auth, snapshot.firebaseCustomToken);
        if (stopped) return;
        const stopEvent = onSnapshot(doc(db, "event_state", "global"), (snap) => { if (snap.exists()) setEvent({ ...defaultEvent, ...(snap.data() as Partial<EventState>) }); setConnected(true); setIssue(""); }, (error) => { setConnected(false); setIssue(error.message); });
        const stopTeams = onSnapshot(collection(db, "teams"), (snap) => { setTeams(snap.docs.map((item) => item.data() as GameTeam)); setConnected(true); }, (error) => { setConnected(false); setIssue(error.message); });
        const stopLocations = onSnapshot(collection(db, "locations_private"), (snap) => { setLocations(snap.docs.map((item) => item.data() as PrivateLocation)); setConnected(true); }, (error) => { setConnected(false); setIssue(error.message); });
        const stopPuzzles = onSnapshot(collection(db, "puzzles_private"), (snap) => { setPuzzles(snap.docs.map((item) => item.data() as PrivatePuzzle)); setConnected(true); }, (error) => { setConnected(false); setIssue(error.message); });
        unsubscribers = [stopEvent, stopTeams, stopLocations, stopPuzzles];
      } catch (error) {
        if (!stopped) { setConnected(false); setIssue(error instanceof Error ? error.message : "Could not connect to the live dashboard."); }
      }
    }
    void connect();
    return () => { stopped = true; unsubscribers.forEach((stop) => stop()); };
  }, []);

  const rankedTeams = useMemo(() => rankTeams(teams), [teams]);
  const visibleTeams = rankedTeams.filter((team) => {
    const textMatch = `${team.teamCode} ${team.teamName}`.toLowerCase().includes(search.toLowerCase());
    const stageMatch = filterStage === "all" || Boolean(stageRecord(team, Number(filterStage) as StageNumber).puzzleId);
    return textMatch && stageMatch;
  });
  const secondsLeft = ms(event.globalCutoffTime) === null ? null : Math.max(0, Math.ceil(((ms(event.globalCutoffTime) ?? now) - now) / 1000));
  const launchSeconds = ms(event.bufferEndTime) === null ? null : Math.max(0, Math.ceil(((ms(event.bufferEndTime) ?? now) - now) / 1000));

  async function stageAction(action: "launch" | "endStage" | "endEvent", stage?: number) {
    if (action === "endEvent" && !window.confirm("End the expedition for every team? This cannot be undone.")) return;
    if (action === "endStage" && !window.confirm("End the current stage and open the break screen for participants?")) return;
    await run(action === "launch" ? `Stage ${stage} launched.` : action === "endStage" ? "Stage ended. Break screen is live." : "Expedition ended.", () => api("/api/admin/stage-control", { action, stage, bufferDurationSec: Math.round(bufferMinutes * 60), stageDurationSec: Math.round(stageMinutes * 60) }));
  }

  async function setCheckin(team: GameTeam, checkedIn: boolean) {
    await run(`${team.teamCode} check-in updated.`, () => api("/api/admin/teams", { action: "checkin", teamCode: team.teamCode, checkedIn }));
  }
  async function registerTeam(eventSubmit: FormEvent<HTMLFormElement>) {
    eventSubmit.preventDefault();
    const result = await run("Team registered.", () => api<{ teamCode: string }>("/api/admin/teams", { action: "register", teamName: newTeamName, teamCode: newTeamCode || undefined, members: newMembers.split(",").map((name) => name.trim()).filter(Boolean), checkedIn: false }));
    if (result) { const value = result as { teamCode: string }; setNewTeamName(""); setNewTeamCode(""); setNewMembers(""); updateNotice(`Team ${value.teamCode} registered.`); }
  }
  async function saveLocation(eventSubmit: FormEvent<HTMLFormElement>) {
    eventSubmit.preventDefault();
    await run("Location saved.", () => api("/api/admin/setup/locations", { items: [{ ...locationDraft, stage: Number(locationDraft.stage), minTransitSeconds: Number(locationDraft.minTransitSeconds) }] }));
    setLocationDraft({ locationId: "", stage: "1", name: "", displayCode: "", directions: "", sketchUrl: "", minTransitSeconds: "60", isBackup: false });
  }
  async function savePuzzle(eventSubmit: FormEvent<HTMLFormElement>) {
    eventSubmit.preventDefault();
    await run("Puzzle saved.", () => api("/api/admin/setup/puzzles", { items: [{ ...puzzleDraft, stage: Number(puzzleDraft.stage), acceptedAnswers: puzzleDraft.acceptedAnswers.split("|").map((answer) => answer.trim()).filter(Boolean) }] }));
    setPuzzleDraft({ puzzleId: "", stage: "1", locationId: "", promptText: "", acceptedAnswers: "" });
  }
  async function importData(type: "locations" | "puzzles" | "teams", value: string) {
    let parsed: unknown;
    try { parsed = JSON.parse(value); }
    catch { parsed = null; }
    const endpoint = type === "teams" ? "/api/admin/teams" : `/api/admin/setup/${type}`;
    const payload = parsed !== null ? (type === "teams" ? { action: "import", items: parsed } : { items: parsed }) : (type === "teams" ? { action: "import", csv: value } : { csv: value });
    await run(`${type} import submitted.`, () => api(endpoint, payload));
  }
  async function allocate() {
    if (!window.confirm("Generate and lock a balanced allocation for every checked-in team?")) return;
    await run("Pre-allocation locked for checked-in teams.", () => api("/api/admin/allocate", {}));
  }
  async function seedData() {
    if (!window.confirm("Seed the demo teams, clues and symbolic route sketches? Existing team scores are preserved; seeded assignments are refreshed.")) return;
    await run("Demo data seeded. Review the symbolic directions before using this at a real campus.", () => api("/api/admin/seed", {}));
  }
  async function resetDevice(team: GameTeam) {
    if (!window.confirm(`Reset the active phone for ${team.teamCode}? Their current device will no longer submit.`)) return;
    await run(`${team.teamCode} device lock reset.`, () => api("/api/admin/reset-device", { teamCode: team.teamCode }));
  }
  async function disableLocation(location: PrivateLocation) {
    if (!window.confirm(`Disable ${location.name} and reroute all unclaimed Stage ${location.stage} teams to an active backup?`)) return;
    await run(`${location.name} disabled and unclaimed teams rerouted.`, () => api("/api/admin/disable-location", { locationId: location.locationId }));
  }
  async function exportCsv() {
    const response = await fetch("/api/admin/export-csv", { cache: "no-store" });
    if (!response.ok) { setIssue("CSV export failed. Your admin session may have expired."); return; }
    const url = URL.createObjectURL(await response.blob()); const anchor = document.createElement("a"); anchor.href = url; anchor.download = "trail-hunt-results.csv"; anchor.click(); URL.revokeObjectURL(url);
  }
  async function logout() {
    await api("/api/admin/logout", {});
    const auth = getClientAuth(); if (auth) await signOut(auth).catch(() => undefined);
    window.location.assign("/admin/login");
  }

  return (
    <main className="min-h-screen bg-[#f2f1e9] text-forest">
      <header className="sticky top-0 z-20 border-b border-forest/10 bg-cream/95 px-4 py-3 backdrop-blur sm:px-7">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3"><TrailMark className="h-9 w-9" /><div><div className="font-display text-xl">Trail Hunt</div><div className="eyebrow text-[9px]">Organizer field console</div></div></div>
          <div className="flex items-center gap-3"><span className={`status-pill ${connected ? "border-sage/60 bg-[#eaf0e5]" : "bg-white"}`}><span className={`h-2 w-2 rounded-full ${connected ? "bg-[#4c8a52]" : "bg-[#ba9b45]"}`} />{connected ? "Live sync" : "Connecting"}</span><button onClick={() => void logout()} className="btn-secondary px-4 py-2 text-xs">Sign out</button></div>
        </div>
      </header>
      <div className="mx-auto max-w-[1600px] px-4 py-6 sm:px-7">
        {issue && <div role="alert" className="mb-4 rounded-2xl border border-clay/30 bg-[#fbf0e9] px-5 py-3 text-sm text-[#87492c]">{issue}</div>}
        {notice && <div role="status" className="mb-4 rounded-2xl border border-sage/40 bg-[#eaf0e5] px-5 py-3 text-sm text-forest">{notice}</div>}
        <div className="mb-5 flex flex-wrap gap-2">
          {([["remote", "Stage controls"], ["teams", "Live teams"], ["locations", "Locations"], ["setup", "Setup & allocation"]] as [Tab, string][]).map(([key, title]) => <button key={key} onClick={() => setTab(key)} className={`rounded-full px-4 py-2 text-sm font-semibold transition ${tab === key ? "bg-forest text-cream" : "border border-forest/15 bg-white/70 text-forest hover:bg-sage/20"}`}>{title}</button>)}
        </div>

        {tab === "remote" && <div className="grid gap-5 xl:grid-cols-[.9fr_1.1fr]">
          <section className="journal-card p-5 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-4"><div><div className="eyebrow">Stage remote control</div><h1 className="mt-2 font-display text-3xl">{stageTitle(event.currentPhase)}</h1></div><span className="status-pill">{event.activeStage ? `Stage ${event.activeStage} active` : "No active stage"}</span></div>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <label className="rounded-2xl bg-cream p-4"><span className="eyebrow text-[9px]">Buffer · minutes</span><input className="field-input mt-2" type="number" min="0" max="15" value={bufferMinutes} onChange={(eventChange) => setBufferMinutes(Number(eventChange.target.value))} /></label>
              <label className="rounded-2xl bg-cream p-4"><span className="eyebrow text-[9px]">Stage duration · minutes</span><input className="field-input mt-2" type="number" min="1" max="120" value={stageMinutes} onChange={(eventChange) => setStageMinutes(Number(eventChange.target.value))} /></label>
            </div>
            <div className="mt-5 rounded-2xl border border-forest/10 bg-[#f8f7f0] p-5">
              <div className="flex items-center justify-between"><div><div className="eyebrow text-[9px]">{event.activeStage ? "Hard cutoff" : "Buffer countdown"}</div><div className="countdown mt-1 font-display text-4xl">{event.activeStage ? (secondsLeft === null ? "—" : clock(secondsLeft)) : (launchSeconds === null ? "—" : clock(launchSeconds))}</div></div><div className="text-right text-xs text-muted">{event.activeStage ? `Stage ${event.activeStage} of 3` : event.currentPhase === "LOBBY" ? "Ready for Stage 1" : "Waiting for next launch"}</div></div>
            </div>
            <div className="mt-5 grid gap-2 sm:grid-cols-3">{([1, 2, 3] as const).map((stage) => {
              const phase = stage === 1 ? "LOBBY" : stage === 2 ? "BREAK_1" : "BREAK_2";
              const enabled = event.currentPhase === phase;
              return <button key={stage} onClick={() => void stageAction("launch", stage)} disabled={busy || !enabled} className="btn-primary px-3 py-3 text-sm">Launch Stage {stage}</button>;
            })}</div>
            <div className="mt-3 flex flex-wrap gap-2"><button onClick={() => void stageAction("endStage")} disabled={busy || !event.activeStage} className="btn-secondary">End Stage / Start Break</button><button onClick={() => void stageAction("endEvent")} disabled={busy || event.currentPhase === "ENDED"} className="rounded-full border border-clay/30 bg-[#fbf0e9] px-5 py-3 text-sm font-semibold text-[#87492c]">End Event</button></div>
            <div className="mt-5 border-t border-forest/10 pt-4 text-xs leading-5 text-muted">Stage launches use the server's clock. Puzzle and code submissions are rejected at the cutoff even if a participant's device clock differs.</div>
          </section>
          <section className="journal-card p-5 sm:p-7"><div className="eyebrow">Live overview</div><div className="mt-4 grid gap-3 sm:grid-cols-3">{[["Teams", teams.length], ["Checked in", teams.filter((team) => team.checkedIn).length], ["Fast claims", teams.filter((team) => [1,2,3].some((stage) => stageRecord(team, stage as StageNumber).fastClaimFlag)).length]].map(([label, value]) => <div key={String(label)} className="rounded-2xl bg-cream p-4"><div className="eyebrow text-[9px]">{label}</div><div className="mt-2 font-display text-3xl">{value}</div></div>)}</div><div className="mt-5"><div className="eyebrow">Active phase</div><div className="mt-2 rounded-2xl bg-forest p-5 text-cream"><div className="font-display text-2xl">{stageTitle(event.currentPhase)}</div><p className="mt-2 text-sm leading-6 text-cream/75">{event.breakMessage}</p></div></div><div className="mt-5 flex flex-wrap gap-2"><button className="btn-secondary" onClick={() => setTab("teams")}>Open live teams</button><button className="btn-secondary" onClick={() => setTab("setup")}>Configure locations & puzzles</button></div></section>
        </div>}

        {tab === "teams" && <section className="journal-card overflow-hidden">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-forest/10 p-5 sm:p-6"><div><div className="eyebrow">Real-time standings</div><h1 className="mt-1 font-display text-3xl">Teams on the trail</h1></div><div className="flex flex-wrap gap-2"><input className="field-input w-52" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search Team Code or name" aria-label="Search teams" /><select className="field-input w-auto" value={filterStage} onChange={(e) => setFilterStage(e.target.value as typeof filterStage)} aria-label="Filter stage"><option value="all">All stages</option><option value="1">Stage 1</option><option value="2">Stage 2</option><option value="3">Stage 3</option></select><button className="btn-primary px-4 py-2 text-sm" onClick={() => void exportCsv()}>Export CSV</button></div></div>
          <div className="overflow-x-auto"><table className="min-w-[1640px] w-full border-collapse text-left text-xs"><thead className="bg-[#eef0e8] text-[10px] uppercase tracking-[.1em] text-moss"><tr><th className="sticky left-0 z-10 bg-[#eef0e8] px-3 py-3">Rank</th><th className="sticky left-12 z-10 bg-[#eef0e8] px-3 py-3">Team</th><th className="px-3 py-3">Check-in</th><th className="px-3 py-3">Device lock</th>{([1,2,3] as const).map((stage) => <th key={stage} colSpan={5} className="border-l border-forest/10 px-3 py-3">Stage {stage} · Start / Puzzle / Code / Points / Flag</th>)}<th className="border-l border-forest/10 px-3 py-3">Total</th><th className="px-3 py-3">Elapsed</th></tr></thead><tbody>{visibleTeams.map((team) => <tr key={team.teamCode} className={`border-t border-forest/8 ${[1,2,3].some((stage) => stageRecord(team, stage as StageNumber).fastClaimFlag) ? "bg-[#fbebdf]" : "hover:bg-[#f7f6ef]"}`}><td className="sticky left-0 bg-inherit px-3 py-3 font-bold">{team.rank}</td><td className="sticky left-12 bg-inherit px-3 py-3"><div className="font-bold text-forest">{team.teamCode}</div><div className="mt-1 text-muted">{team.teamName}</div></td><td className="px-3 py-3"><button onClick={() => void setCheckin(team, !team.checkedIn)} className={`rounded-full px-3 py-1 font-semibold ${team.checkedIn ? "bg-[#e6efe2] text-[#3d6744]" : "bg-[#f1eee5] text-muted"}`}>{team.checkedIn ? "Checked in" : "Waiting"}</button></td><td className="px-3 py-3"><div>{team.activeSessionId ? "Locked" : "Open"}</div>{team.activeSessionId && <button onClick={() => void resetDevice(team)} className="mt-1 text-[10px] font-semibold text-clay underline">Reset device</button>}</td>{([1,2,3] as const).map((stage) => { const record = stageRecord(team, stage); return <td key={stage} colSpan={5} className="border-l border-forest/10 px-3 py-3"><div className="leading-5"><div>Start: {formatDate(record.startedAt)}</div><div>Puzzle: {formatDate(record.puzzleSolvedAt)}</div><div>Code: {formatDate(record.codeEnteredAt)}</div><div>Points: <strong>{record.points ?? 0}</strong></div><div className={record.fastClaimFlag ? "font-bold text-[#a43f27]" : "text-muted"}>Flag: {record.fastClaimFlag ? "Review" : "—"}</div></div></td>})}<td className="border-l border-forest/10 px-3 py-3 font-bold">{team.totalScore}</td><td className="px-3 py-3">{team.totalElapsedSec}s</td></tr>)}</tbody></table></div>
          <div className="border-t border-forest/10 px-5 py-3 text-xs text-muted">Fast-claim rows are highlighted for manual review. Times use the organizer's local timezone; CSV export uses ISO timestamps.</div>
        </section>}

        {tab === "locations" && <section className="space-y-5">
          <div><div className="eyebrow">Wayfinding & safety</div><h1 className="mt-1 font-display text-3xl">Locations and kill switch</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-muted">Disabling a marker immediately reroutes unclaimed teams to an active backup location and puzzle. Already submitted codes remain scored.</p></div>
          {([1,2,3] as const).map((stage) => <div key={stage} className="journal-card overflow-hidden"><div className="border-b border-forest/10 bg-[#eef0e8] px-5 py-3"><span className="eyebrow">Stage {stage} locations</span></div><div className="divide-y divide-forest/10">{locations.filter((location) => location.stage === stage).map((location) => { const assigned = teams.filter((team) => stageRecord(team, stage).locationId === location.locationId); const completed = assigned.filter((team) => Boolean(stageRecord(team, stage).codeEnteredAt)).length; return <article key={location.locationId} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"><div><div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">{location.name}</h2><span className="text-xs text-muted">{location.locationId}</span><span className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase ${location.status === "ACTIVE" ? "bg-[#e6efe2] text-[#3d6744]" : "bg-[#f1eee5] text-muted"}`}>{location.status}</span>{location.isBackup && <span className="rounded-full bg-sage/25 px-2 py-1 text-[10px] font-bold uppercase text-moss">Backup</span>}</div><div className="mt-1 text-xs text-muted">Code <strong className="font-mono tracking-wider text-forest">{location.displayCode}</strong> · Assigned {assigned.length} · Completed {completed} · Min transit {location.minTransitSeconds}s</div></div>{location.status === "ACTIVE" && <button className="rounded-full border border-clay/25 bg-[#fbf0e9] px-4 py-2 text-xs font-semibold text-[#87492c]" onClick={() => void disableLocation(location)}>Emergency Disable & Reroute</button>}</article>; })}{locations.filter((location) => location.stage === stage).length === 0 && <p className="px-5 py-5 text-sm text-muted">No locations for this stage yet.</p>}</div></div>)}
        </section>}

        {tab === "setup" && <div className="space-y-5">
          <section className="journal-card p-5 sm:p-6"><div className="flex flex-wrap items-center justify-between gap-3"><div><div className="eyebrow">Organizer tools</div><h1 className="mt-1 font-display text-3xl">Setup & pre-allocation</h1><p className="mt-2 text-sm text-muted">Register teams, connect puzzles to locations and lock balanced assignments before launch.</p></div><div className="flex flex-wrap gap-2"><button onClick={() => void seedData()} className="btn-secondary">Seed Test Data</button><button onClick={() => void allocate()} className="btn-primary">Generate & Lock Pre-Allocation</button></div></div></section>
          <section className="grid gap-5 xl:grid-cols-3">
            <div className="journal-card p-5"><div className="eyebrow">Teams</div><h2 className="mt-1 font-display text-2xl">Register a team</h2><form className="mt-4 space-y-3" onSubmit={registerTeam}><input className="field-input" placeholder="Team name" value={newTeamName} onChange={(e) => setNewTeamName(e.target.value)} required /><input className="field-input" placeholder="Team Code (optional)" value={newTeamCode} onChange={(e) => setNewTeamCode(e.target.value.toUpperCase())} /><input className="field-input" placeholder="Members, comma-separated" value={newMembers} onChange={(e) => setNewMembers(e.target.value)} /><button className="btn-primary w-full" disabled={busy}>Register team</button></form><ImportBox label="Team JSON / CSV" value={teamImport} onChange={setTeamImport} onImport={() => void importData("teams", teamImport)} /></div>
            <div className="journal-card p-5"><div className="eyebrow">Locations</div><h2 className="mt-1 font-display text-2xl">Add a location</h2><form className="mt-4 space-y-3" onSubmit={saveLocation}><div className="grid grid-cols-2 gap-2"><input className="field-input" placeholder="Location ID" value={locationDraft.locationId} onChange={(e) => setLocationDraft({ ...locationDraft, locationId: e.target.value })} required /><select className="field-input" value={locationDraft.stage} onChange={(e) => setLocationDraft({ ...locationDraft, stage: e.target.value })}><option value="1">Stage 1</option><option value="2">Stage 2</option><option value="3">Stage 3</option></select></div><input className="field-input" placeholder="Location name" value={locationDraft.name} onChange={(e) => setLocationDraft({ ...locationDraft, name: e.target.value })} required /><input className="field-input font-mono uppercase" placeholder="6-character display code" maxLength={6} value={locationDraft.displayCode} onChange={(e) => setLocationDraft({ ...locationDraft, displayCode: e.target.value.toUpperCase() })} required /><textarea className="field-input min-h-20" placeholder="Directions revealed after puzzle solve" value={locationDraft.directions} onChange={(e) => setLocationDraft({ ...locationDraft, directions: e.target.value })} required /><input className="field-input" placeholder="Sketch URL or compressed data URI (optional)" value={locationDraft.sketchUrl} onChange={(e) => setLocationDraft({ ...locationDraft, sketchUrl: e.target.value })} /><div className="flex items-center justify-between gap-2"><input className="field-input" type="number" min="0" value={locationDraft.minTransitSeconds} onChange={(e) => setLocationDraft({ ...locationDraft, minTransitSeconds: e.target.value })} aria-label="Minimum transit seconds" /><label className="flex items-center gap-2 whitespace-nowrap text-xs font-semibold"><input type="checkbox" checked={locationDraft.isBackup} onChange={(e) => setLocationDraft({ ...locationDraft, isBackup: e.target.checked })} /> Backup</label></div><button className="btn-primary w-full" disabled={busy}>Save location</button></form><ImportBox label="Location JSON / CSV" value={locationImport} onChange={setLocationImport} onImport={() => void importData("locations", locationImport)} /></div>
            <div className="journal-card p-5"><div className="eyebrow">Puzzles</div><h2 className="mt-1 font-display text-2xl">Add a puzzle</h2><form className="mt-4 space-y-3" onSubmit={savePuzzle}><div className="grid grid-cols-2 gap-2"><input className="field-input" placeholder="Puzzle ID" value={puzzleDraft.puzzleId} onChange={(e) => setPuzzleDraft({ ...puzzleDraft, puzzleId: e.target.value })} required /><select className="field-input" value={puzzleDraft.stage} onChange={(e) => setPuzzleDraft({ ...puzzleDraft, stage: e.target.value })}><option value="1">Stage 1</option><option value="2">Stage 2</option><option value="3">Stage 3</option></select></div><select className="field-input" value={puzzleDraft.locationId} onChange={(e) => setPuzzleDraft({ ...puzzleDraft, locationId: e.target.value })} required><option value="">Choose linked location</option>{locations.filter((location) => String(location.stage) === puzzleDraft.stage).map((location) => <option key={location.locationId} value={location.locationId}>{location.name} · {location.locationId}</option>)}</select><textarea className="field-input min-h-28" placeholder="Observation or logic puzzle prompt" value={puzzleDraft.promptText} onChange={(e) => setPuzzleDraft({ ...puzzleDraft, promptText: e.target.value })} required /><input className="field-input" placeholder="Accepted answers separated by |" value={puzzleDraft.acceptedAnswers} onChange={(e) => setPuzzleDraft({ ...puzzleDraft, acceptedAnswers: e.target.value })} required /><button className="btn-primary w-full" disabled={busy}>Save puzzle</button></form><ImportBox label="Puzzle JSON / CSV" value={puzzleImport} onChange={setPuzzleImport} onImport={() => void importData("puzzles", puzzleImport)} /></div>
          </section>
          <section className="journal-card p-5"><div className="eyebrow">Current inventory</div><div className="mt-2 flex flex-wrap gap-x-8 gap-y-2 text-sm"><span><strong>{teams.length}</strong> teams</span><span><strong>{locations.length}</strong> locations</span><span><strong>{puzzles.length}</strong> puzzles</span><span><strong>{teams.filter((team) => team.checkedIn).length}</strong> checked in</span></div></section>
        </div>}
        <footer className="mt-8 border-t border-forest/10 pt-5 text-xs text-muted">Trail Hunt organizer console · Codes and puzzle answers stay in admin-only data collections.</footer>
      </div>
    </main>
  );
}

function ImportBox({ label, value, onChange, onImport }: { label: string; value: string; onChange: (value: string) => void; onImport: () => void }) {
  return <details className="mt-5 border-t border-forest/10 pt-4"><summary className="cursor-pointer text-xs font-bold text-moss">{label}</summary><p className="mt-2 text-[11px] leading-5 text-muted">Paste a JSON array (or CSV with a header row). Accepted puzzle answers in CSV may be separated by |.</p><textarea className="field-input mt-2 min-h-28 font-mono text-xs" value={value} onChange={(event) => onChange(event.target.value)} placeholder="[{ ... }]" /><button type="button" onClick={onImport} disabled={!value.trim()} className="btn-secondary mt-2 w-full py-2 text-xs">Import data</button></details>;
}
