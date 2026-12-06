CREATE TABLE "event_configs" (
  "eventId" TEXT NOT NULL DEFAULT 'default',
  "registrationOpen" BOOLEAN NOT NULL DEFAULT false,
  "singleDeviceLock" BOOLEAN NOT NULL DEFAULT true,
  "minimumTransitSec" INTEGER NOT NULL DEFAULT 20,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "event_configs_pkey" PRIMARY KEY ("eventId"),
  CONSTRAINT "event_configs_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "event_configs" ("eventId", "updatedAt") VALUES ('default', CURRENT_TIMESTAMP) ON CONFLICT ("eventId") DO NOTHING;
