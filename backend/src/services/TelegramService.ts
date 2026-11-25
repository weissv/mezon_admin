// src/services/TelegramService.ts
// Совместимый фасад над модулем бота (src/modules/telegram).
// Новый код должен использовать notify()/notifyUser() с категориями напрямую.
import type { Role } from "@prisma/client";
import { getBot, startTelegramBot } from "../modules/telegram/bot";
import { notify, notifyUser, sendToChat } from "../modules/telegram/notifier";
import type { NotificationCategory } from "../modules/telegram/prefs";

export { notify, notifyUser } from "../modules/telegram/notifier";

/** @deprecated используйте startTelegramBot из modules/telegram/bot */
export async function initTelegramBot(): Promise<void> {
  await startTelegramBot();
}

/** Уведомление всем пользователям роли (HTML; пользовательский ввод экранируйте через esc()) */
export async function notifyRole(role: Role, message: string, category?: NotificationCategory): Promise<void> {
  await notify({ roles: [role], category, message: { text: message } });
}

export async function sendTelegramMessage(userId: number, message: string, category?: NotificationCategory): Promise<boolean> {
  return notifyUser(userId, category, { text: message });
}

export async function sendMessageToChatId(chatId: string, message: string): Promise<boolean> {
  return (await sendToChat(chatId, { text: message })) !== null;
}

export function getTelegramBot() {
  return getBot();
}
