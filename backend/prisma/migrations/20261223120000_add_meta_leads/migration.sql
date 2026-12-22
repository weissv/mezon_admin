-- Заявки из форм Meta (Facebook/Instagram): свой канал, ответы формы и журнал загруженных лидов. Только новые объекты
-- AlterEnum
ALTER TYPE "LeadChannel" ADD VALUE IF NOT EXISTS 'META';

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "formAnswers" TEXT;

-- CreateTable
CREATE TABLE "MetaLeadImport" (
    "metaLeadId" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "leadId" INTEGER,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MetaLeadImport_pkey" PRIMARY KEY ("metaLeadId")
);
