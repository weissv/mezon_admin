-- Звонки могут действовать только для части классов (разное время обеда
-- у начальной и средней школы). NULL означает «без ограничения».
ALTER TABLE "TimeSlot" ADD COLUMN IF NOT EXISTS "minGrade" INTEGER;
ALTER TABLE "TimeSlot" ADD COLUMN IF NOT EXISTS "maxGrade" INTEGER;
