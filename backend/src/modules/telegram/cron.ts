// src/modules/telegram/cron.ts
// Фоновые задачи бота: напоминания по заявкам, утренний дайджест, уборка
import cron, { type ScheduledTask } from "node-cron";
import { prisma } from "../../prisma";
import { LEAD_ROLES, employeeName } from "../../services/LeadService";
import { SCHOOL_TIMEZONE, formatSchoolTime, schoolHour } from "../../utils/time";
import { formatPhone } from "../../utils/phone";
import { telegramConfig } from "./config";
import { b, esc, lines } from "./format";
import { notify, notifyUser, sendToChat } from "./notifier";
import { isCategoryEnabled } from "./prefs";
import { buildLeadCard } from "./handlers/leads";
import { askApplicantResults, remindApplicantMeetings } from "./handlers/applicants";
import { remindTasks, sendTaskDigests } from "./handlers/tasks";
import { buildDaySummary } from "./handlers/today";
import { buildLeadsReport } from "./handlers/reports";
import { OPEN_LEAD_STATUSES } from "../../services/LeadService";

const UNASSIGNED_AFTER_MIN = 15;
const WORK_HOURS = { from: 8, to: 20 };

let tasks: ScheduledTask[] = [];

/** Заявки без ответственного дольше 15 минут (в рабочие часы) — одно напоминание */
export async function remindUnassignedLeads(now = new Date()) {
  const hour = schoolHour(now);
  if (hour < WORK_HOURS.from || hour >= WORK_HOURS.to) return 0;

  const leads = await prisma.lead.findMany({
    where: {
      status: "NEW",
      assigneeId: null,
      unassignedReminderAt: null,
      // Ночные заявки покрывает утренний дайджест — не устраиваем лавину в 8:00
      createdAt: { lte: new Date(now.getTime() - UNASSIGNED_AFTER_MIN * 60000), gte: new Date(now.getTime() - 3 * 3600000) },
    },
    include: { assignee: { select: { id: true, firstName: true, lastName: true } } },
    take: 20,
  });

  for (const lead of leads) {
    const minutes = Math.round((now.getTime() - lead.createdAt.getTime()) / 60000);
    const card = await buildLeadCard(lead);
    await notify({
      category: "leadReminders",
      roles: LEAD_ROLES,
      extraChatIds: telegramConfig.leadsChatIds,
      message: { ...card, text: `⏰ <b>Заявка ждёт ответственного уже ${minutes} мин</b>\n\n${card.text}` },
      entity: { type: "lead", id: lead.id },
    });
    await prisma.lead.update({ where: { id: lead.id }, data: { unassignedReminderAt: now } });
  }
  return leads.length;
}

/** За час до встречи — напоминание ответственному (или всем, если ответственного нет) */
export async function remindUpcomingMeetings(now = new Date()) {
  const leads = await prisma.lead.findMany({
    where: {
      status: "MEETING_SCHEDULED",
      meetingReminderAt: null,
      meetingAt: { gt: now, lte: new Date(now.getTime() + 60 * 60000) },
    },
    include: { assignee: { select: { id: true, firstName: true, lastName: true, user: { select: { id: true } } } } },
    take: 20,
  });

  for (const lead of leads) {
    const message = {
      text: lines(
        `⏰ <b>Встреча в ${formatSchoolTime(lead.meetingAt!)}</b> · заявка #${lead.id}`,
        "",
        `👤 ${b(lead.parentName)}${lead.grade ? ` · ${lead.grade} класс` : ""}`,
        `📞 ${esc(formatPhone(lead.phone))}`,
        lead.assignee ? `Ответственный: ${esc(employeeName(lead.assignee))}` : "⚠️ Ответственный не назначен"
      ),
    };
    if (lead.assignee?.user?.id) await notifyUser(lead.assignee.user.id, "leadReminders", message);
    else await notify({ category: "leadReminders", roles: LEAD_ROLES, message });
    await prisma.lead.update({ where: { id: lead.id }, data: { meetingReminderAt: now } });
  }
  return leads.length;
}

/** Наступил срок следующего шага (перезвонить и т.п.) — напоминаем ответственному */
export async function remindDueNextActions(now = new Date()) {
  const hour = schoolHour(now);
  if (hour < WORK_HOURS.from || hour >= WORK_HOURS.to) return 0;

  const leads = await prisma.lead.findMany({
    where: { status: { in: OPEN_LEAD_STATUSES }, nextActionAt: { lte: now }, nextActionRemindedAt: null },
    include: { assignee: { select: { id: true, firstName: true, lastName: true, user: { select: { id: true } } } } },
    take: 30,
  });

  for (const lead of leads) {
    const card = await buildLeadCard(lead);
    const message = { ...card, text: `⏰ <b>Пора: ${esc(lead.nextActionNote || "связаться с родителем")}</b>\n\n${card.text}` };
    if (lead.assignee?.user?.id) {
      await notifyUser(lead.assignee.user.id, "leadReminders", message, { type: "lead", id: lead.id });
    } else {
      await notify({ category: "leadReminders", roles: LEAD_ROLES, message, entity: { type: "lead", id: lead.id } });
    }
    await prisma.lead.update({ where: { id: lead.id }, data: { nextActionRemindedAt: now } });
  }
  return leads.length;
}

/** Еженедельный отчёт по приёму руководству */
export async function sendWeeklyReport() {
  const report = await buildLeadsReport(7);
  return notify({ category: "reports", roles: ["DEVELOPER", "DIRECTOR", "DEPUTY"], message: report });
}

/** Утренний дайджест всем, у кого он включён */
export async function sendMorningDigest(now = new Date()) {
  const users = await prisma.user.findMany({
    where: { deletedAt: null, telegramChatId: { not: null }, telegramBlockedAt: null },
    select: {
      id: true,
      role: true,
      employeeId: true,
      telegramChatId: true,
      telegramPrefs: true,
      employee: { select: { id: true, firstName: true, lastName: true, position: true } },
    },
  });

  let sent = 0;
  for (const user of users) {
    if (!isCategoryEnabled(user.role, user.telegramPrefs, "digest")) continue;
    try {
      const summary = await buildDaySummary(user, { digest: true, now });
      if (summary && (await sendToChat(user.telegramChatId!, summary))) sent++;
    } catch (error) {
      console.error(`[telegram] дайджест для пользователя ${user.id} не собран:`, error);
    }
  }
  return sent;
}

async function cleanup() {
  const monthsAgo = new Date(Date.now() - 60 * 24 * 3600000);
  await prisma.telegramMessageRef.deleteMany({ where: { createdAt: { lt: monthsAgo } } });
  await prisma.telegramLinkToken.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 24 * 3600000) } } });
}

function safe(name: string, fn: () => Promise<unknown>) {
  return async () => {
    try {
      await fn();
    } catch (error) {
      console.error(`[telegram] задача «${name}» упала:`, error);
    }
  };
}

export function startTelegramCron() {
  if (telegramConfig.cronDisabled || tasks.length) return;
  const options = { timezone: SCHOOL_TIMEZONE };
  tasks = [
    cron.schedule("*/5 * * * *", safe("напоминания", async () => {
      await remindUnassignedLeads();
      await remindUpcomingMeetings();
      await remindDueNextActions();
    }), options),
    // Отдельно от заявок: сбой в одном не глушит другое
    cron.schedule("*/5 * * * *", safe("соискатели", async () => {
      await remindApplicantMeetings();
      await askApplicantResults();
    }), options),
    // Несколько попыток за утро: повтор не дублирует, а перезапуск в 9:00 не оставит без напоминаний
    cron.schedule("*/30 9-11 * * 1-6", safe("сроки поручений", () => remindTasks()), options),
    cron.schedule("0 18 * * 1-6", safe("итог дня по поручениям", () => sendTaskDigests()), options),
    cron.schedule("0 9 * * 1", safe("отчёт", sendWeeklyReport), options),
    cron.schedule("30 8 * * 1-6", safe("дайджест", () => sendMorningDigest()), options),
    cron.schedule("15 3 * * *", safe("уборка", cleanup), options),
  ];
}

export function stopTelegramCron() {
  tasks.forEach((task) => task.stop());
  tasks = [];
}
