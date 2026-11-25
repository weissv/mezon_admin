-- AlterEnum
ALTER TYPE "StudentDocumentCategory" ADD VALUE IF NOT EXISTS 'ORDER';
ALTER TYPE "MaintenanceStatus" ADD VALUE IF NOT EXISTS 'READY_FOR_PICKUP';
ALTER TYPE "EmployeeAttendanceStatus" ADD VALUE IF NOT EXISTS 'LATE';

-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "OrderType" AS ENUM (
    'HIRE',
    'FIRE',
    'TRANSFER',
    'VACATION',
    'SICK_LEAVE',
    'BUSINESS_TRIP',
    'BONUS',
    'DISCIPLINARY',
    'GENERAL',
    'OTHER'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "OrderStatus" AS ENUM ('DRAFT', 'SIGNED', 'CANCELLED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- CreateTable
CREATE TABLE IF NOT EXISTS "SchoolOrder" (
    "id" SERIAL NOT NULL,
    "number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "type" "OrderType" NOT NULL DEFAULT 'GENERAL',
    "status" "OrderStatus" NOT NULL DEFAULT 'DRAFT',
    "orderDate" TIMESTAMP(3) NOT NULL,
    "effectiveDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "content" TEXT,
    "basis" TEXT,
    "signedBy" TEXT,
    "signedAt" TIMESTAMP(3),
    "employeeId" INTEGER,
    "documentId" INTEGER,
    "templateId" INTEGER,
    "createdById" INTEGER,
    "meta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SchoolOrder_pkey" PRIMARY KEY ("id")
);

-- AlterTable: EmployeeAttendance
ALTER TABLE "EmployeeAttendance" ADD COLUMN IF NOT EXISTS "checkInTime" TEXT;
ALTER TABLE "EmployeeAttendance" ADD COLUMN IF NOT EXISTS "checkOutTime" TEXT;
ALTER TABLE "EmployeeAttendance" ADD COLUMN IF NOT EXISTS "markedById" INTEGER;
ALTER TABLE "EmployeeAttendance" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "EmployeeAttendance" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable: MaintenanceRequest
ALTER TABLE "MaintenanceRequest" ADD COLUMN IF NOT EXISTS "readyForPickupById" INTEGER;
ALTER TABLE "MaintenanceRequest" ADD COLUMN IF NOT EXISTS "readyForPickupAt" TIMESTAMP(3);
ALTER TABLE "MaintenanceRequest" ADD COLUMN IF NOT EXISTS "pickupNote" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "SchoolOrder_documentId_key" ON "SchoolOrder"("documentId");
CREATE INDEX IF NOT EXISTS "SchoolOrder_employeeId_orderDate_idx" ON "SchoolOrder"("employeeId", "orderDate");
CREATE INDEX IF NOT EXISTS "SchoolOrder_type_status_idx" ON "SchoolOrder"("type", "status");
CREATE INDEX IF NOT EXISTS "SchoolOrder_orderDate_idx" ON "SchoolOrder"("orderDate");
CREATE INDEX IF NOT EXISTS "SchoolOrder_number_idx" ON "SchoolOrder"("number");
CREATE INDEX IF NOT EXISTS "EmployeeAttendance_date_status_idx" ON "EmployeeAttendance"("date", "status");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "SchoolOrder" ADD CONSTRAINT "SchoolOrder_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "SchoolOrder" ADD CONSTRAINT "SchoolOrder_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "SchoolOrder" ADD CONSTRAINT "SchoolOrder_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "DocumentTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "SchoolOrder" ADD CONSTRAINT "SchoolOrder_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "EmployeeAttendance" ADD CONSTRAINT "EmployeeAttendance_markedById_fkey" FOREIGN KEY ("markedById") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "MaintenanceRequest" ADD CONSTRAINT "MaintenanceRequest_readyForPickupById_fkey" FOREIGN KEY ("readyForPickupById") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
