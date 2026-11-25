// src/modules/telegram/auth.ts
// Кто нажал кнопку / написал боту: сотрудник ERP по Telegram ID
import type { Role } from "@prisma/client";
import { prisma } from "../../prisma";

export interface StaffUser {
  id: number;
  email: string;
  role: Role;
  employeeId: number;
  telegramPrefs: unknown;
  employee: { id: number; firstName: string; lastName: string; position: string };
}

const FULL_ACCESS: Role[] = ["DEVELOPER", "DIRECTOR"];

/**
 * В личном чате chat.id совпадает с Telegram user id, поэтому привязка по chatId
 * работает и для нажатий кнопок в группах (по from.id).
 */
export async function findStaffByTelegramId(telegramId: number | string | undefined): Promise<StaffUser | null> {
  if (telegramId === undefined || telegramId === null) return null;
  const user = await prisma.user.findFirst({
    where: { telegramChatId: String(telegramId), deletedAt: null },
    select: {
      id: true,
      email: true,
      role: true,
      employeeId: true,
      telegramPrefs: true,
      telegramBlockedAt: true,
      employee: { select: { id: true, firstName: true, lastName: true, position: true } },
    },
  });
  if (!user) return null;

  // Пользователь снова пишет боту — значит, доставка снова возможна
  if (user.telegramBlockedAt) {
    await prisma.user.update({ where: { id: user.id }, data: { telegramBlockedAt: null } }).catch(() => undefined);
  }

  const { telegramBlockedAt: _blocked, ...staff } = user;
  return staff;
}

export function hasRole(user: Pick<StaffUser, "role">, roles: Role[]): boolean {
  return FULL_ACCESS.includes(user.role) || roles.includes(user.role);
}

export const ROLE_LABELS: Record<Role, string> = {
  DEVELOPER: "Разработчик",
  DIRECTOR: "Директор",
  DEPUTY: "Завуч",
  ADMIN: "Администратор",
  TEACHER: "Учитель",
  ACCOUNTANT: "Бухгалтер",
  ZAVHOZ: "Завхоз",
};
