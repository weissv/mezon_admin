-- Приём соискателя в сотрудники и отметки бота о встречах. Только новые столбцы
-- AlterTable
ALTER TABLE "Applicant" ADD COLUMN     "employeeId" INTEGER;

-- AlterTable
ALTER TABLE "ApplicantMeeting" ADD COLUMN     "reminderAt" TIMESTAMP(3),
ADD COLUMN     "resultAskedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Applicant_employeeId_idx" ON "Applicant"("employeeId");

-- AddForeignKey
ALTER TABLE "Applicant" ADD CONSTRAINT "Applicant_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

