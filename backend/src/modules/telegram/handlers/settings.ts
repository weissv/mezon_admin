// src/modules/telegram/handlers/settings.ts
// /settings — включение и отключение категорий уведомлений
import type { Context, Telegraf } from "telegraf";
import type { InlineKeyboardMarkup } from "telegraf/types";
import type { Prisma, Role } from "@prisma/client";
import { prisma } from "../../../prisma";
import { CATEGORY_META, categoriesForRole, readPrefs, type NotificationCategory } from "../prefs";
import { requireStaff } from "../context";
import { lines } from "../format";

export function settingsKeyboard(role: Role, rawPrefs: unknown): InlineKeyboardMarkup {
  const prefs = readPrefs(rawPrefs as Prisma.JsonValue);
  return {
    inline_keyboard: categoriesForRole(role).map((key) => [
      { text: `${prefs[key] ? "✅" : "▫️"} ${CATEGORY_META[key].label}`, callback_data: `set:t:${key}` },
    ]),
  };
}

export function settingsText(role: Role): string {
  return lines(
    "⚙️ <b>Уведомления</b>",
    "Нажмите на категорию, чтобы включить или выключить её.",
    "",
    ...categoriesForRole(role).map((key) => `• <b>${CATEGORY_META[key].label}</b> — ${CATEGORY_META[key].description}`)
  );
}

export async function togglePref(userId: number, current: unknown, key: NotificationCategory) {
  const prefs = readPrefs(current as Prisma.JsonValue);
  prefs[key] = !prefs[key];
  await prisma.user.update({ where: { id: userId }, data: { telegramPrefs: prefs } });
  return prefs;
}

export function registerSettingsHandlers(bot: Telegraf) {
  const show = async (ctx: Context) => {
    const staff = await requireStaff(ctx);
    if (!staff) return;
    await ctx.reply(settingsText(staff.role), {
      parse_mode: "HTML",
      reply_markup: settingsKeyboard(staff.role, staff.telegramPrefs),
    });
  };
  bot.command("settings", show);
  bot.hears("⚙️ Настройки", show);

  bot.action(/^set:t:([a-zA-Z]+)$/, async (ctx) => {
    const staff = await requireStaff(ctx);
    if (!staff) return;
    const key = ctx.match[1] as NotificationCategory;
    if (!categoriesForRole(staff.role).includes(key)) {
      await ctx.answerCbQuery("Недоступно для вашей роли");
      return;
    }
    const prefs = await togglePref(staff.id, staff.telegramPrefs, key);
    await ctx.editMessageReplyMarkup(settingsKeyboard(staff.role, prefs)).catch(() => undefined);
    await ctx.answerCbQuery(`${CATEGORY_META[key].label}: ${prefs[key] ? "включено" : "выключено"}`);
  });
}
