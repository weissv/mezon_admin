-- Подгруппы: класс может делиться на две половины (или смешанные группы параллели).
ALTER TABLE "ScheduleSlot" ADD COLUMN IF NOT EXISTS "subgroup" INTEGER NOT NULL DEFAULT 0;

DROP INDEX IF EXISTS "ScheduleSlot_dayOfWeek_timeSlotId_groupId_key";
CREATE UNIQUE INDEX IF NOT EXISTS "ScheduleSlot_dayOfWeek_timeSlotId_groupId_subgroup_key"
  ON "ScheduleSlot"("dayOfWeek", "timeSlotId", "groupId", "subgroup");

-- Совместный урок нескольких классов: список классов через «+» («1-А+1-Б»)
ALTER TABLE "ScheduleSlot" ADD COLUMN IF NOT EXISTS "jointKey" TEXT;
