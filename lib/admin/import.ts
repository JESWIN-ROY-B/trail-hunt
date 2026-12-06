import { HttpError } from "@/lib/http";
import { parseCsv } from "@/lib/csv";

export function importRows(body: Record<string, unknown>): Array<Record<string, unknown>> {
  if (Array.isArray(body.items)) return body.items.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null);
  if (typeof body.json === "string") {
    try {
      const parsed: unknown = JSON.parse(body.json);
      const list = Array.isArray(parsed) ? parsed : typeof parsed === "object" && parsed !== null && "items" in parsed && Array.isArray((parsed as { items: unknown }).items) ? (parsed as { items: unknown[] }).items : null;
      if (!list) throw new Error("expected an array or { items: [] }");
      return list.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null);
    } catch (error) { throw new HttpError(400, `Invalid JSON import: ${error instanceof Error ? error.message : "invalid data"}`); }
  }
  if (typeof body.csv === "string") return parseCsv(body.csv) as Array<Record<string, unknown>>;
  throw new HttpError(400, "Provide items, JSON, or CSV data");
}

export function stringField(value: unknown, name: string, maxLength = 5000): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new HttpError(400, `${name} is required and must be at most ${maxLength} characters`);
  return value.trim();
}

export function stageField(value: unknown): 1 | 2 | 3 {
  const stage = Number(value);
  if (stage !== 1 && stage !== 2 && stage !== 3) throw new HttpError(400, "Stage must be 1, 2, or 3");
  return stage;
}
