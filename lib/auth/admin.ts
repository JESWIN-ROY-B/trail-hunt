import "server-only";
import { timingSafeEqual } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import type { NextRequest, NextResponse } from "next/server";

export const ADMIN_COOKIE = "trail_admin";
const encoder = new TextEncoder();

function signingKey(): Uint8Array {
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("ADMIN_SESSION_SECRET must contain at least 32 characters");
  return encoder.encode(secret);
}

export function constantTimeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) {
    const padded = Buffer.alloc(Math.max(a.length, b.length, 1));
    const other = Buffer.alloc(padded.length);
    a.copy(padded);
    b.copy(other);
    timingSafeEqual(padded, other);
    return false;
  }
  return timingSafeEqual(a, b);
}

export async function createAdminSession(): Promise<string> {
  return new SignJWT({ role: "admin" })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(signingKey());
}

export async function verifyAdminToken(token?: string): Promise<boolean> {
  if (!token) return false;
  try {
    const { payload } = await jwtVerify(token, signingKey(), { algorithms: ["HS256"] });
    return payload.role === "admin";
  } catch {
    return false;
  }
}

export async function verifyAdminRequest(request: NextRequest): Promise<boolean> {
  return verifyAdminToken(request.cookies.get(ADMIN_COOKIE)?.value);
}

export function setAdminCookie(response: NextResponse, request: NextRequest, token: string): void {
  const isHttps = request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https";
  response.cookies.set(ADMIN_COOKIE, token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? "none" : "strict",
    path: "/",
    maxAge: 60 * 60 * 12,
  });
}
