-- «Работа у нас»: вакансии на сайте и отклики. Только новые столбцы
-- AlterTable
ALTER TABLE "Vacancy" ADD COLUMN     "isPublic" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "publicText" TEXT;

-- AlterTable
ALTER TABLE "Applicant" ADD COLUMN     "consentAt" TIMESTAMP(3),
ADD COLUMN     "externalId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Applicant_externalId_key" ON "Applicant"("externalId");

