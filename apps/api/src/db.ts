import "dotenv/config";
import { PrismaClient, EventPhase } from "@prisma/client";

function runtimeDatabaseUrl() {
  const configured = process.env.DATABASE_URL;
  if (!configured) return undefined;
  const url = new URL(configured);
  if (url.port === "6543" && url.hostname.endsWith(".pooler.supabase.com")) {
    url.searchParams.set("pgbouncer", "true");
  }
  return url.toString();
}

const globalForPrisma = globalThis as unknown as { trailPrisma?: PrismaClient };
export const prisma = globalForPrisma.trailPrisma ?? new PrismaClient({ datasourceUrl: runtimeDatabaseUrl(), log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"] });
if (process.env.NODE_ENV !== "production") globalForPrisma.trailPrisma = prisma;

export async function ensureEvent() {
  const event = await prisma.event.upsert({
    where: { id: "default" },
    create: { id: "default", name: process.env.EVENT_NAME || "Trail Hunt", currentPhase: EventPhase.LOBBY },
    update: {},
  });
  await prisma.eventConfig.upsert({ where: { eventId: event.id }, create: { eventId: event.id }, update: {} });
  return event;
}
