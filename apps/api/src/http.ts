import type { NextFunction, Request, Response } from "express";

export class HttpError extends Error {
  constructor(public readonly status: number, message: string, public readonly code = "REQUEST_FAILED") { super(message); this.name = "HttpError"; }
}
export function asyncRoute(handler: (request: Request, response: Response, next: NextFunction) => Promise<unknown>) {
  return (request: Request, response: Response, next: NextFunction) => { void handler(request, response, next).catch(next); };
}
export function errorHandler(error: unknown, _request: Request, response: Response, _next: NextFunction) {
  if (error instanceof HttpError) return response.status(error.status).json({ error: error.message, code: error.code });
  if (error && typeof error === "object" && "code" in error && error.code === "P2002") return response.status(409).json({ error: "A record with that identifier already exists.", code: "CONFLICT" });
  if (error && typeof error === "object" && "code" in error && error.code === "P2028") {
    console.error("Prisma transaction unavailable", error);
    response.setHeader("Retry-After", "2");
    return response.status(503).json({ error: "The hunt database is temporarily busy. Refresh your team view and try again in a moment.", code: "DATABASE_BUSY" });
  }
  console.error("Unhandled API error", error);
  return response.status(500).json({ error: "The server could not complete this request.", code: "INTERNAL_ERROR" });
}
export function bodyObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "Request body must be a JSON object", "INVALID_BODY");
  return value as Record<string, unknown>;
}
export function requiredText(value: unknown, label: string, max = 500): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) throw new HttpError(400, `${label} is required`, "INVALID_INPUT");
  return value.trim();
}
export function parseJsonArrayOrCsv(body: Record<string, unknown>): Array<Record<string, unknown>> {
  if (Array.isArray(body.items)) return body.items.map((item) => bodyObject(item));
  if (typeof body.json === "string" && body.json.trim()) {
    let parsed: unknown;
    try { parsed = JSON.parse(body.json); } catch { throw new HttpError(400, "The JSON import could not be parsed"); }
    if (!Array.isArray(parsed)) throw new HttpError(400, "The JSON import must be an array");
    return parsed.map((item) => bodyObject(item));
  }
  if (typeof body.csv === "string" && body.csv.trim()) {
    const lines = body.csv.trim().split(/\r?\n/);
    const parseLine = (line: string) => {
      const cells: string[] = []; let cell = ""; let quoted = false;
      for (let i = 0; i < line.length; i++) { const ch = line[i]; if (ch === '"' && quoted && line[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = !quoted; else if (ch === "," && !quoted) { cells.push(cell.trim()); cell = ""; } else cell += ch; }
      cells.push(cell.trim()); return cells;
    };
    const headers = parseLine(lines.shift() ?? "").map((header) => header.replace(/^\uFEFF/, ""));
    return lines.filter((line) => line.trim()).map((line) => Object.fromEntries(parseLine(line).map((cell, index) => [headers[index], cell])));
  }
  return [];
}
