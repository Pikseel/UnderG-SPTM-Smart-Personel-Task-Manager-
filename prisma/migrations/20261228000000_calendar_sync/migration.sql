-- CreateEnum
CREATE TYPE "SyncOutcome" AS ENUM ('LOCAL_KEPT', 'REMOTE_KEPT', 'UNRESOLVED');

-- AlterTable
ALTER TABLE "CalendarAccount" ADD COLUMN     "needsReconnect" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "SyncNotice" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "syncRecordId" UUID,
    "title" TEXT NOT NULL,
    "outcome" "SyncOutcome" NOT NULL,
    "replaced" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SyncNotice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SyncNotice_ownerId_createdAt_idx" ON "SyncNotice"("ownerId", "createdAt");

-- AddForeignKey
ALTER TABLE "SyncNotice" ADD CONSTRAINT "SyncNotice_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncNotice" ADD CONSTRAINT "SyncNotice_syncRecordId_fkey" FOREIGN KEY ("syncRecordId") REFERENCES "SyncRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE;

