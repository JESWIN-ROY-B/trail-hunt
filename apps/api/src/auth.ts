import { createHash, randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import type { Request, Response } from "express";
import type { Socket } from "socket.io";
import { prisma } from "./db.js";
import { HttpError } from "./http.js";

export const TEAM_COOKIE = "trail_team";
export const ADMIN_COOKIE = "trail_admin";
export type Principal = { kind: "TEAM"; teamCode: string } | { kind: "ADMIN"; eventId: string; adminId: string; role: "ADMIN" };
export type AuthenticatedSocket = Socket & { data: { principal?: Principal } };
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export function randomToken() { return randomBytes(32).toString("base64url"); }
function jwtKey() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new HttpError(503, "JWT_SECRET must be configured with at least 32 characters.", "JWT_NOT_CONFIGURED");
  return new TextEncoder().encode(secret);
}
export async function createAdminToken(adminId: string, eventId: string) {
  return new SignJWT({ role: "ADMIN", eventId }).setProtectedHeader({ alg: "HS256", typ: "JWT" }).setSubject(adminId).setIssuer("trail-hunt").setAudience("trail-hunt-admin").setIssuedAt().setExpirationTime("12h").sign(jwtKey());
}
export async function verifyAdminCredentials(usernameRaw: unknown, passwordRaw: unknown) {
  if (typeof usernameRaw !== "string" || typeof passwordRaw !== "string" || !usernameRaw.trim() || !passwordRaw) return null;
  const username = usernameRaw.trim().toLowerCase();
  const admin = await prisma.admin.findFirst({ where: { eventId: "default", username, isActive: true } });
  if (!admin) return null;
  const valid = await bcrypt.compare(passwordRaw, admin.passwordHash);
  return valid ? admin : null;
}
export function parseCookies(header = ""): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of header.split(";")) {
    const index = part.indexOf("="); if (index < 1) continue;
    const key = part.slice(0, index).trim(); const value = part.slice(index + 1).trim();
    try { result[key] = decodeURIComponent(value); } catch { result[key] = value; }
  }
  return result;
}
export function cookieFromRequest(request: Request, name: string) { return parseCookies(request.headers.cookie)[name]; }
function isHttps(request: Request) { return request.secure || request.headers["x-forwarded-proto"]?.toString().split(",")[0]?.trim() === "https"; }
export function setSessionCookie(response: Response, request: Request, name: string, token: string, maxAgeSec: number) {
  const secure = isHttps(request);
  response.cookie(name, token, { httpOnly: true, secure, sameSite: secure ? "none" : "strict", path: "/", maxAge: maxAgeSec * 1000 });
}
export function clearSessionCookie(response: Response, request: Request, name: string) {
  const secure = isHttps(request);
  response.clearCookie(name, { httpOnly: true, secure, sameSite: secure ? "none" : "strict", path: "/" });
}
export async function validateAdminToken(token?: string): Promise<Principal | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, jwtKey(), { issuer: "trail-hunt", audience: "trail-hunt-admin", algorithms: ["HS256"] });
    const adminId = payload.sub;
    const eventId = typeof payload.eventId === "string" ? payload.eventId : "";
    if (!adminId || !eventId || payload.role !== "ADMIN") return null;
    const session = await prisma.adminSession.findUnique({ where: { tokenHash: hashToken(token) }, include: { admin: true } });
    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now() || session.role !== "ADMIN" || session.adminId !== adminId || !session.admin?.isActive) return null;
    return { kind: "ADMIN", adminId, eventId: session.eventId, role: "ADMIN" };
  } catch {
    return null;
  }
}
export async function validateTeamToken(token?: string): Promise<Extract<Principal, { kind: "TEAM" }> | null> {
  if (!token || !/^[A-Za-z0-9_-]{32,160}$/.test(token)) return null;
  const team = await prisma.team.findFirst({ where: { activeSessionHash: hashToken(token), checkedIn: true }, select: { teamCode: true } });
  return team ? { kind: "TEAM", teamCode: team.teamCode } : null;
}
export async function authenticateSocket(socket: AuthenticatedSocket): Promise<Principal> {
  const cookies = parseCookies(socket.handshake.headers.cookie ?? "");
  const admin = await validateAdminToken(cookies[ADMIN_COOKIE]);
  if (admin) return admin;
  const team = await validateTeamToken(cookies[TEAM_COOKIE]);
  if (team) return team;
  throw new Error("Authentication required");
}
export async function requireAdmin(request: Request): Promise<Extract<Principal, { kind: "ADMIN" }>> {
  const principal = await validateAdminToken(cookieFromRequest(request, ADMIN_COOKIE));
  if (!principal || principal.kind !== "ADMIN") throw new HttpError(401, "Administrator authentication required", "ADMIN_AUTH_REQUIRED");
  return principal;
}
export async function requireTeam(request: Request, teamCodeRaw?: unknown): Promise<Extract<Principal, { kind: "TEAM" }>> {
  const token = cookieFromRequest(request, TEAM_COOKIE);
  const principal = await validateTeamToken(token);
  if (!principal) throw new HttpError(401, "Your team session has expired. Sign in again.", "TEAM_SESSION_REQUIRED");
  if (typeof teamCodeRaw === "string" && teamCodeRaw.trim().toUpperCase() !== principal.teamCode) throw new HttpError(403, "This team session cannot access another team's data.", "TEAM_SCOPE_DENIED");
  return principal;
}
