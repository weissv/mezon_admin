-- CreateEnum
CREATE TYPE "ApplicantStage" AS ENUM ('NEW', 'CONTACTED', 'INTERVIEW', 'TRIAL', 'DECISION', 'HIRED', 'REJECTED', 'DECLINED', 'RESERVE');

-- CreateEnum
CREATE TYPE "VacancyStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "VacancyCategory" AS ENUM ('TEACHING', 'STAFF');

-- CreateEnum
CREATE TYPE "TrialFormat" AS ENUM ('NONE', 'LESSON', 'DAY');

-- CreateEnum
CREATE TYPE "ApplicantMeetingKind" AS ENUM ('INTERVIEW', 'TRIAL_LESSON', 'TRIAL_DAY');

-- CreateEnum
CREATE TYPE "ApplicantMeetingOutcome" AS ENUM ('PLANNED', 'ATTENDED', 'NO_SHOW', 'CANCELLED', 'RESCHEDULED');

-- CreateEnum
CREATE TYPE "ApplicantVerdict" AS ENUM ('FIT', 'UNSURE', 'NOT_FIT');

-- CreateEnum
CREATE TYPE "ApplicantActivityType" AS ENUM ('CREATED', 'STAGE_CHANGED', 'COMMENT', 'MEETING_SET', 'MEETING_RESULT', 'EDITED', 'FILE', 'FLAG');

-- CreateTable
CREATE TABLE "Vacancy" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "category" "VacancyCategory" NOT NULL DEFAULT 'TEACHING',
    "trialFormat" "TrialFormat" NOT NULL DEFAULT 'NONE',
    "headcount" INTEGER NOT NULL DEFAULT 1,
    "status" "VacancyStatus" NOT NULL DEFAULT 'OPEN',
    "isPrivate" BOOLEAN NOT NULL DEFAULT false,
    "responsibleId" INTEGER,
    "notes" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vacancy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Applicant" (
    "id" SERIAL NOT NULL,
    "fullName" TEXT NOT NULL,
    "phone" TEXT,
    "phoneExtra" TEXT,
    "vacancyId" INTEGER,
    "source" TEXT NOT NULL DEFAULT 'Другое',
    "stage" "ApplicantStage" NOT NULL DEFAULT 'NEW',
    "responsibleId" INTEGER,
    "closeReason" TEXT,
    "trialSkipReason" TEXT,
    "doNotInvite" BOOLEAN NOT NULL DEFAULT false,
    "doNotInviteReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Applicant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApplicantMeeting" (
    "id" SERIAL NOT NULL,
    "applicantId" INTEGER NOT NULL,
    "kind" "ApplicantMeetingKind" NOT NULL DEFAULT 'INTERVIEW',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "durationMin" INTEGER NOT NULL DEFAULT 40,
    "place" TEXT,
    "topic" TEXT,
    "confirmed" BOOLEAN NOT NULL DEFAULT false,
    "outcome" "ApplicantMeetingOutcome" NOT NULL DEFAULT 'PLANNED',
    "verdict" "ApplicantVerdict",
    "scores" JSONB,
    "summary" TEXT,
    "resultAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApplicantMeeting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApplicantFile" (
    "id" SERIAL NOT NULL,
    "applicantId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "uploadedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApplicantFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApplicantActivity" (
    "id" SERIAL NOT NULL,
    "applicantId" INTEGER NOT NULL,
    "type" "ApplicantActivityType" NOT NULL,
    "authorId" INTEGER,
    "via" "ActivityVia" NOT NULL DEFAULT 'WEB',
    "text" TEXT,
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApplicantActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_ApplicantMeetingInterviewers" (
    "A" INTEGER NOT NULL,
    "B" INTEGER NOT NULL,

    CONSTRAINT "_ApplicantMeetingInterviewers_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "Vacancy_status_idx" ON "Vacancy"("status");

-- CreateIndex
CREATE INDEX "Applicant_stage_updatedAt_idx" ON "Applicant"("stage", "updatedAt");

-- CreateIndex
CREATE INDEX "Applicant_phone_idx" ON "Applicant"("phone");

-- CreateIndex
CREATE INDEX "Applicant_phoneExtra_idx" ON "Applicant"("phoneExtra");

-- CreateIndex
CREATE INDEX "Applicant_vacancyId_idx" ON "Applicant"("vacancyId");

-- CreateIndex
CREATE INDEX "Applicant_responsibleId_idx" ON "Applicant"("responsibleId");

-- CreateIndex
CREATE INDEX "ApplicantMeeting_startsAt_idx" ON "ApplicantMeeting"("startsAt");

-- CreateIndex
CREATE INDEX "ApplicantMeeting_applicantId_startsAt_idx" ON "ApplicantMeeting"("applicantId", "startsAt");

-- CreateIndex
CREATE INDEX "ApplicantMeeting_outcome_startsAt_idx" ON "ApplicantMeeting"("outcome", "startsAt");

-- CreateIndex
CREATE INDEX "ApplicantFile_applicantId_idx" ON "ApplicantFile"("applicantId");

-- CreateIndex
CREATE INDEX "ApplicantActivity_applicantId_createdAt_idx" ON "ApplicantActivity"("applicantId", "createdAt");

-- CreateIndex
CREATE INDEX "_ApplicantMeetingInterviewers_B_index" ON "_ApplicantMeetingInterviewers"("B");

-- AddForeignKey
ALTER TABLE "Vacancy" ADD CONSTRAINT "Vacancy_responsibleId_fkey" FOREIGN KEY ("responsibleId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Applicant" ADD CONSTRAINT "Applicant_vacancyId_fkey" FOREIGN KEY ("vacancyId") REFERENCES "Vacancy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Applicant" ADD CONSTRAINT "Applicant_responsibleId_fkey" FOREIGN KEY ("responsibleId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicantMeeting" ADD CONSTRAINT "ApplicantMeeting_applicantId_fkey" FOREIGN KEY ("applicantId") REFERENCES "Applicant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicantFile" ADD CONSTRAINT "ApplicantFile_applicantId_fkey" FOREIGN KEY ("applicantId") REFERENCES "Applicant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicantActivity" ADD CONSTRAINT "ApplicantActivity_applicantId_fkey" FOREIGN KEY ("applicantId") REFERENCES "Applicant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicantActivity" ADD CONSTRAINT "ApplicantActivity_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ApplicantMeetingInterviewers" ADD CONSTRAINT "_ApplicantMeetingInterviewers_A_fkey" FOREIGN KEY ("A") REFERENCES "ApplicantMeeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ApplicantMeetingInterviewers" ADD CONSTRAINT "_ApplicantMeetingInterviewers_B_fkey" FOREIGN KEY ("B") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Раздел «Соискатели»: завуч и администратор (директор и разработчик видят всё)
UPDATE "RolePermission"
SET "modules" = array_append("modules", 'applicants'), "updatedAt" = CURRENT_TIMESTAMP
WHERE "role" IN ('DEPUTY', 'ADMIN') AND NOT ('applicants' = ANY("modules"));
