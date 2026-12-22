// src/modules/telegram/notifier.ts
// Единая отправка и редактирование сообщений бота.
// Получатели: привязанные активные пользователи нужных ролей с включённой категорией.
import { TelegramError, type Telegram } from "telegraf";
import type { InlineKeyboardMarkup, ForceReply } from "telegraf/types";
import type { Role } from "@prisma/client";
import { prisma } from "../../prisma";
import { clip } from "./format";
import { isCategoryEnabled, type NotificationCategory } from "./prefs";
import { schoolHour } from "../../utils/time";

/** Ночью (22:00–08:00 по Ташкенту) сообщения приходят без звука */
export function isQuietHours(date = new Date()): boolean {
  const hour = schoolHour(date);
  return hour >= 22 || hour < 8;
}

export type EntityType =
  | "lead"
  | "lead-lost"
  | "applicant"
  | "applicant-meeting"
  | "task"
  | "task-submit"
  | "task-move"
  | "task-return"
  | "maintenance"
  | "maintenance-reject"
  | "procurement"
  | "procurement-reject";

export interface EntityRef {
  type: EntityType;
  id: number;
}

export interface OutgoingMessage {
  text: string;
  keyboard?: InlineKeyboardMarkup;
  forceReply?: boolean;
}

export interface Recipient {
  userId: number | null;
  chatId: string;
  role: Role | null;
}

// ─────────────────────────────────────────────────────────────
// Экземпляр Bot API (устанавливается при запуске бота)
// ─────────────────────────────────────────────────────────────
let telegram: Telegram | null = null;

export function setTelegramApi(api: Telegram | null) {
  telegram = api;
}

export function getTelegramApi(): Telegram | null {
  return telegram;
}

export function isBotReady(): boolean {
  return telegram !== null;
}

// ─────────────────────────────────────────────────────────────
// Отправка
// ─────────────────────────────────────────────────────────────
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isChatUnavailable(error: unknown): boolean {
  if (!(error instanceof TelegramError)) return false;
  if (error.code === 403) return true; // бот заблокирован / пользователь не запускал бота
  return error.code === 400 && /chat not found|user is deactivated/i.test(error.description);
}

function replyMarkup(message: OutgoingMessage): InlineKeyboardMarkup | ForceReply | undefined {
  if (message.forceReply) return { force_reply: true, selective: true };
  return message.keyboard;
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      const retryAfter = error instanceof TelegramError ? error.parameters?.retry_after : undefined;
      if (retryAfter && attempt < 2 && retryAfter <= 30) {
        await sleep(retryAfter * 1000);
        continue;
      }
      throw error;
    }
  }
}

async function markChatUnavailable(chatId: string) {
  await prisma.user
    .updateMany({ where: { telegramChatId: chatId, telegramBlockedAt: null }, data: { telegramBlockedAt: new Date() } })
    .catch(() => undefined);
}

/** Отправить сообщение в чат. Возвращает message_id или null, если доставить нельзя. */
export async function sendToChat(chatId: string, message: OutgoingMessage, entity?: EntityRef): Promise<number | null> {
  if (!telegram) return null;
  const api = telegram;
  try {
    const sent = await withRetry(() =>
      api.sendMessage(chatId, clip(message.text), {
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
        reply_markup: replyMarkup(message),
        disable_notification: isQuietHours(),
      })
    );
    if (entity) {
      await prisma.telegramMessageRef
        .create({ data: { entityType: entity.type, entityId: entity.id, chatId, messageId: sent.message_id } })
        .catch((error) => console.warn("[telegram] не удалось сохранить ссылку на сообщение:", error));
    }
    return sent.message_id;
  } catch (error) {
    if (isChatUnavailable(error)) {
      await markChatUnavailable(chatId);
      console.warn(`[telegram] чат ${chatId} недоступен (бот не запущен или заблокирован)`);
      return null;
    }
    console.error(`[telegram] ошибка отправки в чат ${chatId}:`, error instanceof Error ? error.message : error);
    return null;
  }
}

export interface NotifyOptions {
  category?: NotificationCategory;
  roles?: Role[];
  userIds?: number[];
  /** Чаты вне ERP-пользователей (группы) — без проверки ролей и настроек */
  extraChatIds?: string[];
  excludeUserIds?: number[];
  message: OutgoingMessage | ((recipient: Recipient) => OutgoingMessage);
  entity?: EntityRef;
}

export async function resolveRecipients(options: Omit<NotifyOptions, "message" | "entity">): Promise<Recipient[]> {
  const or = [
    ...(options.roles?.length ? [{ role: { in: options.roles } }] : []),
    ...(options.userIds?.length ? [{ id: { in: options.userIds } }] : []),
  ];

  const users = or.length
    ? await prisma.user.findMany({
        where: { deletedAt: null, telegramChatId: { not: null }, telegramBlockedAt: null, OR: or },
        select: { id: true, role: true, telegramChatId: true, telegramPrefs: true },
      })
    : [];

  const exclude = new Set(options.excludeUserIds ?? []);
  const recipients: Recipient[] = users
    .filter((user) => !exclude.has(user.id))
    .filter((user) => !options.category || isCategoryEnabled(user.role, user.telegramPrefs, options.category))
    .map((user) => ({ userId: user.id, chatId: user.telegramChatId!, role: user.role }));

  const seen = new Set(recipients.map((recipient) => recipient.chatId));
  for (const chatId of options.extraChatIds ?? []) {
    if (!seen.has(chatId)) {
      recipients.push({ userId: null, chatId, role: null });
      seen.add(chatId);
    }
  }
  return recipients;
}

/** Разослать уведомление. Возвращает число доставленных сообщений. */
export async function notify(options: NotifyOptions): Promise<number> {
  if (!telegram) return 0;
  const recipients = await resolveRecipients(options);
  const results = await Promise.all(
    recipients.map((recipient) => {
      const message = typeof options.message === "function" ? options.message(recipient) : options.message;
      return sendToChat(recipient.chatId, message, options.entity);
    })
  );
  return results.filter((id) => id !== null).length;
}

/** Личное уведомление пользователю ERP */
export async function notifyUser(
  userId: number | null | undefined,
  category: NotificationCategory | undefined,
  message: OutgoingMessage,
  entity?: EntityRef
): Promise<boolean> {
  if (!userId) return false;
  return (await notify({ userIds: [userId], category, message, entity })) > 0;
}

/** Обновить все отправленные сообщения по сущности (например, «✋ Взял Иванов» у всех получателей) */
export async function editEntityMessages(
  entity: EntityRef,
  render: (chatId: string) => OutgoingMessage | null
): Promise<void> {
  if (!telegram) return;
  const api = telegram;
  const refs = await prisma.telegramMessageRef.findMany({ where: { entityType: entity.type, entityId: entity.id } });

  await Promise.all(
    refs.map(async (ref) => {
      const message = render(ref.chatId);
      if (!message) return;
      try {
        await withRetry(() =>
          api.editMessageText(ref.chatId, ref.messageId, undefined, clip(message.text), {
            parse_mode: "HTML",
            link_preview_options: { is_disabled: true },
            reply_markup: message.keyboard ?? { inline_keyboard: [] },
          })
        );
      } catch (error) {
        if (error instanceof TelegramError && /message is not modified/i.test(error.description)) return;
        if (error instanceof TelegramError && /message to edit not found|message can't be edited/i.test(error.description)) {
          await prisma.telegramMessageRef.delete({ where: { id: ref.id } }).catch(() => undefined);
          return;
        }
        console.warn(`[telegram] не удалось обновить сообщение ${ref.chatId}/${ref.messageId}:`, error instanceof Error ? error.message : error);
      }
    })
  );
}

export async function forgetEntityMessages(entity: EntityRef) {
  await prisma.telegramMessageRef.deleteMany({ where: { entityType: entity.type, entityId: entity.id } });
}

/** Найти сущность по сообщению, на которое ответил пользователь */
export async function findEntityByMessage(chatId: string, messageId: number) {
  return prisma.telegramMessageRef.findUnique({ where: { chatId_messageId: { chatId, messageId } } });
}
