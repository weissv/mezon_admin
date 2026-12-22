// src/modules/telegram/handlers/today.ts
// «Мой день» и утренний дайджест — сводка по роли сотрудника
import type { Context, Telegraf } from "telegraf";
import type { Role } from "@prisma/client";
import { prisma } from "../../../prisma";
import { LEAD_ROLES, OPEN_LEAD_STATUSES } from "../../../services/LeadService";
import { formatSchoolDate, formatSchoolTime, schoolDayKey, schoolDayOfWeek, startOfSchoolDay } from "../../../utils/time";
import { formatPhone } from "../../../utils/phone";
import { erpLink } from "../config";
import { b, esc, lines } from "../format";
import { hasRole, type StaffUser } from "../auth";
import { requireStaff } from "../context";
import { tasksSection } from "./tasks";
import { applicantsSection } from "./applicants";

type DigestUser = Pick<StaffUser, "id" | "role" | "employeeId" | "employee">;

interface Section {
  title: string;
  rows: string[];
}

async function lessonsToday(user: DigestUser, now: Date): Promise<Section | null> {
  const slots = await prisma.scheduleSlot.findMany({
    where: { teacherId: user.employeeId, dayOfWeek: schoolDayOfWeek(now), isActive: true },
    include: { timeSlot: true, subject: { select: { name: true } }, room: { select: { name: true } } },
    orderBy: { timeSlot: { startTime: "asc" } },
  });
  if (!slots.length) return null;

  const groups = await prisma.group.findMany({
    where: { id: { in: Array.from(new Set(slots.map((slot) => slot.groupId))) } },
    select: { id: true, name: true },
  });
  const groupName = new Map(groups.map((group) => [group.id, group.name]));

  // Совместный урок у нескольких классов в одно время — одна строка: «1-А, 1-Б»
  const lessons = new Map<string, { slot: (typeof slots)[number]; classes: string[] }>();
  for (const slot of slots) {
    const key = `${slot.timeSlotId}|${slot.subject.name}|${slot.room?.name ?? ""}`;
    const label = `${groupName.get(slot.groupId) ?? ""}${slot.subgroup ? ` (${slot.subgroup} гр.)` : ""}`;
    const entry = lessons.get(key);
    if (entry) entry.classes.push(label);
    else lessons.set(key, { slot, classes: [label] });
  }

  return {
    title: `📚 Уроки (${lessons.size})`,
    rows: [...lessons.values()].map(
      ({ slot, classes }) =>
        `${slot.timeSlot.startTime}–${slot.timeSlot.endTime} · ${esc(slot.subject.name)} · ${esc(classes.join(", "))}${slot.room ? ` · ${esc(slot.room.name)}` : ""}`
    ),
  };
}

async function leadsSection(user: DigestUser, now: Date, digest: boolean): Promise<Section | null> {
  if (!hasRole(user, LEAD_ROLES)) return null;
  const todayStart = startOfSchoolDay(now);
  const tomorrowStart = startOfSchoolDay(now, 1);

  const [meetings, unassigned, mine, yesterday, overdueMine] = await Promise.all([
    prisma.lead.findMany({
      where: { meetingAt: { gte: todayStart, lt: tomorrowStart }, status: { in: OPEN_LEAD_STATUSES } },
      select: { id: true, parentName: true, phone: true, meetingAt: true, grade: true, assigneeId: true },
      orderBy: { meetingAt: "asc" },
      take: 10,
    }),
    prisma.lead.count({ where: { status: "NEW", assigneeId: null } }),
    prisma.lead.count({ where: { assigneeId: user.employeeId, status: { in: OPEN_LEAD_STATUSES } } }),
    digest
      ? prisma.lead.count({ where: { createdAt: { gte: startOfSchoolDay(now, -1), lt: todayStart }, status: { not: "SPAM" } } })
      : Promise.resolve(0),
    prisma.lead.count({
      where: { assigneeId: user.employeeId, status: { in: OPEN_LEAD_STATUSES }, nextActionAt: { lt: now } },
    }),
  ]);

  const rows = [
    digest && yesterday ? `🆕 Вчера пришло заявок: ${b(yesterday)}` : null,
    unassigned ? `⏳ Ждут ответственного: ${b(unassigned)}` : null,
    mine ? `✋ У вас в работе: ${b(mine)}` : null,
    overdueMine ? `🔴 Просроченные шаги по вашим заявкам: ${b(overdueMine)} — /my` : null,
    ...meetings.map(
      (lead) =>
        `📅 ${formatSchoolTime(lead.meetingAt!)} — ${esc(lead.parentName)}${lead.grade ? `, ${lead.grade} кл.` : ""} · ${esc(formatPhone(lead.phone))}${lead.assigneeId === user.employeeId ? " (ваша)" : ""}`
    ),
  ].filter((row): row is string => Boolean(row));

  return rows.length ? { title: "🎓 Приём учеников", rows } : null;
}

async function approvalsSection(user: DigestUser): Promise<Section | null> {
  const role = user.role as Role;
  const rows: string[] = [];

  if (role === "DIRECTOR" || role === "DEPUTY" || role === "DEVELOPER") {
    const requesterFilter =
      role === "DEPUTY"
        ? { requester: { user: { role: "TEACHER" as Role } } }
        : role === "DIRECTOR"
          ? { requester: { user: { role: { not: "TEACHER" as Role } } } }
          : {};
    const [maintenance, procurement] = await Promise.all([
      prisma.maintenanceRequest.count({ where: { status: "PENDING", ...requesterFilter } }),
      role === "DEPUTY" ? Promise.resolve(0) : prisma.purchaseOrder.count({ where: { status: "PENDING" } }),
    ]);
    if (maintenance) rows.push(`🔧 Заявки ждут вашего решения: ${b(maintenance)}`);
    if (procurement) rows.push(`📦 Закупки на одобрении: ${b(procurement)}`);
  }

  if (role === "ZAVHOZ") {
    const [toDo, orders] = await Promise.all([
      prisma.maintenanceRequest.count({ where: { status: { in: ["APPROVED", "IN_PROGRESS", "READY_FOR_PICKUP"] } } }),
      prisma.purchaseOrder.count({ where: { status: { in: ["APPROVED", "ORDERED", "PARTIALLY_DELIVERED", "DELIVERED"] } } }),
    ]);
    if (toDo) rows.push(`🔧 Заявки к исполнению: ${b(toDo)}`);
    if (orders) rows.push(`📦 Закупки в работе: ${b(orders)}`);
  }

  const [mine, readyForPickup] = await Promise.all([
    prisma.maintenanceRequest.count({
      where: { requesterId: user.employeeId, status: { in: ["PENDING", "APPROVED", "IN_PROGRESS"] } },
    }),
    prisma.maintenanceRequest.count({
      where: { requesterId: user.employeeId, status: "READY_FOR_PICKUP" },
    }),
  ]);
  if (readyForPickup) rows.push(`📦 Готово к выдаче (можно забирать): ${b(readyForPickup)}`);
  if (mine) rows.push(`🗂 Ваши заявки в процессе: ${b(mine)}`);

  return rows.length ? { title: "✅ Заявки и согласования", rows } : null;
}

async function staffAttendanceSection(user: DigestUser, now: Date): Promise<Section | null> {
  if (!hasRole(user, ["DEVELOPER", "DIRECTOR", "DEPUTY", "ADMIN"])) return null;
  const key = schoolDayKey(now);
  const dateOnly = new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(4, 6)) - 1, Number(key.slice(6, 8))));
  const records = await prisma.employeeAttendance.findMany({
    where: { date: dateOnly, status: { in: ["LATE", "SICK_LEAVE", "VACATION", "ABSENT"] } },
    include: { employee: { select: { firstName: true, lastName: true } } },
    take: 30,
  });
  if (!records.length) return null;

  const grouped: Record<string, string[]> = { LATE: [], SICK_LEAVE: [], VACATION: [], ABSENT: [] };
  for (const r of records) {
    grouped[r.status]?.push(`${r.employee.lastName} ${r.employee.firstName?.[0] ?? ""}.`);
  }

  const rows = [
    grouped.LATE.length ? `⏰ Опоздали (${grouped.LATE.length}): ${esc(grouped.LATE.slice(0, 5).join(", "))}${grouped.LATE.length > 5 ? "…" : ""}` : null,
    grouped.SICK_LEAVE.length ? `🏥 Больничный (${grouped.SICK_LEAVE.length}): ${esc(grouped.SICK_LEAVE.slice(0, 5).join(", "))}${grouped.SICK_LEAVE.length > 5 ? "…" : ""}` : null,
    grouped.VACATION.length ? `🌴 Отпуск (${grouped.VACATION.length}): ${esc(grouped.VACATION.slice(0, 5).join(", "))}${grouped.VACATION.length > 5 ? "…" : ""}` : null,
    grouped.ABSENT.length ? `❌ Отсутствуют (${grouped.ABSENT.length}): ${esc(grouped.ABSENT.slice(0, 5).join(", "))}${grouped.ABSENT.length > 5 ? "…" : ""}` : null,
  ].filter((row): row is string => Boolean(row));

  return rows.length ? { title: "👥 Персонал сегодня", rows } : null;
}

async function eventsSection(now: Date): Promise<Section | null> {
  const events = await prisma.event.findMany({
    where: { date: { gte: startOfSchoolDay(now), lt: startOfSchoolDay(now, 1) } },
    include: { group: { select: { name: true } } },
    orderBy: { date: "asc" },
    take: 8,
  });
  if (!events.length) return null;
  return {
    title: "🗓 События",
    rows: events.map((event) => `${formatSchoolTime(event.date)} — ${esc(event.title)}${event.group ? ` (${esc(event.group.name)})` : ""}`),
  };
}

/** Сводка дня. Для дайджеста возвращает null, если сообщать нечего. */
export async function buildDaySummary(user: DigestUser, options: { digest?: boolean; now?: Date } = {}) {
  const now = options.now ?? new Date();
  const digest = Boolean(options.digest);

  const sections = (
    await Promise.all([
      lessonsToday(user, now),
      tasksSection(user, now),
      leadsSection(user, now, digest),
      applicantsSection(user, now),
      staffAttendanceSection(user, now),
      approvalsSection(user),
      eventsSection(now),
    ])
  ).filter((section): section is Section => section !== null);

  if (digest && !sections.length) return null;

  const date = formatSchoolDate(now);
  const header = digest
    ? `☀️ <b>Доброе утро, ${esc(user.employee.firstName)}!</b>\n${esc(date[0].toUpperCase() + date.slice(1))}`
    : `☀️ <b>${esc(date[0].toUpperCase() + date.slice(1))}</b>`;

  const body = sections.length
    ? sections.map((section) => lines(b(section.title), ...section.rows)).join("\n\n")
    : "На сегодня ничего срочного. Хорошего дня! 🙂";

  const url = erpLink("/dashboard");
  return {
    text: `${header}\n\n${body}`,
    keyboard: url ? { inline_keyboard: [[{ text: "Открыть ERP", url }]] } : undefined,
  };
}

export function registerTodayHandlers(bot: Telegraf) {
  const handler = async (ctx: Context) => {
    const staff = await requireStaff(ctx);
    if (!staff) return;
    const summary = await buildDaySummary(staff);
    if (summary) await ctx.reply(summary.text, { parse_mode: "HTML", reply_markup: summary.keyboard });
  };
  bot.command("today", handler);
  bot.hears("☀️ Мой день", handler);
}
