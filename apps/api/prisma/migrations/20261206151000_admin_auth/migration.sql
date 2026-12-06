CREATE TABLE "admins" (
  "id" TEXT NOT NULL,
  "eventId" TEXT NOT NULL DEFAULT 'default',
  "username" VARCHAR(120) NOT NULL,
  "passwordHash" VARCHAR(255) NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "admins_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "admins_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "admins_eventId_username_key" ON "admins"("eventId", "username");
ALTER TABLE "admin_sessions" ADD COLUMN "adminId" TEXT;
ALTER TABLE "admin_sessions" ADD CONSTRAINT "admin_sessions_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "admin_sessions_adminId_idx" ON "admin_sessions"("adminId");
