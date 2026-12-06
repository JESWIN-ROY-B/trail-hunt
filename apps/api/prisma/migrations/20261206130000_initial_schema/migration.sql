-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "public"."EventPhase" AS ENUM ('LOBBY', 'STAGE_1', 'BREAK_1', 'STAGE_2', 'BREAK_2', 'STAGE_3', 'ENDED');

-- CreateEnum
CREATE TYPE "public"."LocationStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "public"."StartMode" AS ENUM ('MANUAL', 'AUTO');

-- CreateTable
CREATE TABLE "public"."events" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "name" TEXT NOT NULL DEFAULT 'Trail Hunt',
    "currentPhase" "public"."EventPhase" NOT NULL DEFAULT 'LOBBY',
    "activeStage" INTEGER,
    "stageLaunchTime" TIMESTAMPTZ(3),
    "bufferEndTime" TIMESTAMPTZ(3),
    "globalCutoffTime" TIMESTAMPTZ(3),
    "stageDurationSec" INTEGER NOT NULL DEFAULT 1800,
    "bufferDurationSec" INTEGER NOT NULL DEFAULT 120,
    "breakMessage" TEXT NOT NULL DEFAULT 'Take a breather, refill your water, and get ready for the next trail.',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."teams" (
    "teamCode" VARCHAR(24) NOT NULL,
    "eventId" TEXT NOT NULL DEFAULT 'default',
    "teamName" VARCHAR(80) NOT NULL,
    "members" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "checkedIn" BOOLEAN NOT NULL DEFAULT false,
    "activeSessionHash" VARCHAR(128),
    "totalScore" DECIMAL(8,2) NOT NULL DEFAULT 0,
    "totalElapsedSec" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "teams_pkey" PRIMARY KEY ("teamCode")
);

-- CreateTable
CREATE TABLE "public"."locations" (
    "locationId" VARCHAR(80) NOT NULL,
    "eventId" TEXT NOT NULL DEFAULT 'default',
    "stage" INTEGER NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "displayCode" CHAR(6) NOT NULL,
    "directions" TEXT NOT NULL,
    "sketchUrl" TEXT NOT NULL,
    "minTransitSeconds" INTEGER NOT NULL DEFAULT 60,
    "status" "public"."LocationStatus" NOT NULL DEFAULT 'ACTIVE',
    "isBackup" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "disabledAt" TIMESTAMPTZ(3),

    CONSTRAINT "locations_pkey" PRIMARY KEY ("locationId")
);

-- CreateTable
CREATE TABLE "public"."puzzles" (
    "puzzleId" VARCHAR(80) NOT NULL,
    "eventId" TEXT NOT NULL DEFAULT 'default',
    "stage" INTEGER NOT NULL,
    "locationId" VARCHAR(80) NOT NULL,
    "promptText" TEXT NOT NULL,
    "acceptedAnswers" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "puzzles_pkey" PRIMARY KEY ("puzzleId")
);

-- CreateTable
CREATE TABLE "public"."team_stages" (
    "eventId" TEXT NOT NULL DEFAULT 'default',
    "teamCode" VARCHAR(24) NOT NULL,
    "stage" INTEGER NOT NULL,
    "puzzleId" VARCHAR(80),
    "locationId" VARCHAR(80),
    "startedAt" TIMESTAMPTZ(3),
    "startMode" "public"."StartMode",
    "puzzleSolvedAt" TIMESTAMPTZ(3),
    "codeEnteredAt" TIMESTAMPTZ(3),
    "elapsedSec" INTEGER,
    "points" DECIMAL(8,2) NOT NULL DEFAULT 0,
    "fastClaimFlag" BOOLEAN NOT NULL DEFAULT false,
    "reroutedFromLocationId" VARCHAR(80),
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "team_stages_pkey" PRIMARY KEY ("teamCode","stage")
);

-- CreateTable
CREATE TABLE "public"."admin_sessions" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL DEFAULT 'default',
    "tokenHash" VARCHAR(128) NOT NULL,
    "role" VARCHAR(24) NOT NULL DEFAULT 'ADMIN',
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."idempotency_records" (
    "id" TEXT NOT NULL,
    "actorKey" VARCHAR(128) NOT NULL,
    "key" VARCHAR(128) NOT NULL,
    "bodyHash" VARCHAR(128) NOT NULL,
    "response" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."outbox_events" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL DEFAULT 'default',
    "type" VARCHAR(80) NOT NULL,
    "aggregateType" VARCHAR(40) NOT NULL,
    "aggregateId" VARCHAR(128) NOT NULL,
    "aggregateVersion" INTEGER NOT NULL,
    "audience" VARCHAR(24) NOT NULL,
    "targetTeamCode" VARCHAR(24),
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "availableAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "teams_eventId_checkedIn_teamCode_idx" ON "public"."teams"("eventId", "checkedIn", "teamCode");

-- CreateIndex
CREATE INDEX "locations_eventId_stage_status_isBackup_idx" ON "public"."locations"("eventId", "stage", "status", "isBackup");

-- CreateIndex
CREATE UNIQUE INDEX "locations_eventId_displayCode_key" ON "public"."locations"("eventId", "displayCode");

-- CreateIndex
CREATE INDEX "puzzles_eventId_stage_locationId_idx" ON "public"."puzzles"("eventId", "stage", "locationId");

-- CreateIndex
CREATE INDEX "team_stages_eventId_stage_locationId_codeEnteredAt_idx" ON "public"."team_stages"("eventId", "stage", "locationId", "codeEnteredAt");

-- CreateIndex
CREATE UNIQUE INDEX "admin_sessions_tokenHash_key" ON "public"."admin_sessions"("tokenHash");

-- CreateIndex
CREATE INDEX "admin_sessions_eventId_role_expiresAt_idx" ON "public"."admin_sessions"("eventId", "role", "expiresAt");

-- CreateIndex
CREATE INDEX "idempotency_records_expiresAt_idx" ON "public"."idempotency_records"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_records_actorKey_key_key" ON "public"."idempotency_records"("actorKey", "key");

-- CreateIndex
CREATE INDEX "outbox_events_publishedAt_availableAt_createdAt_idx" ON "public"."outbox_events"("publishedAt", "availableAt", "createdAt");

-- CreateIndex
CREATE INDEX "outbox_events_eventId_createdAt_idx" ON "public"."outbox_events"("eventId", "createdAt");

-- AddForeignKey
ALTER TABLE "public"."teams" ADD CONSTRAINT "teams_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "public"."events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."locations" ADD CONSTRAINT "locations_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "public"."events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."puzzles" ADD CONSTRAINT "puzzles_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "public"."events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."puzzles" ADD CONSTRAINT "puzzles_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "public"."locations"("locationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."team_stages" ADD CONSTRAINT "team_stages_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "public"."events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."team_stages" ADD CONSTRAINT "team_stages_teamCode_fkey" FOREIGN KEY ("teamCode") REFERENCES "public"."teams"("teamCode") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."team_stages" ADD CONSTRAINT "team_stages_puzzleId_fkey" FOREIGN KEY ("puzzleId") REFERENCES "public"."puzzles"("puzzleId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."team_stages" ADD CONSTRAINT "team_stages_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "public"."locations"("locationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."admin_sessions" ADD CONSTRAINT "admin_sessions_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "public"."events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."outbox_events" ADD CONSTRAINT "outbox_events_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "public"."events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

