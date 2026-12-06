import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/auth/admin";
import { handleApiError, jsonError } from "@/lib/http";

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host;
    const allowedHosts = [request.nextUrl.host, request.headers.get("x-forwarded-host"), request.headers.get("host")].filter((host): host is string => Boolean(host)).flatMap((value) => value.split(",").map((item) => item.trim()));
    return allowedHosts.includes(originHost);
  } catch { return false; }
}

export async function adminGuard(request: NextRequest): Promise<NextResponse | null> {
  if (!await verifyAdminRequest(request)) return jsonError("Administrator authentication required", 401);
  if (request.method !== "GET" && request.method !== "HEAD" && !isSameOrigin(request)) return jsonError("Cross-origin admin requests are not allowed", 403);
  return null;
}

export async function adminRoute<T>(request: NextRequest, handler: () => Promise<T | NextResponse>): Promise<NextResponse> {
  const denied = await adminGuard(request);
  if (denied) return denied;
  try {
    const result = await handler();
    return result instanceof NextResponse ? result : NextResponse.json(result);
  } catch (error) { return handleApiError(error); }
}
