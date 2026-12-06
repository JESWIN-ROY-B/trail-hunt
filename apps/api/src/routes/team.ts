import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { clearSessionCookie, cookieFromRequest, requireTeam, setSessionCookie, TEAM_COOKIE } from "../auth.js";
import { asyncRoute, bodyObject, HttpError } from "../http.js";
import { getTeamSnapshot, startStage, submitLocationCode, submitPuzzle, teamLogin, verifyTeamCookie } from "../services/team.js";

export const teamRouter: ReturnType<typeof Router> = Router();
const credentials = z.object({ teamCode: z.string().min(3).max(24) });
const joinHandler = asyncRoute(async (request, response) => {
  const body = credentials.extend({ sessionId: z.string().optional() }).parse(bodyObject(request.body));
  const result = await teamLogin(body.teamCode, cookieFromRequest(request, TEAM_COOKIE));
  setSessionCookie(response, request, TEAM_COOKIE, result.sessionToken, 60 * 60 * 24 * 7);
  return response.json({ teamCode: result.teamCode, teamName: result.teamName, ok: true });
});
teamRouter.post("/login", joinHandler);
teamRouter.post("/join", joinHandler);
teamRouter.get("/config", asyncRoute(async (_request, response) => {
  const config = await prisma.eventConfig.findUnique({ where: { eventId: "default" } });
  return response.json({ registrationOpen: config?.registrationOpen ?? false, singleDeviceLock: config?.singleDeviceLock ?? true });
}));
teamRouter.post("/register", asyncRoute(async (request, response) => {
  const body = z.object({ teamName: z.string().trim().min(2).max(80), captainName: z.string().trim().min(1).max(80), participantNames: z.array(z.string().trim().min(1).max(80)).max(11).default([]) }).parse(bodyObject(request.body));
  const result = await prisma.$transaction(async (tx) => {
    const config = await tx.eventConfig.findUnique({ where: { eventId: "default" } });
    if (!config?.registrationOpen) throw new HttpError(403, "Online team registration is closed.", "REGISTRATION_CLOSED");
    const members = [...new Set([body.captainName, ...body.participantNames].map((name) => name.trim()).filter(Boolean))];
    const existingName = await tx.team.findFirst({ where: { eventId: "default", teamName: { equals: body.teamName, mode: "insensitive" } } });
    if (existingName) throw new HttpError(409, "That team name is already registered.", "TEAM_NAME_TAKEN");
    const next = await tx.team.count({ where: { eventId: "default" } }) + 1011;
    let teamCode = `TH${next}`;
    while (await tx.team.findUnique({ where: { teamCode } })) teamCode = `TH${Number(teamCode.slice(2)) + 1}`;
    await tx.team.create({ data: { teamCode, eventId: "default", teamName: body.teamName, members, checkedIn: true } });
    for (const stage of [1, 2, 3]) await tx.teamStage.create({ data: { eventId: "default", teamCode, stage } });
    return { teamCode, teamName: body.teamName };
  }, { isolationLevel: "Serializable" });
  return response.status(201).json({ ok: true, ...result });
}));
teamRouter.post("/logout", asyncRoute(async (request, response) => {
  const body = bodyObject(request.body); const principal = await requireTeam(request, body.teamCode);
  const token = cookieFromRequest(request, TEAM_COOKIE);
  if (token) await prisma.team.updateMany({ where: { teamCode: principal.teamCode, activeSessionHash: (await import("../auth.js")).hashToken(token) }, data: { activeSessionHash: null, version: { increment: 1 } } });
  clearSessionCookie(response, request, TEAM_COOKIE);
  return response.json({ ok: true });
}));
teamRouter.get("/me", asyncRoute(async (request, response) => {
  const teamCode = typeof request.query.teamCode === "string" ? request.query.teamCode : undefined;
  const principal = await requireTeam(request, teamCode);
  return response.json(await getTeamSnapshot(principal.teamCode));
}));
teamRouter.post("/start-stage", asyncRoute(async (request, response) => {
  const body = bodyObject(request.body); const principal = await requireTeam(request, body.teamCode);
  return response.json(await startStage(principal.teamCode, "MANUAL"));
}));
teamRouter.post("/submit-puzzle", asyncRoute(async (request, response) => {
  const body = bodyObject(request.body); const principal = await requireTeam(request, body.teamCode);
  return response.json(await submitPuzzle(principal.teamCode, body.answer));
}));
teamRouter.post("/submit-code", asyncRoute(async (request, response) => {
  const body = bodyObject(request.body); const principal = await requireTeam(request, body.teamCode);
  return response.json(await submitLocationCode(principal.teamCode, body.code));
}));
teamRouter.get("/session", asyncRoute(async (request, response) => {
  const teamCode = typeof request.query.teamCode === "string" ? request.query.teamCode : "";
  const principal = await requireTeam(request, teamCode);
  const team = await prisma.team.findUnique({ where: { teamCode: principal.teamCode }, select: { teamCode: true, teamName: true } });
  if (!team) throw new HttpError(404, "Team was not found");
  return response.json(team);
}));
