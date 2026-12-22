// src/modules/telegram/handlers/start.ts
// Привязка аккаунта, приветствие, /me, /unlink, /help и главное меню
import type { Context, Telegraf } from "telegraf";
import type { ReplyKeyboardMarkup } from "telegraf/types";
import type { Role } from "@prisma/client";
import { LEAD_ROLES } from "../../../services/LeadService";
import { TASK_ROLES } from "../../../services/TaskService";
import { consumeLinkToken, unlinkTelegram } from "../link";
import { findStaffByTelegramId, hasRole, ROLE_LABELS, type StaffUser } from "../auth";
import { b, esc, fullName, lines } from "../format";
import { SCHOOL_CONTACTS } from "../context";

export function mainKeyboard(role: Role): ReplyKeyboardMarkup {
  const first = [{ text: "☀️ Мой день" }, ...(hasRole({ role }, LEAD_ROLES) ? [{ text: "📋 Заявки" }, { text: "👥 Соискатели" }] : [])];
  return {
    keyboard: [first, [...(hasRole({ role }, TASK_ROLES) ? [{ text: "📌 Поручения" }] : []), { text: "⚙️ Настройки" }, { text: "❓ Помощь" }]],
    resize_keyboard: true,
    is_persistent: true,
  };
}

function helpText(staff: StaffUser): string {
  const leads = hasRole(staff, LEAD_ROLES);
  const tasks = hasRole(staff, TASK_ROLES);
  const approver = hasRole(staff, ["DEPUTY"]);
  return lines(
    "📖 <b>Что умеет бот</b>",
    "",
    "/today — мой день: уроки, встречи, что ждёт решения",
    tasks ? "/tasks — мои поручения и то, что ждёт моей приёмки" : null,
    leads ? "/leads — новые и неразобранные заявки с сайта" : null,
    leads ? "/my — мои заявки в работе" : null,
    leads ? "/find 90 123 — найти заявку, когда звонит родитель" : null,
    leads ? "/hr — соискатели: ближайшие встречи и те, что ждут итога" : null,
    leads ? "/stats — отчёт по приёму за неделю (/stats 30 — за месяц)" : null,
    "/settings — какие уведомления получать",
    "/me — статус привязки",
    "/unlink — отвязать Telegram от ERP",
    "",
    leads ? "💡 Ответьте на карточку заявки текстом — это сохранится комментарием в ERP." : null,
    leads ? "💡 После собеседования бот спросит об итоге. Ответ текстом на это сообщение попадёт в журнал комментарием." : null,
    leads ? "💡 В карточке: «📅 Встреча» — выбрать день и время, «⏰ Напомнить» — бот напомнит перезвонить." : null,
    tasks ? "💡 Поручение подтверждают, сдают и переносят кнопками под сообщением. Ответ текстом станет комментарием." : null,
    "🌙 С 22:00 до 08:00 уведомления приходят без звука.",
    approver ? "💡 Заявки и закупки можно одобрять и отклонять прямо кнопками в уведомлении." : null
  );
}

const LINK_ERRORS: Record<string, string> = {
  invalid: "Ссылка недействительна. Сгенерируйте новую в профиле ERP.",
  expired: "Срок действия ссылки истёк (15 минут). Сгенерируйте новую в профиле ERP.",
  used: "Эта ссылка уже использована. Сгенерируйте новую в профиле ERP.",
  inactive: "Учётная запись в ERP отключена.",
  chat_taken: "Этот Telegram уже привязан к другой учётной записи. Сначала отвяжите его там (/unlink).",
};

export function registerStartHandlers(bot: Telegraf) {
  bot.start(async (ctx) => {
    if (ctx.chat.type !== "private") {
      await ctx.reply("Привязка Telegram работает только в личном чате с ботом.");
      return;
    }

    const payload = ctx.payload?.trim();
    if (payload) {
      const result = await consumeLinkToken(payload, { id: ctx.chat.id, username: ctx.from.username });
      if (!result.ok) {
        await ctx.reply(`❌ ${LINK_ERRORS[result.reason]}`);
        return;
      }
      const staff = await findStaffByTelegramId(ctx.from.id);
      if (!staff) return;
      await ctx.reply(
        lines(
          "✅ <b>Telegram подключён к ERP</b>",
          "",
          `👤 ${b(fullName(staff.employee))} · ${esc(ROLE_LABELS[staff.role])}`,
          "",
          "Теперь сюда будут приходить уведомления по вашей роли. Настроить их можно в /settings."
        ),
        { parse_mode: "HTML", reply_markup: mainKeyboard(staff.role) }
      );
      await ctx.reply(helpText(staff), { parse_mode: "HTML" });
      return;
    }

    const staff = await findStaffByTelegramId(ctx.from.id);
    if (staff) {
      await ctx.reply(
        lines(`👋 Здравствуйте, ${b(staff.employee.firstName)}!`, "", "Бот на связи, уведомления включены."),
        { parse_mode: "HTML", reply_markup: mainKeyboard(staff.role) }
      );
      return;
    }

    await ctx.reply(
      lines(
        "👋 Это служебный бот <b>Mezon School</b> для сотрудников.",
        "",
        "Сотрудникам: откройте ERP → профиль → «Подключить Telegram» и перейдите по ссылке.",
        "",
        `Родителям: напишите нам, мы с радостью ответим.\n${SCHOOL_CONTACTS}`
      ),
      { parse_mode: "HTML" }
    );
  });

  bot.command("me", async (ctx) => {
    const staff = await findStaffByTelegramId(ctx.from.id);
    if (!staff) {
      await ctx.reply("ℹ️ Этот Telegram не привязан к ERP.");
      return;
    }
    await ctx.reply(
      lines(
        "📊 <b>Привязка</b>",
        `👤 ${esc(fullName(staff.employee))}`,
        `💼 ${esc(staff.employee.position)} · ${esc(ROLE_LABELS[staff.role])}`,
        `📧 ${esc(staff.email)}`
      ),
      { parse_mode: "HTML" }
    );
  });

  bot.command("unlink", async (ctx) => {
    const staff = await findStaffByTelegramId(ctx.from.id);
    if (!staff) {
      await ctx.reply("ℹ️ Этот Telegram не привязан к ERP.");
      return;
    }
    await unlinkTelegram(staff.id);
    await ctx.reply("✅ Telegram отвязан от ERP. Уведомления больше не придут.", {
      reply_markup: { remove_keyboard: true },
    });
  });

  const help = async (ctx: Context) => {
    const staff = await findStaffByTelegramId(ctx.from?.id);
    if (!staff) {
      await ctx.reply(`Это служебный бот Mezon School.\n${SCHOOL_CONTACTS}`);
      return;
    }
    await ctx.reply(helpText(staff), { parse_mode: "HTML", reply_markup: mainKeyboard(staff.role) });
  };
  bot.help(help);
  bot.hears("❓ Помощь", help);
}
