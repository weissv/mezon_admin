// src/modules/telegram/prefs.ts
// Категории уведомлений и настройки пользователя
import type { Prisma, Role } from "@prisma/client";

export type NotificationCategory =
  | "leads"
  | "leadReminders"
  | "applicants"
  | "tasks"
  | "taskDigest"
  | "approvals"
  | "myRequests"
  | "warehouse"
  | "bugs"
  | "digest"
  | "reports";

const ALL: Role[] = ["DEVELOPER", "DIRECTOR", "DEPUTY", "ADMIN", "TEACHER", "ACCOUNTANT", "ZAVHOZ"];
const TASKS: Role[] = ["DEVELOPER", "DIRECTOR", "DEPUTY", "ADMIN", "ACCOUNTANT", "ZAVHOZ"];
const LEADS: Role[] = ["DEVELOPER", "DIRECTOR", "DEPUTY", "ADMIN"];

export const CATEGORY_META: Record<NotificationCategory, { label: string; description: string; roles: Role[] }> = {
  leads: {
    label: "Заявки с сайта",
    description: "Новые заявки родителей и изменения по ним",
    roles: LEADS,
  },
  leadReminders: {
    label: "Напоминания по заявкам",
    description: "Неразобранные заявки и встречи с родителями",
    roles: LEADS,
  },
  applicants: {
    label: "Соискатели",
    description: "Отклики с сайта и встречи: напоминание за час и вопрос об итоге",
    roles: ALL,
  },
  tasks: {
    label: "Поручения",
    description: "Новые поручения, напоминания о сроке, переносы и сдача результата",
    roles: TASKS,
  },
  taskDigest: {
    label: "Итог дня по поручениям",
    description: "В 18:00: что из порученного вами просрочено, перенесено, сдано",
    roles: TASKS,
  },
  approvals: {
    label: "Согласования",
    description: "Заявки на ремонт, выдачу, покупку и закупки, которые ждут вашего решения",
    roles: ["DEVELOPER", "DIRECTOR", "DEPUTY"],
  },
  myRequests: {
    label: "Мои заявки",
    description: "Статус ваших заявок: одобрено, отклонено, выполнено",
    roles: ALL,
  },
  warehouse: {
    label: "Склад и закупки",
    description: "Одобренные заявки к исполнению, приёмка на склад",
    roles: ["DEVELOPER", "DIRECTOR", "ADMIN", "ZAVHOZ"],
  },
  bugs: {
    label: "Баг-репорты",
    description: "Сообщения об ошибках от сотрудников",
    roles: ["DEVELOPER"],
  },
  digest: {
    label: "Утренний дайджест",
    description: "Сводка дня в 08:30",
    roles: ALL,
  },
  reports: {
    label: "Еженедельный отчёт по приёму",
    description: "По понедельникам в 09:00: заявки, конверсия, источники, скорость ответа",
    roles: ["DEVELOPER", "DIRECTOR", "DEPUTY"],
  },
};

export type TelegramPrefs = Record<NotificationCategory, boolean>;

export function categoriesForRole(role: Role): NotificationCategory[] {
  return (Object.keys(CATEGORY_META) as NotificationCategory[]).filter((key) => CATEGORY_META[key].roles.includes(role));
}

/** Настройки с дефолтами: всё, что доступно роли, включено */
export function readPrefs(raw: Prisma.JsonValue | null | undefined): TelegramPrefs {
  const stored = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(
    (Object.keys(CATEGORY_META) as NotificationCategory[]).map((key) => [key, stored[key] !== false])
  ) as TelegramPrefs;
}

export function isCategoryEnabled(role: Role, raw: Prisma.JsonValue | null | undefined, category: NotificationCategory) {
  return CATEGORY_META[category].roles.includes(role) && readPrefs(raw)[category];
}
