// src/services/taskSchedule.ts
// Регулярные поручения ставятся и тогда, когда Telegram-бот выключен
import cron, { type ScheduledTask } from "node-cron";
import { SCHOOL_TIMEZONE, schoolHour } from "../utils/time";
import { TaskService } from "./TaskService";

let task: ScheduledTask | null = null;
let startTimer: NodeJS.Timeout | null = null;

const run = async () => {
  try {
    const created = await TaskService.generateRegular();
    if (created) console.log(`[tasks] поставлено регулярных поручений: ${created}`);
  } catch (error) {
    console.error("[tasks] регулярные поручения не поставлены:", error);
  }
};

export function startTaskSchedule() {
  if (task) return;
  // Каждые 15 минут с 8 до 21: выкладка или сбой в 8:00 не оставят день без поручений
  task = cron.schedule("*/15 8-20 * * *", run, { timezone: SCHOOL_TIMEZONE });
  const hour = schoolHour();
  // Минута на запуск бота: иначе о новом поручении некому сообщить
  if (hour >= 8 && hour < 21) startTimer = setTimeout(run, 60_000).unref();
}

export function stopTaskSchedule() {
  if (startTimer) clearTimeout(startTimer);
  startTimer = null;
  task?.stop();
  task = null;
}
