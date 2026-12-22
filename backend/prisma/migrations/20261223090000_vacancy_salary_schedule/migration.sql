-- Оплата и график вакансии: видны в ERP и на сайте. Только новые столбцы
-- AlterTable
ALTER TABLE "Vacancy" ADD COLUMN     "salaryText" TEXT,
ADD COLUMN     "scheduleText" TEXT;

