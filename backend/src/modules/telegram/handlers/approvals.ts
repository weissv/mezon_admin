// src/modules/telegram/handlers/approvals.ts
// Одобрение / отклонение заявок и закупок прямо из Telegram
import type { Telegraf } from "telegraf";
import type { Role } from "@prisma/client";
import {
  approveMaintenance,
  approveProcurement,
  refreshMaintenanceMessages,
  refreshProcurementMessages,
  rejectMaintenance,
  rejectProcurement,
} from "../../../services/ApprovalService";
import { forgetEntityMessages, sendToChat } from "../notifier";
import { chatIdOf, errorText, requireStaff } from "../context";
import { registerReplyHandler } from "./replies";

const APPROVERS: Role[] = ["DEVELOPER", "DIRECTOR", "DEPUTY"];

export function registerApprovalHandlers(bot: Telegraf) {
  // ── Заявки на ремонт / выдачу / покупку ──
  bot.action(/^mt:ok:(\d+)$/, async (ctx) => {
    const staff = await requireStaff(ctx, APPROVERS);
    if (!staff) return;
    const id = Number(ctx.match[1]);
    try {
      await approveMaintenance(id, { userId: staff.id, role: staff.role, employeeId: staff.employeeId });
      await ctx.answerCbQuery("✅ Заявка одобрена");
    } catch (error) {
      await ctx.answerCbQuery(errorText(error), { show_alert: true }).catch(() => undefined);
      await refreshMaintenanceMessages(id).catch(() => undefined);
    }
  });

  bot.action(/^mt:no:(\d+)$/, async (ctx) => {
    const staff = await requireStaff(ctx, APPROVERS);
    if (!staff) return;
    const id = Number(ctx.match[1]);
    await ctx.answerCbQuery();
    const chatId = chatIdOf(ctx);
    if (chatId) {
      await sendToChat(
        chatId,
        { text: `❌ Причина отклонения заявки <b>#${id}</b>? Ответьте на это сообщение.`, forceReply: true },
        { type: "maintenance-reject", id }
      );
    }
  });

  registerReplyHandler("maintenance-reject", async (ctx, ref, text) => {
    const staff = await requireStaff(ctx, APPROVERS);
    if (!staff) return;
    try {
      await rejectMaintenance(ref.entityId, { userId: staff.id, role: staff.role, employeeId: staff.employeeId }, text.slice(0, 500));
      await forgetEntityMessages({ type: "maintenance-reject", id: ref.entityId });
      await ctx.reply(`❌ Заявка #${ref.entityId} отклонена. Заявитель получил уведомление.`);
    } catch (error) {
      await ctx.reply(errorText(error));
    }
  });

  // ── Закупки ──
  bot.action(/^po:ok:(\d+)$/, async (ctx) => {
    const staff = await requireStaff(ctx, APPROVERS);
    if (!staff) return;
    const id = Number(ctx.match[1]);
    try {
      await approveProcurement(id, { userId: staff.id, role: staff.role, employeeId: staff.employeeId });
      await ctx.answerCbQuery("✅ Закупка одобрена");
    } catch (error) {
      await ctx.answerCbQuery(errorText(error), { show_alert: true }).catch(() => undefined);
      await refreshProcurementMessages(id).catch(() => undefined);
    }
  });

  bot.action(/^po:no:(\d+)$/, async (ctx) => {
    const staff = await requireStaff(ctx, APPROVERS);
    if (!staff) return;
    const id = Number(ctx.match[1]);
    await ctx.answerCbQuery();
    const chatId = chatIdOf(ctx);
    if (chatId) {
      await sendToChat(
        chatId,
        { text: `❌ Причина отклонения закупки? Ответьте на это сообщение.`, forceReply: true },
        { type: "procurement-reject", id }
      );
    }
  });

  registerReplyHandler("procurement-reject", async (ctx, ref, text) => {
    const staff = await requireStaff(ctx, APPROVERS);
    if (!staff) return;
    try {
      await rejectProcurement(ref.entityId, { userId: staff.id, role: staff.role, employeeId: staff.employeeId }, text.slice(0, 500));
      await forgetEntityMessages({ type: "procurement-reject", id: ref.entityId });
      await ctx.reply("❌ Закупка отклонена. Автор получил уведомление.");
    } catch (error) {
      await ctx.reply(errorText(error));
    }
  });
}
