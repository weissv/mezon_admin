-- CreateEnum
CREATE TYPE "LeadStatus" AS ENUM ('NEW', 'CONTACTED', 'MEETING_SCHEDULED', 'MEETING_DONE', 'ENROLLED', 'LOST', 'SPAM');

-- CreateEnum
CREATE TYPE "LeadChannel" AS ENUM ('WEBSITE', 'MANUAL');

-- CreateEnum
CREATE TYPE "LeadActivityType" AS ENUM ('CREATED', 'STATUS_CHANGED', 'ASSIGNED', 'COMMENT', 'MEETING_SET', 'NEXT_ACTION', 'REPEAT', 'EDITED');

-- CreateEnum
CREATE TYPE "ActivityVia" AS ENUM ('WEB', 'TELEGRAM', 'SYSTEM');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "telegramBlockedAt" TIMESTAMP(3),
ADD COLUMN     "telegramLinkedAt" TIMESTAMP(3),
ADD COLUMN     "telegramPrefs" JSONB,
ADD COLUMN     "telegramUsername" TEXT;

-- CreateTable
CREATE TABLE "Lead" (
    "id" SERIAL NOT NULL,
    "externalId" TEXT NOT NULL,
    "parentName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "childName" TEXT,
    "grade" INTEGER,
    "source" TEXT NOT NULL,
    "channel" "LeadChannel" NOT NULL DEFAULT 'WEBSITE',
    "contactMethod" TEXT,
    "quizScore" INTEGER,
    "quizMax" INTEGER,
    "quizTier" TEXT,
    "pageUrl" TEXT,
    "referrer" TEXT,
    "utmSource" TEXT,
    "utmMedium" TEXT,
    "utmCampaign" TEXT,
    "utmContent" TEXT,
    "utmTerm" TEXT,
    "userAgent" TEXT,
    "ip" TEXT,
    "consentAt" TIMESTAMP(3),
    "status" "LeadStatus" NOT NULL DEFAULT 'NEW',
    "assigneeId" INTEGER,
    "meetingAt" TIMESTAMP(3),
    "lostReason" TEXT,
    "firstResponseAt" TIMESTAMP(3),
    "nextActionAt" TIMESTAMP(3),
    "nextActionNote" TEXT,
    "repeatCount" INTEGER NOT NULL DEFAULT 0,
    "lastRepeatAt" TIMESTAMP(3),
    "unassignedReminderAt" TIMESTAMP(3),
    "meetingReminderAt" TIMESTAMP(3),
    "nextActionRemindedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadActivity" (
    "id" SERIAL NOT NULL,
    "leadId" INTEGER NOT NULL,
    "type" "LeadActivityType" NOT NULL,
    "authorId" INTEGER,
    "via" "ActivityVia" NOT NULL DEFAULT 'WEB',
    "text" TEXT,
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelegramMessageRef" (
    "id" SERIAL NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" INTEGER NOT NULL,
    "chatId" TEXT NOT NULL,
    "messageId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TelegramMessageRef_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelegramLinkToken" (
    "id" SERIAL NOT NULL,
    "token" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TelegramLinkToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Lead_externalId_key" ON "Lead"("externalId");

-- CreateIndex
CREATE INDEX "Lead_status_createdAt_idx" ON "Lead"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Lead_phone_idx" ON "Lead"("phone");

-- CreateIndex
CREATE INDEX "Lead_assigneeId_idx" ON "Lead"("assigneeId");

-- CreateIndex
CREATE INDEX "Lead_meetingAt_idx" ON "Lead"("meetingAt");

-- CreateIndex
CREATE INDEX "Lead_nextActionAt_idx" ON "Lead"("nextActionAt");

-- CreateIndex
CREATE INDEX "LeadActivity_leadId_createdAt_idx" ON "LeadActivity"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "TelegramMessageRef_entityType_entityId_idx" ON "TelegramMessageRef"("entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramMessageRef_chatId_messageId_key" ON "TelegramMessageRef"("chatId", "messageId");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramLinkToken_token_key" ON "TelegramLinkToken"("token");

-- CreateIndex
CREATE INDEX "TelegramLinkToken_userId_idx" ON "TelegramLinkToken"("userId");

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadActivity" ADD CONSTRAINT "LeadActivity_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadActivity" ADD CONSTRAINT "LeadActivity_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramLinkToken" ADD CONSTRAINT "TelegramLinkToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Data: раздел «Заявки с сайта» для завуча и администратора
-- (DEVELOPER и DIRECTOR видят все модули автоматически)
UPDATE "RolePermission"
SET "modules" = array_append("modules", 'leads'), "updatedAt" = CURRENT_TIMESTAMP
WHERE "role" IN ('DEPUTY', 'ADMIN') AND NOT ('leads' = ANY("modules"));

-- Data: существующие привязки Telegram считаем привязанными с момента миграции
UPDATE "User" SET "telegramLinkedAt" = CURRENT_TIMESTAMP WHERE "telegramChatId" IS NOT NULL;
