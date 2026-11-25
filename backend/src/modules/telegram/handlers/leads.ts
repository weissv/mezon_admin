// src/modules/telegram/handlers/leads.ts
// Заявки с сайта в боте: уведомления, кнопки, ответы-комментарии, /leads и /my
import type { Context, Telegraf } from "telegraf";
import type { LeadStatus } from "@prisma/client";
import { prisma } from "../../../prisma";
import { LEAD_ROLES, LEAD_STATUS_LABELS, LeadService, OPEN_LEAD_STATUSES, type LeadView } from "../../../services/LeadService";
import { leadEvents } from "../../../services/leadEvents";
import { LEAD_STATUSES, LOST_REASON_PRESETS } from "../../../schemas/lead.schema";
import { formatSchoolDateTime, parseSchoolKey, startOfSchoolDay } from "../../../utils/time";
import { telegramConfig } from "../config";
import { b, esc, lines, shortName } from "../format";
import {
  editEntityMessages,
  forgetEntityMessages,
  notify,
  notifyUser,
  sendToChat,
  type OutgoingMessage,
} from "../notifier";
import {
  REMIND_PRESETS,
  leadListLine,
  leadStatusMenu,
  lostReasonMenu,
  meetingDayMenu,
  meetingTimeMenu,
  remindMenu,
  renderLeadCard,
} from "../templates/leads";
import { actorOf, chatIdOf, errorText, requireStaff } from "../context";
import { registerReplyHandler } from "./replies";

// ─────────────────────────────────────────────────────────────
// Рендер карточки (с повторными обращениями по номеру)
// ─────────────────────────────────────────────────────────────
async function previousLeadsOf(lead: LeadView) {
  return prisma.lead.findMany({
    where: { phone: lead.phone, id: { not: lead.id }, createdAt: { lt: lead.createdAt } },
    select: { id: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 3,
  });
}

export async function buildLeadCard(lead: LeadView): Promise<OutgoingMessage> {
  return renderLeadCard(lead, { previousLeads: await previousLeadsOf(lead) });
}

async function refreshLeadCards(lead: LeadView) {
  const card = await buildLeadCard(lead);
  await editEntityMessages({ type: "lead", id: lead.id }, () => card);
}

async function userIdOfEmployee(employeeId: number | null | undefined) {
  if (!employeeId) return null;
  const user = await prisma.user.findUnique({ where: { employeeId }, select: { id: true } });
  return user?.id ?? null;
}

// ─────────────────────────────────────────────────────────────
// Реакция на события заявок (из ERP и из бота)
// ─────────────────────────────────────────────────────────────
let subscribed = false;

export function subscribeLeadEvents() {
  if (subscribed) return;
  subscribed = true;

  leadEvents.on("created", async ({ lead, previousLeads }) => {
    const card = renderLeadCard(lead, { previousLeads });
    await notify({
      category: "leads",
      roles: LEAD_ROLES,
      extraChatIds: telegramConfig.leadsChatIds,
      message: card,
      entity: { type: "lead", id: lead.id },
    });
  });

  // Родитель оставил заявку повторно, пока прошлая в работе
  leadEvents.on("repeated", async ({ lead }) => {
    await refreshLeadCards(lead);
    const card = await buildLeadCard(lead);
    const message = { ...card, text: `🔁 <b>Повторное обращение по заявке #${lead.id}</b> — родитель ждёт ответа\n\n${card.text}` };
    const assigneeUserId = await userIdOfEmployee(lead.assigneeId);
    if (assigneeUserId) {
      await notifyUser(assigneeUserId, "leads", message, { type: "lead", id: lead.id });
    } else {
      await notify({
        category: "leads",
        roles: LEAD_ROLES,
        extraChatIds: telegramConfig.leadsChatIds,
        message,
        entity: { type: "lead", id: lead.id },
      });
    }
  });

  leadEvents.on("updated", async ({ lead, changes, actor }) => {
    await refreshLeadCards(lead);

    // Назначили на другого сотрудника — сообщаем ему лично
    if (changes.includes("assignee") && lead.assigneeId && lead.assigneeId !== actor.employeeId) {
      const assigneeUserId = await userIdOfEmployee(lead.assigneeId);
      const card = await buildLeadCard(lead);
      await notifyUser(
        assigneeUserId,
        "leads",
        { ...card, text: `📌 <b>Вам назначена заявка</b>${actor.name ? ` · ${esc(actor.name)}` : ""}\n\n${card.text}` },
        { type: "lead", id: lead.id }
      );
    }
  });

  leadEvents.on("commented", async ({ lead, text, actor }) => {
    if (!lead.assigneeId || lead.assigneeId === actor.employeeId) return;
    const assigneeUserId = await userIdOfEmployee(lead.assigneeId);
    await notifyUser(assigneeUserId, "leads", {
      text: lines(
        `💬 <b>Комментарий к заявке #${lead.id}</b> · ${esc(lead.parentName)}`,
        actor.name ? `от ${esc(actor.name)}` : null,
        "",
        esc(text)
      ),
    });
  });

  leadEvents.on("deleted", async ({ leadId }) => {
    await editEntityMessages({ type: "lead", id: leadId }, () => ({ text: `🗑 Заявка #${leadId} удалена из ERP` }));
    await forgetEntityMessages({ type: "lead", id: leadId });
  });
}

// ─────────────────────────────────────────────────────────────
// Кнопки и команды
// ─────────────────────────────────────────────────────────────
export function registerLeadHandlers(bot: Telegraf) {
  // ✋ Беру
  bot.action(/^ld:take:(\d+)$/, async (ctx) => {
    const staff = await requireStaff(ctx, LEAD_ROLES);
    if (!staff) return;
    const id = Number(ctx.match[1]);
    try {
      const lead = await LeadService.getView(id);
      if (lead.assigneeId && lead.assigneeId !== staff.employeeId) {
        await ctx.answerCbQuery(`Уже в работе у ${shortName(lead.assignee)}`, { show_alert: true });
        await refreshLeadCards(lead);
        return;
      }
      await LeadService.update(id, { assigneeId: staff.employeeId }, actorOf(staff));
      await ctx.answerCbQuery("Заявка ваша. Удачного звонка!");
    } catch (error) {
      await ctx.answerCbQuery(errorText(error), { show_alert: true }).catch(() => undefined);
    }
  });

  // Смена статуса
  bot.action(/^ld:st:(\d+):([A-Z_]+)$/, async (ctx) => {
    const staff = await requireStaff(ctx, LEAD_ROLES);
    if (!staff) return;
    const id = Number(ctx.match[1]);
    const status = ctx.match[2] as LeadStatus;
    if (!(LEAD_STATUSES as readonly string[]).includes(status)) {
      await ctx.answerCbQuery("Неизвестный статус");
      return;
    }

    // Отказ — сначала причина (частые — кнопками, своя — ответом на сообщение)
    if (status === "LOST") {
      try {
        const lead = await LeadService.getView(id);
        await ctx.editMessageReplyMarkup(lostReasonMenu(lead));
        await ctx.answerCbQuery("Почему отказались?");
      } catch (error) {
        await ctx.answerCbQuery(errorText(error), { show_alert: true }).catch(() => undefined);
      }
      return;
    }

    try {
      await LeadService.update(id, { status }, actorOf(staff));
      await ctx.answerCbQuery(`Статус: ${LEAD_STATUS_LABELS[status]}`);
    } catch (error) {
      await ctx.answerCbQuery(errorText(error), { show_alert: true }).catch(() => undefined);
    }
  });

  // Меню статусов (только в этом сообщении)
  bot.action(/^ld:menu:(\d+)$/, async (ctx) => {
    const staff = await requireStaff(ctx, LEAD_ROLES);
    if (!staff) return;
    try {
      const lead = await LeadService.getView(Number(ctx.match[1]));
      await ctx.editMessageReplyMarkup(leadStatusMenu(lead));
      await ctx.answerCbQuery();
    } catch (error) {
      await ctx.answerCbQuery(errorText(error), { show_alert: true }).catch(() => undefined);
    }
  });

  bot.action(/^ld:back:(\d+)$/, async (ctx) => {
    const staff = await requireStaff(ctx, LEAD_ROLES);
    if (!staff) return;
    try {
      const lead = await LeadService.getView(Number(ctx.match[1]));
      const card = await buildLeadCard(lead);
      await ctx.editMessageReplyMarkup(card.keyboard);
      await ctx.answerCbQuery();
    } catch (error) {
      await ctx.answerCbQuery(errorText(error), { show_alert: true }).catch(() => undefined);
    }
  });

  // Подменю: встреча / напоминание
  const showMenu = (pattern: RegExp, build: (lead: LeadView, match: RegExpExecArray) => ReturnType<typeof remindMenu>, hint?: string) =>
    bot.action(pattern, async (ctx) => {
      const staff = await requireStaff(ctx, LEAD_ROLES);
      if (!staff) return;
      try {
        const lead = await LeadService.getView(Number(ctx.match[1]));
        await ctx.editMessageReplyMarkup(build(lead, ctx.match));
        await ctx.answerCbQuery(hint);
      } catch (error) {
        await ctx.answerCbQuery(errorText(error), { show_alert: true }).catch(() => undefined);
      }
    });

  showMenu(/^ld:mt:(\d+)$/, (lead) => meetingDayMenu(lead), "Выберите день встречи");
  showMenu(/^ld:md:(\d+):(\d{8})$/, (lead, match) => meetingTimeMenu(lead, match[2]), "Выберите время");
  showMenu(/^ld:rm:(\d+)$/, (lead) => remindMenu(lead), "Когда напомнить?");

  // Встреча: день + время выбраны
  bot.action(/^ld:mtt:(\d+):(\d{8})(\d{4})$/, async (ctx) => {
    const staff = await requireStaff(ctx, LEAD_ROLES);
    if (!staff) return;
    const meetingAt = parseSchoolKey(ctx.match[2], ctx.match[3]);
    if (!meetingAt || meetingAt.getTime() < Date.now() - 60_000) {
      await ctx.answerCbQuery("Это время уже прошло — выберите другое", { show_alert: true });
      return;
    }
    try {
      const lead = await LeadService.getView(Number(ctx.match[1]));
      await LeadService.update(
        lead.id,
        {
          meetingAt,
          ...(lead.status === "NEW" || lead.status === "CONTACTED" || lead.status === "MEETING_DONE" ? { status: "MEETING_SCHEDULED" as const } : {}),
          ...(!lead.assigneeId ? { assigneeId: staff.employeeId } : {}),
        },
        actorOf(staff)
      );
      await ctx.answerCbQuery(`📅 Встреча: ${formatSchoolDateTime(meetingAt)}`);
    } catch (error) {
      await ctx.answerCbQuery(errorText(error), { show_alert: true }).catch(() => undefined);
    }
  });

  // Встреча отменена
  bot.action(/^ld:mx:(\d+)$/, async (ctx) => {
    const staff = await requireStaff(ctx, LEAD_ROLES);
    if (!staff) return;
    try {
      const lead = await LeadService.getView(Number(ctx.match[1]));
      await LeadService.update(
        lead.id,
        { meetingAt: null, ...(lead.status === "MEETING_SCHEDULED" ? { status: "CONTACTED" as const } : {}) },
        actorOf(staff)
      );
      await ctx.answerCbQuery("Встреча отменена");
    } catch (error) {
      await ctx.answerCbQuery(errorText(error), { show_alert: true }).catch(() => undefined);
    }
  });

  // Напоминание «перезвонить»
  bot.action(/^ld:rs:(\d+):(h2|tm|d3|w1|off)$/, async (ctx) => {
    const staff = await requireStaff(ctx, LEAD_ROLES);
    if (!staff) return;
    const code = ctx.match[2];
    const now = new Date();
    const at =
      code === "h2"
        ? new Date(now.getTime() + 2 * 3600_000)
        : code === "tm"
          ? new Date(startOfSchoolDay(now, 1).getTime() + 10 * 3600_000)
          : code === "d3"
            ? new Date(startOfSchoolDay(now, 3).getTime() + 10 * 3600_000)
            : code === "w1"
              ? new Date(startOfSchoolDay(now, 7).getTime() + 10 * 3600_000)
              : null;
    try {
      const lead = await LeadService.getView(Number(ctx.match[1]));
      await LeadService.update(
        lead.id,
        {
          nextActionAt: at,
          nextActionNote: at ? lead.nextActionNote || "Перезвонить" : null,
          ...(!lead.assigneeId && at ? { assigneeId: staff.employeeId } : {}),
        },
        actorOf(staff)
      );
      await ctx.answerCbQuery(at ? `⏰ Напомню: ${REMIND_PRESETS[code]?.toLowerCase()}` : "Напоминание снято");
    } catch (error) {
      await ctx.answerCbQuery(errorText(error), { show_alert: true }).catch(() => undefined);
    }
  });

  // Причина отказа
  bot.action(/^ld:lr:(\d+):(\d+|other)$/, async (ctx) => {
    const staff = await requireStaff(ctx, LEAD_ROLES);
    if (!staff) return;
    const id = Number(ctx.match[1]);
    if (ctx.match[2] === "other") {
      await ctx.answerCbQuery();
      const chatId = chatIdOf(ctx);
      if (chatId) {
        await sendToChat(
          chatId,
          { text: `❌ Причина отказа по заявке <b>#${id}</b>? Ответьте на это сообщение.`, forceReply: true },
          { type: "lead-lost", id }
        );
      }
      return;
    }
    const reason = LOST_REASON_PRESETS[Number(ctx.match[2])];
    if (!reason) {
      await ctx.answerCbQuery("Неизвестная причина");
      return;
    }
    try {
      await LeadService.update(id, { status: "LOST", lostReason: reason }, actorOf(staff));
      await ctx.answerCbQuery(`Закрыто: ${reason}`);
    } catch (error) {
      await ctx.answerCbQuery(errorText(error), { show_alert: true }).catch(() => undefined);
    }
  });

  // Открыть карточку из списка
  bot.action(/^ld:card:(\d+)$/, async (ctx) => {
    const staff = await requireStaff(ctx, LEAD_ROLES);
    if (!staff) return;
    try {
      const lead = await LeadService.getView(Number(ctx.match[1]));
      const chatId = chatIdOf(ctx);
      if (chatId) await sendToChat(chatId, await buildLeadCard(lead), { type: "lead", id: lead.id });
      await ctx.answerCbQuery();
    } catch (error) {
      await ctx.answerCbQuery(errorText(error), { show_alert: true }).catch(() => undefined);
    }
  });

  const sendList = async (ctx: Context, mine: boolean) => {
    const staff = await requireStaff(ctx, LEAD_ROLES);
    if (!staff) return;

    const leads = await prisma.lead.findMany({
      where: mine
        ? { assigneeId: staff.employeeId, status: { in: OPEN_LEAD_STATUSES } }
        : { OR: [{ status: "NEW" }, { status: { in: OPEN_LEAD_STATUSES }, assigneeId: null }] },
      include: { assignee: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: [{ meetingAt: "asc" }, { createdAt: "desc" }],
      take: 10,
    });

    if (!leads.length) {
      await ctx.reply(mine ? "У вас нет заявок в работе 👌" : "Новых и неразобранных заявок нет 👌");
      return;
    }

    const text = lines(
      mine ? b("Мои заявки в работе") : b("Новые и неразобранные заявки"),
      "",
      ...leads.map((lead) => leadListLine(lead))
    );
    const buttons = leads.map((lead) => ({ text: `#${lead.id} ${lead.parentName}`.slice(0, 40), callback_data: `ld:card:${lead.id}` }));
    const rows = [];
    for (let index = 0; index < buttons.length; index += 2) rows.push(buttons.slice(index, index + 2));
    await ctx.reply(text, { parse_mode: "HTML", reply_markup: { inline_keyboard: rows } });
  };

  bot.command("leads", (ctx) => sendList(ctx, false));
  bot.command("my", (ctx) => sendList(ctx, true));

  // /find 90 123 45 67 или /find Нигора — быстро найти заявку, когда звонит родитель
  bot.command("find", async (ctx) => {
    const staff = await requireStaff(ctx, LEAD_ROLES);
    if (!staff) return;
    const query = ctx.payload?.trim() ?? "";
    if (query.length < 3) {
      await ctx.reply("Напишите после /find номер телефона (можно часть) или имя родителя. Например: /find 90 123 45");
      return;
    }
    const result = await LeadService.list(
      { q: query, page: 1, pageSize: 8, overdue: false } as Parameters<typeof LeadService.list>[0],
      staff.employeeId
    );
    if (!result.items.length) {
      await ctx.reply(`Ничего не нашлось по «${query}».`);
      return;
    }
    const rows = result.items.map((lead) => [{ text: `#${lead.id} ${lead.parentName}`.slice(0, 40), callback_data: `ld:card:${lead.id}` }]);
    await ctx.reply(lines(b(`Найдено: ${result.total}`), "", ...result.items.map((lead) => leadListLine(lead))), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: rows },
    });
  });
  bot.hears("📋 Заявки", (ctx) => sendList(ctx, false));

  // Ответ на карточку заявки = комментарий
  registerReplyHandler("lead", async (ctx, ref, text) => {
    const staff = await requireStaff(ctx, LEAD_ROLES);
    if (!staff) return;
    try {
      await LeadService.addComment(ref.entityId, text, actorOf(staff));
      await ctx.reply(`💬 Комментарий добавлен к заявке #${ref.entityId}`, {
        reply_parameters: { message_id: ctx.message!.message_id },
      });
    } catch (error) {
      await ctx.reply(errorText(error));
    }
  });

  // Ответ на вопрос о причине отказа
  registerReplyHandler("lead-lost", async (ctx, ref, text) => {
    const staff = await requireStaff(ctx, LEAD_ROLES);
    if (!staff) return;
    try {
      await LeadService.update(ref.entityId, { status: "LOST", lostReason: text.slice(0, 500) }, actorOf(staff));
      await forgetEntityMessages({ type: "lead-lost", id: ref.entityId });
      await ctx.reply(`❌ Заявка #${ref.entityId} закрыта: отказ`);
    } catch (error) {
      await ctx.reply(errorText(error));
    }
  });
}
