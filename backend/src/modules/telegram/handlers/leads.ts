// src/modules/telegram/handlers/leads.ts
// Заявки с сайта в боте: уведомления, кнопки, ответы-комментарии, /leads и /my
import type { Context, Telegraf } from "telegraf";
import type { LeadStatus } from "@prisma/client";
import { prisma } from "../../../prisma";
import { LEAD_ROLES, LEAD_STATUS_LABELS, LeadService, OPEN_LEAD_STATUSES, type LeadView } from "../../../services/LeadService";
import { leadEvents } from "../../../services/leadEvents";
import { LEAD_STATUSES } from "../../../schemas/lead.schema";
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
import { leadListLine, leadStatusMenu, renderLeadCard } from "../templates/leads";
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

    // Отказ — спрашиваем причину ответом на сообщение
    if (status === "LOST") {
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
