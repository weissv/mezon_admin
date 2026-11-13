ALTER TABLE "MaintenanceRequest" ADD COLUMN IF NOT EXISTS "isUnrepairable" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MaintenanceRequest" ADD COLUMN IF NOT EXISTS "unrepairableReason" TEXT;
ALTER TABLE "MaintenanceRequest" ADD COLUMN IF NOT EXISTS "needsReplacement" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MaintenanceRequest" ADD COLUMN IF NOT EXISTS "replacementRequestId" INTEGER;
