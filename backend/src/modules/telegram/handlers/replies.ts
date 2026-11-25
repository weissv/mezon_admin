// src/modules/telegram/handlers/replies.ts
// Маршрутизация ответов на сообщения бота: комментарий к заявке, причина отказа и т.п.
import type { Context, Telegraf } from "telegraf";
import { message } from "telegraf/filters";
import type { TelegramMessageRef } from "@prisma/client";
import { findEntityByMessage, type EntityType } from "../notifier";

type ReplyHandler = (ctx: Context & { message: { message_id: number } }, ref: TelegramMessageRef, text: string) => Promise<void>;

const handlers = new Map<EntityType, ReplyHandler>();

export function registerReplyHandler(type: EntityType, handler: ReplyHandler) {
  handlers.set(type, handler);
}

export function registerReplyRouter(bot: Telegraf) {
  bot.on(message("text"), async (ctx, next) => {
    const reply = ctx.message.reply_to_message;
    const text = ctx.message.text.trim();
    if (!reply || !text || text.startsWith("/")) return next();
    if (reply.from && ctx.botInfo && reply.from.id !== ctx.botInfo.id) return next();

    const ref = await findEntityByMessage(String(ctx.chat.id), reply.message_id);
    if (!ref) return next();

    const handler = handlers.get(ref.entityType as EntityType);
    if (!handler) return next();
    await handler(ctx as never, ref, text);
  });
}
