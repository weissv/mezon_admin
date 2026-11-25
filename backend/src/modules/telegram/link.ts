// src/modules/telegram/link.ts
// Безопасная привязка Telegram к учётной записи через одноразовые ссылки
import crypto from "crypto";
import { prisma } from "../../prisma";

const LINK_TTL_MS = 15 * 60 * 1000;

let botUsername: string | null = null;

export function setBotUsername(username: string | null) {
  botUsername = username;
}

export function getBotUsername(): string | null {
  return botUsername || process.env.TELEGRAM_BOT_USERNAME?.trim() || null;
}

/** Создать одноразовую ссылку привязки (предыдущие неиспользованные ссылки пользователя аннулируются) */
export async function createLinkToken(userId: number) {
  const token = crypto.randomBytes(24).toString("base64url");
  const expiresAt = new Date(Date.now() + LINK_TTL_MS);

  await prisma.$transaction([
    prisma.telegramLinkToken.deleteMany({ where: { userId, usedAt: null } }),
    prisma.telegramLinkToken.create({ data: { token, userId, expiresAt } }),
  ]);

  const username = getBotUsername();
  return {
    token,
    expiresAt,
    url: username ? `https://t.me/${username}?start=${token}` : null,
  };
}

export type ConsumeResult =
  | { ok: true; userId: number; alreadyLinked: boolean }
  | { ok: false; reason: "invalid" | "expired" | "used" | "chat_taken" | "inactive" };

/** Применить ссылку привязки из /start <token> */
export async function consumeLinkToken(
  token: string,
  chat: { id: number | string; username?: string }
): Promise<ConsumeResult> {
  const chatId = String(chat.id);
  const record = await prisma.telegramLinkToken.findUnique({
    where: { token },
    include: { user: { select: { id: true, deletedAt: true, telegramChatId: true } } },
  });

  if (!record) return { ok: false, reason: "invalid" };
  if (record.usedAt) return { ok: false, reason: "used" };
  if (record.expiresAt.getTime() < Date.now()) return { ok: false, reason: "expired" };
  if (record.user.deletedAt) return { ok: false, reason: "inactive" };

  const owner = await prisma.user.findUnique({ where: { telegramChatId: chatId }, select: { id: true } });
  if (owner && owner.id !== record.userId) return { ok: false, reason: "chat_taken" };

  await prisma.$transaction([
    prisma.telegramLinkToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
    prisma.user.update({
      where: { id: record.userId },
      data: {
        telegramChatId: chatId,
        telegramUsername: chat.username ?? null,
        telegramLinkedAt: new Date(),
        telegramBlockedAt: null,
      },
    }),
  ]);

  return { ok: true, userId: record.userId, alreadyLinked: record.user.telegramChatId === chatId };
}

export async function unlinkTelegram(userId: number) {
  await prisma.user.update({
    where: { id: userId },
    data: { telegramChatId: null, telegramUsername: null, telegramLinkedAt: null, telegramBlockedAt: null },
  });
}
