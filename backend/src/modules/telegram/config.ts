// src/modules/telegram/config.ts
// Конфигурация бота. Читается лениво — переменные окружения могут меняться в тестах.

function list(value?: string): string[] {
  return (value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export const telegramConfig = {
  get token() {
    return process.env.TELEGRAM_BOT_TOKEN?.trim() || "";
  },
  /** Полный https-URL вебхука, например https://api.example.com/api/telegram/webhook. Пусто — long polling. */
  get webhookUrl() {
    return process.env.TELEGRAM_WEBHOOK_URL?.trim() || "";
  },
  get webhookSecret() {
    return process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || "";
  },
  /** Дополнительные чаты (группы) для уведомлений о заявках с сайта */
  get leadsChatIds() {
    return list(process.env.TELEGRAM_LEADS_CHAT_IDS);
  },
  /** Адрес ERP для кнопок «Открыть в ERP» */
  get erpPublicUrl() {
    return (process.env.ERP_PUBLIC_URL?.trim() || "").replace(/\/+$/, "");
  },
  /** Переопределение адреса Bot API (локальный фейковый сервер в тестах) */
  get apiRoot() {
    return process.env.TELEGRAM_API_ROOT?.trim() || "";
  },
  /** Отключить фоновые задачи (дайджест, напоминания) */
  get cronDisabled() {
    return process.env.TELEGRAM_CRON_DISABLED === "true";
  },
};

export const WEBHOOK_PATH = "/api/telegram/webhook";

/** Telegram принимает в URL-кнопках только публичные http(s)-адреса */
export function erpLink(path: string): string | null {
  const base = telegramConfig.erpPublicUrl;
  if (!base || !/^https?:\/\//.test(base) || /\/\/(localhost|127\.0\.0\.1)/.test(base)) return null;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

export function looksLikeTelegramToken(token: string): boolean {
  return /^\d+:[A-Za-z0-9_-]{20,}$/.test(token);
}
