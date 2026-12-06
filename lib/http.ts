import { NextResponse } from "next/server";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "HttpError";
  }
}

export function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function parseJson<T>(request: Request): Promise<T> {
  try {
    return await request.json() as T;
  } catch {
    throw new HttpError(400, "Request body must be valid JSON");
  }
}

export function handleApiError(error: unknown) {
  if (error instanceof HttpError) return jsonError(error.message, error.status);
  const message = error instanceof Error ? error.message : "Unexpected server error";
  if (message.includes("not configured")) return jsonError(message, 503);
  console.error("API request failed:", error);
  return jsonError("The request could not be completed. Please try again or contact an organizer.", 500);
}
