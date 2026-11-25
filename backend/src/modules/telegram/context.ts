// src/modules/telegram/context.ts
// Общие помощники для обработчиков
import type { Context } from "telegraf";
import type { Role } from "@prisma/client";
import { AppError } from "../../utils/errors";
import type { LeadActor } from "../../services/LeadService";
import { findStaffByTelegramId, hasRole, type StaffUser } from "./auth";
import { fullName } from "./format";

export const SCHOOL_CONTACTS = "📞 +998 71 207-17-30 · Telegram: @mezon_school";

/** Сотрудник, совершающий действие, или ответ «нет доступа» */
export async function requireStaff(ctx: Context, roles?: Role[]): Promise<StaffUser | null> {
  const staff = await findStaffByTelegramId(ctx.from?.id);
  const isCallback = Boolean(ctx.callbackQuery);

  if (!staff) {
    const text = "Ваш Telegram не привязан к ERP. Подключите его в профиле ERP.";
    if (isCallback) await ctx.answerCbQuery(text, { show_alert: true }).catch(() => undefined);
    else await ctx.reply(`🔒 ${text}`).catch(() => undefined);
    return null;
  }
  if (roles && !hasRole(staff, roles)) {
    const text = "У вашей роли нет доступа к этому действию.";
    if (isCallback) await ctx.answerCbQuery(text, { show_alert: true }).catch(() => undefined);
    else await ctx.reply(`🔒 ${text}`).catch(() => undefined);
    return null;
  }
  return staff;
}

export function actorOf(staff: StaffUser): LeadActor {
  return { employeeId: staff.employeeId, userId: staff.id, via: "TELEGRAM", name: fullName(staff.employee) };
}

/** Понятный текст ошибки для пользователя бота */
export function errorText(error: unknown): string {
  if (error instanceof AppError) return error.message;
  console.error("[telegram] ошибка обработчика:", error);
  return "Не получилось выполнить действие. Попробуйте ещё раз или откройте ERP.";
}

export function chatIdOf(ctx: Context): string | null {
  const id = ctx.chat?.id;
  return id === undefined ? null : String(id);
}
