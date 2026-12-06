"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { signInWithCustomToken, signOut } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { getClientAuth, getClientDb, isFirebaseWebConfigured } from "@/lib/firebase/client";
import { timestampMs } from "@/lib/game/time";
import type { EventState, StageNumber, TeamView, TimestampValue } from "@/types/game";
import { TrailMark } from "@/components/TrailMark";

interface ParticipantSession { teamCode: string; teamName: string; sessionId: string; }
interface CachedState { session: ParticipantSession; view: TeamView | null; }
const CACHE_KEY = "trailhunt-participant-v1";
const DEVICE_LOCK_MESSAGE = "This Team Code is already active on another device. Contact an organizer if your phone died.";

const defaultEvent: EventState = { currentPhase: "LOBBY", activeStage: null, stageLaunchTime: null, bufferEndTime: null, globalCutoffTime: null, stageDurationSec: 1800, bufferDurationSec: 120, breakMessage: "Take a breather, refill your water, and get ready for the next trail." };

async function post<T>(url: string, payload: unknown): Promise<T> {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), cache: "no-store" });
  const data = await response.json().catch(() => ({})) as { error?: string } & T;
  if (!response.ok) throw new Error(data.error || "The request could not be completed.");
  return data;
}

function timeValue(value: TimestampValue | undefined) { return timestampMs(value) ?? null; }
function formatClock(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

export function ParticipantExperience() {
  const [entered, setEntered] = useState(false);
  const [session, setSession] = useState<ParticipantSession | null>(null);
  const [view, setView] = useState<TeamView | null>(null);
  const [event, setEvent] = useState<EventState>(defaultEvent);
  const [teamCode, setTeamCode] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [answer, setAnswer] = useState("");
  const [locationCode, setLocationCode] = useState("");
  const [feedback, setFeedback] = useState("");
  const [feedbackKind, setFeedbackKind] = useState<"success" | "error" | "info">("info");
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [clock, setClock] = useState(Date.now());
  const [syncError, setSyncError] = useState("");
  const authInFlight = useRef(false);
  const autoStartStage = useRef<number | null>(null);

  useEffect(() => {
    const cached = localStorage.getItem(CACHE_KEY);
    if (cached) {
      try {
        const data = JSON.parse(cached) as CachedState;
        setSession(data.session);
        setView(data.view);
        setEntered(true);
      } catch { localStorage.removeItem(CACHE_KEY); }
    }
    setOffline(!navigator.onLine);
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    const onOnline = () => { setOffline(false); setAuthReady(false); };
    const onOffline = () => setOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => { window.clearInterval(timer); window.removeEventListener("online", onOnline); window.removeEventListener("offline", onOffline); };
  }, []);

  useEffect(() => {
    if (!session || authReady || !navigator.onLine || authInFlight.current || !isFirebaseWebConfigured) return;
    authInFlight.current = true;
    void post<{ firebaseCustomToken: string; teamName: string }>("/api/team/login", { teamCode: session.teamCode, sessionId: session.sessionId })
      .then(async (result) => {
        const auth = getClientAuth();
        if (!auth) throw new Error("Firebase sign-in is not configured on this device.");
        await signInWithCustomToken(auth, result.firebaseCustomToken);
        setSession((current) => current ? { ...current, teamName: result.teamName || current.teamName } : current);
        setAuthReady(true);
        setSyncError("");
      })
      .catch((error: unknown) => {
        if (navigator.onLine) setSyncError(error instanceof Error ? error.message : "Unable to reconnect to the game.");
      })
      .finally(() => { authInFlight.current = false; });
  }, [session, authReady, offline]);

  useEffect(() => {
    if (!session || !authReady) return;
    const db = getClientDb();
    if (!db) { setOffline(true); return; }
    const stopEvent = onSnapshot(doc(db, "event_state", "global"), { includeMetadataChanges: true }, (snapshot) => {
      if (snapshot.exists()) setEvent({ ...defaultEvent, ...(snapshot.data() as Partial<EventState>) });
      setOffline(!navigator.onLine || snapshot.metadata.fromCache);
      setSyncError("");
    }, () => setOffline(true));
    const stopTeam = onSnapshot(doc(db, "team_views", session.teamCode), { includeMetadataChanges: true }, (snapshot) => {
      if (snapshot.exists()) {
        const current = snapshot.data() as TeamView;
        setView(current);
        localStorage.setItem(CACHE_KEY, JSON.stringify({ session, view: current } satisfies CachedState));
      }
      setOffline(!navigator.onLine || snapshot.metadata.fromCache);
      setSyncError("");
    }, (error) => {
      setOffline(true);
      setSyncError(error.message.includes("permission") ? "Reconnect to refresh your team view." : "Live updates will resume when your signal returns.");
    });
    return () => { stopEvent(); stopTeam(); };
  }, [session, authReady]);

  useEffect(() => {
    if (session) localStorage.setItem(CACHE_KEY, JSON.stringify({ session, view } satisfies CachedState));
  }, [session, view]);

  const activeStage = event.activeStage;
  const stageNumber = activeStage ?? (event.currentPhase === "BREAK_1" ? 2 : event.currentPhase === "BREAK_2" ? 3 : null);
  const startedAt = timeValue(view?.stageStartedAt);
  const bufferAt = timeValue(event.bufferEndTime);
  const cutoffAt = timeValue(event.globalCutoffTime);
  const secondsToBuffer = bufferAt === null ? null : Math.max(0, Math.ceil((bufferAt - clock) / 1000));
  const secondsToCutoff = cutoffAt === null ? null : Math.max(0, Math.ceil((cutoffAt - clock) / 1000));
  const stageTimedOut = Boolean(event.currentPhase.startsWith("STAGE_") && cutoffAt !== null && clock >= cutoffAt);
  const isBreak = event.currentPhase.startsWith("BREAK") || event.currentPhase === "ENDED" || stageTimedOut;
  const stageEndedLabel = event.currentPhase === "ENDED" ? "The expedition is complete" : "Stage ended — rest break";
  const nextStageLabel = stageNumber ? `Stage ${stageNumber}` : event.currentPhase === "LOBBY" ? "Stage 1" : "the next stage";

  const requestStart = useCallback(async () => {
    if (!session || busy) return;
    setBusy(true); setFeedback("");
    try {
      await post("/api/team/start-stage", { teamCode: session.teamCode, sessionId: session.sessionId });
      setFeedbackKind("success"); setFeedback("Your clue is on its way.");
    } catch (error) { setFeedbackKind("error"); setFeedback(error instanceof Error ? error.message : "Could not start the stage."); }
    finally { setBusy(false); }
  }, [session, busy]);

  useEffect(() => {
    if (!session || !authReady || !activeStage || secondsToBuffer !== 0 || startedAt || stageTimedOut || offline) return;
    if (autoStartStage.current === activeStage) return;
    autoStartStage.current = activeStage;
    void requestStart();
  }, [session, authReady, activeStage, secondsToBuffer, startedAt, stageTimedOut, offline, requestStart]);

  async function handleLogin(eventSubmit: React.FormEvent<HTMLFormElement>) {
    eventSubmit.preventDefault();
    const code = teamCode.trim().toUpperCase();
    if (!code) { setFeedbackKind("error"); setFeedback("Enter your Team Code to continue."); return; }
    setLoginBusy(true); setFeedback("");
    try {
      const result = await post<{ teamCode: string; teamName: string; sessionId: string; firebaseCustomToken: string }>("/api/team/login", { teamCode: code });
      const nextSession = { teamCode: result.teamCode, teamName: result.teamName, sessionId: result.sessionId };
      localStorage.setItem(CACHE_KEY, JSON.stringify({ session: nextSession, view: null } satisfies CachedState));
      setSession(nextSession); setView(null); setTeamCode(result.teamCode);
      const auth = getClientAuth();
      if (!auth) throw new Error("Firebase client settings are missing. Ask an organizer to finish setup.");
      await signInWithCustomToken(auth, result.firebaseCustomToken);
      setAuthReady(true); setEntered(true); setSyncError("");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to sign in.";
      setFeedbackKind("error"); setFeedback(message === DEVICE_LOCK_MESSAGE ? DEVICE_LOCK_MESSAGE : message);
    } finally { setLoginBusy(false); }
  }

  async function submitPuzzle(eventSubmit: React.FormEvent<HTMLFormElement>) {
    eventSubmit.preventDefault();
    if (!session || !answer.trim() || busy) return;
    setBusy(true); setFeedback("");
    try {
      const result = await post<{ correct: boolean; points?: number }>("/api/team/submit-puzzle", { teamCode: session.teamCode, sessionId: session.sessionId, answer });
      setFeedbackKind(result.correct ? "success" : "error");
      setFeedback(result.correct ? `That’s it. ${result.points} points are yours — follow the directions below.` : "Not quite. Take another look and try again; there is no retry timer.");
      if (result.correct) setAnswer("");
    } catch (error) { setFeedbackKind("error"); setFeedback(error instanceof Error ? error.message : "Could not check that answer."); }
    finally { setBusy(false); }
  }

  async function submitLocationCode(eventSubmit: React.FormEvent<HTMLFormElement>) {
    eventSubmit.preventDefault();
    if (!session || !locationCode.trim() || busy) return;
    setBusy(true); setFeedback("");
    try {
      const result = await post<{ correct: boolean; points?: number; speedBonus?: number; fastClaimFlag?: boolean }>("/api/team/submit-code", { teamCode: session.teamCode, sessionId: session.sessionId, code: locationCode.trim().toUpperCase() });
      setFeedbackKind(result.correct ? "success" : "error");
      setFeedback(result.correct ? `Location confirmed. ${result.points} points earned${result.fastClaimFlag ? " — an organizer will review this fast claim." : ""}.` : "That code doesn’t match your assigned location. Check the marker and try again.");
      if (result.correct) setLocationCode("");
    } catch (error) { setFeedbackKind("error"); setFeedback(error instanceof Error ? error.message : "Could not check that code."); }
    finally { setBusy(false); }
  }

  async function leaveTeam() {
    setSession(null); setView(null); setAuthReady(false); setEntered(true); setFeedback("");
    localStorage.removeItem(CACHE_KEY);
    const auth = getClientAuth();
    if (auth) await signOut(auth).catch(() => undefined);
  }

  const liveStatus = useMemo(() => {
    if (!session) return "Enter your Team Code to join your crew.";
    if (offline) return "Your saved trail notes are available offline.";
    return "Your trail is synced live.";
  }, [session, offline]);

  return (
    <main className="min-h-screen bg-cream">
      <header className="absolute inset-x-0 top-0 z-20 mx-auto flex max-w-[1440px] items-center justify-between px-5 py-5 text-cream sm:px-8 lg:px-14">
        <a href="#top" className="flex items-center gap-2.5 font-display text-xl tracking-tight" aria-label="Trail Hunt home">
          <TrailMark className="h-8 w-8 text-sage" /><span>Trail <span className="font-sans text-[10px] font-semibold uppercase tracking-[.2em] text-cream/70">Hunt</span></span>
        </a>
        <div className="flex items-center gap-4 text-xs font-semibold uppercase tracking-[.16em] text-cream/85">
          <span className="hidden sm:inline">A field expedition</span>
          <a className="rounded-full border border-cream/35 px-4 py-2 hover:bg-cream/10" href="/admin/login">Organizer</a>
        </div>
      </header>

      {!entered && !session && (
        <section id="top" className="hero-image relative flex min-h-[88vh] items-end overflow-hidden px-5 pb-16 pt-28 text-cream sm:min-h-[92vh] sm:px-10 sm:pb-20 lg:px-16">
          <div className="relative z-10 mx-auto grid w-full max-w-7xl items-end gap-10 lg:grid-cols-[1.1fr_.9fr]">
            <div className="max-w-3xl animate-gentle">
              <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-cream/25 bg-forest/25 px-4 py-2 text-[11px] font-bold uppercase tracking-[.2em] backdrop-blur-sm">
                <span className="h-1.5 w-1.5 rounded-full bg-sage" /> Find the trail. Follow the clue.
              </div>
              <h1 className="font-display text-5xl leading-[.98] tracking-[-.04em] sm:text-7xl lg:text-[5.7rem]">Adventure Awaits.<br /><span className="text-[#d4dfc7]">Discover the Hidden.</span></h1>
              <p className="mt-6 max-w-xl text-base leading-7 text-cream/85 sm:text-lg">Step outside, solve the signs around you, and uncover the next place together. The campus is your map.</p>
              <button onClick={() => { setEntered(true); setTimeout(() => document.getElementById("join-card")?.scrollIntoView({ behavior: "smooth", block: "center" }), 60); }} className="mt-8 inline-flex items-center gap-3 rounded-full bg-cream px-6 py-4 text-sm font-bold text-forest shadow-lg shadow-forest/20 transition hover:-translate-y-0.5 hover:bg-white focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-forest">
                Enter Adventure <span aria-hidden="true">↗</span>
              </button>
            </div>
            <div className="hidden justify-self-end lg:block">
              <div className="contour rounded-3xl border border-cream/25 bg-forest/30 p-6 backdrop-blur-sm">
                <div className="eyebrow text-sage">The field notes</div>
                <div className="mt-4 grid grid-cols-3 gap-4 text-center">
                  {["01 / Observe", "02 / Follow", "03 / Find"].map((step) => <div key={step} className="rounded-2xl border border-cream/15 bg-cream/5 px-4 py-5 text-xs font-semibold text-cream">{step}</div>)}
                </div>
                <p className="mt-4 max-w-sm text-sm leading-6 text-cream/75">Three stages. One team. Every clue leads a little farther into the landscape.</p>
              </div>
            </div>
          </div>
          <div className="absolute bottom-5 right-6 hidden text-[10px] uppercase tracking-[.18em] text-cream/60 md:block">A real-time campus treasure hunt</div>
        </section>
      )}

      <section id="join-card" className={`relative mx-auto max-w-7xl px-4 py-12 sm:px-8 lg:px-14 ${!entered && !session ? "hidden" : ""}`}>
        <div className="pointer-events-none absolute right-0 top-0 h-64 w-2/3 opacity-30 contour" />
        <div className="relative mx-auto max-w-5xl">
          {!session ? (
            <div className="journal-card animate-gentle mx-auto grid overflow-hidden md:grid-cols-[.92fr_1.08fr]">
              <div className="relative hidden min-h-[430px] flex-col justify-between overflow-hidden bg-forest p-8 text-cream md:flex">
                <div className="absolute inset-0 opacity-30 contour" />
                <div className="relative"><div className="eyebrow text-sage">Your team’s trailhead</div><h2 className="mt-5 font-display text-4xl leading-tight">The first clue<br />starts here.</h2></div>
                <div className="relative flex items-center gap-3 text-sm text-cream/75"><span className="rounded-full bg-sage/20 p-2 text-sage"><TrailMark className="h-5 w-5" /></span> Keep your phone close. Bring your curiosity.</div>
              </div>
              <div className="p-6 sm:p-10">
                <div className="eyebrow">Join your expedition</div>
                <h2 className="mt-3 font-display text-3xl text-forest sm:text-4xl">Enter your Team Code</h2>
                <p className="mt-3 max-w-md leading-6 text-muted">Use the code from your organizer. Each team can be active on one phone at a time.</p>
                {!isFirebaseWebConfigured && <p role="status" className="mt-5 rounded-2xl border border-clay/20 bg-[#fbf0e9] px-4 py-3 text-sm leading-5 text-bark">Firebase web settings are not configured yet. Ask the organizer to finish setup before the game begins.</p>}
                <form className="mt-7 space-y-4" onSubmit={handleLogin}>
                  <label className="block"><span className="mb-2 block text-sm font-semibold text-forest">Team Code</span><input value={teamCode} onChange={(eventChange) => setTeamCode(eventChange.target.value.toUpperCase())} className="field-input text-lg font-bold tracking-[.14em]" autoCapitalize="characters" autoComplete="off" placeholder="TH-101" maxLength={24} required /></label>
                  {feedback && <p role="alert" className={`rounded-xl px-4 py-3 text-sm leading-5 ${feedbackKind === "error" ? "bg-[#fbf0e9] text-[#87492c]" : "bg-[#e9f0e5] text-forest"}`}>{feedback}</p>}
                  <button disabled={loginBusy} className="btn-primary w-full py-4">{loginBusy ? "Finding your team…" : "Join the trail"}</button>
                </form>
                <div className="mt-6 border-t border-forest/10 pt-5 text-xs leading-5 text-muted">One device per team keeps every shared discovery fair. If your phone fails, ask an organizer to reset your device lock.</div>
              </div>
            </div>
          ) : (
            <div className="animate-gentle space-y-5">
              {offline && <div role="status" className="rounded-2xl border border-[#dec76a] bg-[#fff4bf] px-5 py-3.5 text-sm font-semibold text-[#594b13] shadow-sm">Offline — directions remain visible. Walk back into signal to submit.</div>}
              {view?.alertBanner && <div role="alert" className="rounded-2xl border border-clay/30 bg-[#fbf0e9] px-5 py-4 text-sm font-semibold leading-6 text-[#81492f]"><span className="mr-2">Trail update</span>{view.alertBanner}</div>}
              {syncError && !offline && <div role="status" className="rounded-2xl border border-forest/15 bg-white px-5 py-3 text-sm text-muted">{syncError}</div>}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-forest px-5 py-5 text-cream shadow-journal sm:px-7">
                <div className="flex items-center gap-3"><TrailMark className="h-9 w-9 text-sage" /><div><div className="text-[10px] font-bold uppercase tracking-[.2em] text-sage">Your field journal</div><div className="mt-1 font-display text-xl">{session.teamName || session.teamCode}</div></div></div>
                <div className="flex items-center gap-3"><span className="status-pill border-cream/20 bg-cream/10 text-cream">{offline ? "Offline notes saved" : "Live trail sync"}</span><button onClick={() => void leaveTeam()} className="rounded-full border border-cream/25 px-4 py-2 text-xs font-semibold text-cream/85 hover:bg-cream/10">Sign out</button></div>
              </div>
              <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
                <div className="journal-card min-h-[370px] p-5 sm:p-8">
                  {event.currentPhase === "ENDED" ? (
                    <StageMessage eyebrow="Expedition complete" title="The trail is yours." detail={event.breakMessage || "Thank you for exploring together."} score={view?.cumulativeScore ?? 0} />
                  ) : isBreak ? (
                    <StageMessage eyebrow={stageEndedLabel} title="Take a breath between trails." detail={event.breakMessage || "The next stage will appear here when your organizer opens it."} score={view?.cumulativeScore ?? 0} />
                  ) : !activeStage ? (
                    <StageMessage eyebrow="Trailhead" title={`Waiting for ${nextStageLabel} to start`} detail="Stay with your team. Your phone will show the next stage as soon as the organizer opens it." score={view?.cumulativeScore ?? 0} />
                  ) : startedAt === null ? (
                    <div className="flex min-h-[320px] flex-col justify-center">
                      <div className="eyebrow">Stage {activeStage} · ready when you are</div>
                      <h1 className="mt-3 font-display text-4xl text-forest sm:text-5xl">The trail is opening.</h1>
                      <p className="mt-4 max-w-xl leading-7 text-muted">Gather your team and start when you’re ready. Your puzzle will appear right here. If the countdown ends first, the stage starts automatically.</p>
                      <div className="mt-7 flex flex-wrap items-center gap-4">
                        <button onClick={() => void requestStart()} disabled={busy || offline} className="btn-primary min-w-48 py-4">{busy ? "Opening your clue…" : `Start Stage ${activeStage}`}</button>
                        <div className="rounded-2xl bg-cream px-5 py-3 text-center"><div className="eyebrow text-[9px]">Auto-start in</div><div className="countdown mt-1 font-display text-3xl text-forest">{secondsToBuffer === null ? "—" : formatClock(secondsToBuffer)}</div></div>
                      </div>
                      {feedback && <p role="status" className="mt-4 text-sm text-forest">{feedback}</p>}
                    </div>
                  ) : view?.stageCompleted ? (
                    <div className="flex min-h-[320px] flex-col justify-center">
                      <div className="eyebrow">Stage {activeStage} complete</div>
                      <h1 className="mt-3 font-display text-4xl text-forest sm:text-5xl">Marker found.</h1>
                      <p className="mt-4 max-w-xl leading-7 text-muted">Your location code has been verified. Your score is recorded and carried forward to the next trail.</p>
                      <div className="mt-7 flex flex-wrap gap-3"><span className="status-pill">Stage points <strong>{view.stagePoints ?? 0}</strong></span><span className="status-pill">Team total <strong>{view.cumulativeScore}</strong></span>{view.startMode && <span className="status-pill">{view.startMode === "AUTO" ? "Auto-started" : "Started by your team"}</span>}</div>
                      {view.stagePoints != null && <p className="mt-5 text-sm text-muted">{view.stagePoints} points are locked in. Keep this journal open for the next stage.</p>}
                    </div>
                  ) : view?.canSubmitCode && view.directions ? (
                    <div>
                      <div className="eyebrow">Puzzle solved · follow the trail</div>
                      <h1 className="mt-2 font-display text-4xl text-forest sm:text-5xl">Your next marker.</h1>
                      <div className="mt-5 rounded-2xl border border-sage/40 bg-[#f5f7f0] p-5"><div className="eyebrow">Directions</div><p className="mt-2 whitespace-pre-line leading-7 text-forest">{view.directions}</p></div>
                      {view.sketchUrl && <div className="mt-4 overflow-hidden rounded-2xl border border-forest/10 bg-cream"><img src={view.sketchUrl} alt="Hand-drawn sketch showing the rough route to the next campus marker" className="max-h-72 w-full object-contain" /></div>}
                      <div className="leaf-divider my-6 text-xs font-semibold uppercase tracking-[.14em]">At the location</div>
                      <form className="flex flex-col gap-3 sm:flex-row" onSubmit={submitLocationCode}>
                        <input aria-label="Six-character location code" value={locationCode} onChange={(eventChange) => setLocationCode(eventChange.target.value.toUpperCase().slice(0, 6))} className="field-input flex-1 text-lg font-bold tracking-[.2em]" autoComplete="off" placeholder="Enter the 6-character code" maxLength={6} required />
                        <button className="btn-primary min-w-40" disabled={busy || offline || locationCode.length !== 6}>{busy ? "Checking…" : "Submit code"}</button>
                      </form>
                      <p className="mt-3 text-xs leading-5 text-muted">Enter the code displayed at your assigned spot. Other teams at the same marker can submit their own code too.</p>
                      {feedback && <p role="status" className={`mt-4 rounded-xl px-4 py-3 text-sm ${feedbackKind === "error" ? "bg-[#fbf0e9] text-[#87492c]" : "bg-[#e9f0e5] text-forest"}`}>{feedback}</p>}
                    </div>
                  ) : (
                    <div>
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div><div className="eyebrow">Stage {activeStage} · observation puzzle</div><h1 className="mt-2 font-display text-4xl text-forest sm:text-5xl">Look closely.</h1></div>
                        <div className="rounded-2xl bg-cream px-4 py-3 text-right"><div className="eyebrow text-[9px]">Time left</div><div className={`countdown mt-1 font-display text-3xl ${secondsToCutoff !== null && secondsToCutoff <= 60 ? "text-clay" : "text-forest"}`}>{secondsToCutoff === null ? "—" : formatClock(secondsToCutoff)}</div></div>
                      </div>
                      <div className="mt-6 rounded-2xl border border-sage/40 bg-[#f5f7f0] p-5 sm:p-6"><div className="eyebrow">Your clue</div><p className="mt-3 whitespace-pre-line font-display text-xl leading-8 text-forest sm:text-2xl">{view?.puzzleText || (offline ? "Your saved clue will appear here when this device reconnects." : "Your clue is being prepared…")}</p></div>
                      <form className="mt-6 flex flex-col gap-3 sm:flex-row" onSubmit={submitPuzzle}>
                        <input aria-label="Puzzle answer" value={answer} onChange={(eventChange) => setAnswer(eventChange.target.value)} className="field-input flex-1" autoComplete="off" placeholder="Your answer" required />
                        <button className="btn-primary min-w-40" disabled={busy || offline || stageTimedOut}>{busy ? "Checking…" : "Submit answer"}</button>
                      </form>
                      <p className="mt-3 text-xs leading-5 text-muted">Take another try if you need to. There is no wrong-answer cooldown.</p>
                      {feedback && <p role="status" className={`mt-4 rounded-xl px-4 py-3 text-sm ${feedbackKind === "error" ? "bg-[#fbf0e9] text-[#87492c]" : "bg-[#e9f0e5] text-forest"}`}>{feedback}</p>}
                    </div>
                  )}
                </div>
                <aside className="space-y-4">
                  <div className="journal-card contour p-5 sm:p-6"><div className="eyebrow">Trail status</div><p className="mt-3 font-display text-2xl text-forest">{activeStage ? `Stage ${activeStage} of 3` : event.currentPhase === "ENDED" ? "Expedition complete" : "At the trailhead"}</p><p className="mt-2 text-sm leading-6 text-muted">{liveStatus}</p><div className="mt-5 flex items-center justify-between border-t border-forest/10 pt-4 text-sm"><span className="text-muted">Team score</span><strong className="font-display text-2xl text-forest">{view?.cumulativeScore ?? 0}</strong></div></div>
                  <div className="rounded-3xl border border-forest/10 bg-[#e9ede3] p-5"><div className="eyebrow">The field rule</div><p className="mt-2 text-sm leading-6 text-forest">Solve first. Then follow the directions to the marker. Your team earns full stage points when the correct location code is verified.</p></div>
                </aside>
              </div>
            </div>
          )}
        </div>
      </section>
      {!session && !entered && <section className="bg-cream px-5 py-12 sm:px-10"><div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-6"><div><div className="eyebrow">A shared discovery</div><p className="mt-2 max-w-2xl font-display text-2xl leading-snug text-forest sm:text-3xl">Every clue belongs to the team that finds it.</p></div><p className="max-w-sm text-sm leading-6 text-muted">Move at your own pace. The next stage opens on your phone when the organizer launches it.</p></div></section>}
      <footer className="border-t border-forest/10 px-5 py-6 text-center text-xs text-muted"><span>Trail Hunt · Find the trail. Follow the clue.</span><span className="mx-2">·</span><span>Built for curious teams and the places they explore.</span></footer>
    </main>
  );
}

function StageMessage({ eyebrow, title, detail, score }: { eyebrow: string; title: string; detail: string; score: number }) {
  return <div className="flex min-h-[320px] flex-col justify-center"><div className="eyebrow">{eyebrow}</div><h1 className="mt-3 font-display text-4xl text-forest sm:text-5xl">{title}</h1><p className="mt-4 max-w-xl leading-7 text-muted">{detail}</p><div className="mt-7 inline-flex w-fit items-center gap-4 rounded-2xl bg-cream px-5 py-4"><span className="text-sm text-muted">Cumulative team score</span><strong className="font-display text-3xl text-forest">{score}</strong></div></div>;
}
