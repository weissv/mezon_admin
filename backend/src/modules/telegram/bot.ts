// src/modules/telegram/bot.ts
// Запуск бота: webhook (прод) или long polling (локально), команды, обработчики
import type { Request, Response, NextFunction } from "express";
import { Telegraf } from "telegraf";
import { looksLikeTelegramToken, telegramConfig, WEBHOOK_PATH } from "./config";
import { setTelegramApi } from "./notifier";
import { setBotUsername } from "./link";
import { registerStartHandlers } from "./handlers/start";
import { registerLeadHandlers, subscribeLeadEvents } from "./handlers/leads";
import { registerApplicantHandlers, subscribeApplicantEvents } from "./handlers/applicants";
import { registerTaskHandlers, subscribeTaskEvents } from "./handlers/tasks";
import { registerApprovalHandlers } from "./handlers/approvals";
import { registerTodayHandlers } from "./handlers/today";
import { registerSettingsHandlers } from "./handlers/settings";
import { registerReplyRouter } from "./handlers/replies";
import { registerReportHandlers } from "./handlers/reports";
import { startTelegramCron, stopTelegramCron } from "./cron";

let bot: Telegraf | null = null;
let webhookHandler: ((req: Request, res: Response, next: NextFunction) => Promise<void>) | null = null;

const ALLOWED_UPDATES = ["message", "callback_query"] as const;

const COMMANDS = [
  { command: "today", description: "Мой день" },
  { command: "tasks", description: "Мои поручения" },
  { command: "leads", description: "Новые заявки с сайта" },
  { command: "my", description: "Мои заявки в работе" },
  { command: "find", description: "Найти заявку по телефону или имени" },
  { command: "hr", description: "Соискатели: встречи и итоги" },
  { command: "stats", description: "Отчёт по приёму за неделю" },
  { command: "settings", description: "Настройки уведомлений" },
  { command: "me", description: "Статус привязки" },
  { command: "help", description: "Что умеет бот" },
];

export function buildBot(token: string): Telegraf {
  const instance = new Telegraf(token, {
    handlerTimeout: 30_000,
    ...(telegramConfig.apiRoot ? { telegram: { apiRoot: telegramConfig.apiRoot } } : {}),
  });

  instance.catch((error, ctx) => {
    console.error(`[telegram] ошибка обработки update ${ctx.update.update_id}:`, error);
  });

  // Каналы и редактирования не обрабатываем
  instance.use(async (ctx, next) => {
    if (ctx.channelPost || ctx.editedMessage) return;
    return next();
  });

  // Порядок важен: ответы на сообщения бота разбираем раньше текстовых кнопок меню
  registerReplyRouter(instance);
  registerStartHandlers(instance);
  registerLeadHandlers(instance);
  registerApplicantHandlers(instance);
  registerTaskHandlers(instance);
  registerApprovalHandlers(instance);
  registerTodayHandlers(instance);
  registerSettingsHandlers(instance);
  registerReportHandlers(instance);

  return instance;
}

/** Паузы между попытками подключиться; последняя повторяется, пока связь не появится */
const RETRY_DELAYS_MS = [5_000, 15_000, 30_000, 60_000, 300_000];
let retryTimer: NodeJS.Timeout | null = null;
// Меняется при каждой остановке: опоздавший запуск не должен оживить уже остановленного бота
let generation = 0;

/**
 * Запуск бота. Никогда не бросает — ERP работает и без Telegram.
 * Если сеть подвела при старте, пробуем снова: иначе уведомлений не будет до следующего перезапуска.
 */
export async function startTelegramBot(attempt = 0): Promise<void> {
  const current = generation;
  const token = telegramConfig.token;
  if (!token) {
    console.warn("⚠️ TELEGRAM_BOT_TOKEN не задан — Telegram-бот отключён");
    return;
  }
  if (!looksLikeTelegramToken(token)) {
    console.warn("⚠️ TELEGRAM_BOT_TOKEN имеет некорректный формат — Telegram-бот отключён");
    return;
  }

  try {
    const instance = buildBot(token);
    const me = await instance.telegram.getMe();
    if (current !== generation) return;
    instance.botInfo = me;
    setBotUsername(me.username);

    await instance.telegram
      .setMyCommands(COMMANDS, { scope: { type: "all_private_chats" } })
      .catch((error) => console.warn("[telegram] setMyCommands:", error?.message ?? error));
    await instance.telegram
      .setMyDescription("Служебный бот Mezon School: заявки с сайта, согласования и сводка дня для сотрудников.")
      .catch(() => undefined);

    // Уведомления начинают работать сразу, не дожидаясь polling
    bot = instance;
    setTelegramApi(instance.telegram);
    subscribeLeadEvents();
    subscribeApplicantEvents();
    subscribeTaskEvents();

    if (telegramConfig.webhookUrl) {
      const secretToken = telegramConfig.webhookSecret || undefined;
      webhookHandler = instance.webhookCallback(WEBHOOK_PATH, { secretToken });
      await instance.telegram.setWebhook(telegramConfig.webhookUrl, {
        secret_token: secretToken,
        allowed_updates: [...ALLOWED_UPDATES],
      });
      console.log(`🤖 Telegram-бот @${me.username} запущен (webhook)`);
    } else {
      // Защита продакшена: локальный запуск с тем же токеном не должен снимать боевой вебхук
      const info = await instance.telegram.getWebhookInfo().catch(() => null);
      if (info?.url && process.env.TELEGRAM_FORCE_POLLING !== "true") {
        console.warn(
          `⚠️ У бота уже настроен вебхук (${info.url}). Polling не запущен, чтобы не сломать продакшен. ` +
            "Отправка уведомлений работает; для приёма команд задайте TELEGRAM_WEBHOOK_URL или TELEGRAM_FORCE_POLLING=true."
        );
        startTelegramCron();
        return;
      }
      // launch() в режиме polling не завершается, пока бот работает — не ждём его
      instance
        .launch({ allowedUpdates: [...ALLOWED_UPDATES], dropPendingUpdates: false })
        .catch((error) => console.error("❌ Telegram polling остановлен:", error?.message ?? error));
      console.log(`🤖 Telegram-бот @${me.username} запущен (long polling)`);
    }

    startTelegramCron();
  } catch (error) {
    bot = null;
    setTelegramApi(null);
    const message = error instanceof Error ? error.message : String(error);
    if (/401|unauthorized/i.test(message)) {
      console.warn("⚠️ TELEGRAM_BOT_TOKEN недействителен — Telegram-бот отключён");
    } else if (current === generation) {
      const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
      // Адрес запроса содержит токен: в журнал его не пишем
      console.error(`❌ Telegram-бот не запустился, попробуем через ${delay / 1000} с:`, message.replace(/bot\d+:[\w-]+/g, "bot***"));
      retryTimer = setTimeout(() => void startTelegramBot(attempt + 1), delay);
      retryTimer.unref();
    }
  }
}

export function stopTelegramBot(reason = "shutdown") {
  generation += 1;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  stopTelegramCron();
  if (bot && !webhookHandler) {
    try {
      bot.stop(reason);
    } catch {
      // бот не был запущен в polling
    }
  }
  bot = null;
  webhookHandler = null;
  setTelegramApi(null);
}

/** Express-обработчик вебхука (монтируется до authMiddleware) */
export function telegramWebhookMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!webhookHandler) return res.status(404).end();
  return webhookHandler(req, res, next);
}

export function getBot(): Telegraf | null {
  return bot;
}
