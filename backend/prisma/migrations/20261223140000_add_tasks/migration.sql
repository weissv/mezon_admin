-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('NEW', 'WORK', 'CHECK', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TaskEventType" AS ENUM ('CREATED', 'TAKEN', 'MOVED', 'SUBMITTED', 'RETURNED', 'DONE', 'CANCELLED', 'REASSIGNED', 'EDITED', 'COMMENT', 'REMINDED');

-- CreateEnum
CREATE TYPE "TaskRhythm" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY');

-- CreateTable
CREATE TABLE "Task" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "result" TEXT,
    "status" "TaskStatus" NOT NULL DEFAULT 'NEW',
    "ownerId" INTEGER,
    "authorId" INTEGER,
    "dueOn" DATE NOT NULL,
    "firstDueOn" DATE NOT NULL,
    "moves" INTEGER NOT NULL DEFAULT 0,
    "isImportant" BOOLEAN NOT NULL DEFAULT false,
    "isPrivate" BOOLEAN NOT NULL DEFAULT false,
    "maintenanceRequestId" INTEGER,
    "templateId" INTEGER,
    "submittedOn" DATE,
    "remindedOn" DATE,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskEvent" (
    "id" SERIAL NOT NULL,
    "taskId" INTEGER NOT NULL,
    "type" "TaskEventType" NOT NULL,
    "authorId" INTEGER,
    "via" "ActivityVia" NOT NULL DEFAULT 'WEB',
    "text" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskTemplate" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "result" TEXT,
    "ownerId" INTEGER,
    "authorId" INTEGER,
    "rhythm" "TaskRhythm" NOT NULL,
    "weekday" INTEGER,
    "monthDay" INTEGER,
    "leadDays" INTEGER NOT NULL DEFAULT 0,
    "isImportant" BOOLEAN NOT NULL DEFAULT false,
    "isPrivate" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaskTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Task_status_dueOn_idx" ON "Task"("status", "dueOn");

-- CreateIndex
CREATE INDEX "Task_ownerId_status_idx" ON "Task"("ownerId", "status");

-- CreateIndex
CREATE INDEX "Task_authorId_status_idx" ON "Task"("authorId", "status");

-- CreateIndex
CREATE INDEX "Task_maintenanceRequestId_idx" ON "Task"("maintenanceRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "Task_templateId_firstDueOn_key" ON "Task"("templateId", "firstDueOn");

-- CreateIndex
CREATE INDEX "TaskEvent_taskId_createdAt_idx" ON "TaskEvent"("taskId", "createdAt");

-- CreateIndex
CREATE INDEX "TaskEvent_type_createdAt_idx" ON "TaskEvent"("type", "createdAt");

-- CreateIndex
CREATE INDEX "TaskTemplate_isActive_idx" ON "TaskTemplate"("isActive");

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_maintenanceRequestId_fkey" FOREIGN KEY ("maintenanceRequestId") REFERENCES "MaintenanceRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "TaskTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskEvent" ADD CONSTRAINT "TaskEvent_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskEvent" ADD CONSTRAINT "TaskEvent_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTemplate" ADD CONSTRAINT "TaskTemplate_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTemplate" ADD CONSTRAINT "TaskTemplate_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Раздел «Поручения»: завуч, администратор, бухгалтер и завхоз (директор и разработчик видят его и так)
UPDATE "RolePermission"
SET "modules" = array_append("modules", 'tasks'), "updatedAt" = CURRENT_TIMESTAMP
WHERE "role" IN ('DEPUTY', 'ADMIN', 'ACCOUNTANT', 'ZAVHOZ') AND NOT ('tasks' = ANY("modules"));
