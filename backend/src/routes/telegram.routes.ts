// src/routes/telegram.routes.ts
// Telegram в профиле ERP: привязка, статус, настройки уведомлений
import { Router, Request } from "express";
import { z } from "zod";
import type { Role } from "@prisma/client";
import { prisma } from "../prisma";
import { asyncHandler } from "../middleware/errorHandler";
import { validate } from "../middleware/validate";
import { ApiResponse } from "../utils/response";
import { AuthorizationError, NotFoundError, ValidationError } from "../utils/errors";
import { createLinkToken, getBotUsername, unlinkTelegram } from "../modules/telegram/link";
import { isBotReady, sendToChat } from "../modules/telegram/notifier";
import { CATEGORY_META, categoriesForRole, readPrefs, type NotificationCategory } from "../modules/telegram/prefs";
import { lines } from "../modules/telegram/format";

const router = Router();

const MANAGE_OTHERS_ROLES: Role[] = ["DEVELOPER", "DIRECTOR", "DEPUTY", "ADMIN"];

/** Свой userId или чужой — только для админских ролей */
function targetUserId(req: Request): number {
  const raw = req.query.userId ?? req.body?.userId;
  if (raw === undefined || raw === null || raw === "") return req.user!.id;
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new ValidationError("Некорректный userId");
  if (id !== req.user!.id && !MANAGE_OTHERS_ROLES.includes(req.user!.role as Role)) throw new AuthorizationError();
  return id;
}

async function statusOf(userId: number) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      role: true,
      telegramChatId: true,
      telegramUsername: true,
      telegramLinkedAt: true,
      telegramBlockedAt: true,
      telegramPrefs: true,
    },
  });
  if (!user) throw new NotFoundError("Пользователь");
  const prefs = readPrefs(user.telegramPrefs);
  return {
    userId: user.id,
    botReady: isBotReady(),
    botUsername: getBotUsername(),
    linked: Boolean(user.telegramChatId),
    username: user.telegramUsername,
    linkedAt: user.telegramLinkedAt,
    // Привязан, но бот не может писать (не запущен новый бот или заблокирован)
    deliveryBlocked: Boolean(user.telegramChatId && user.telegramBlockedAt),
    categories: categoriesForRole(user.role).map((key) => ({
      key,
      label: CATEGORY_META[key].label,
      description: CATEGORY_META[key].description,
      enabled: prefs[key],
    })),
  };
}

// GET /api/telegram/status[?userId=]
router.get("/status", asyncHandler(async (req, res) => ApiResponse.success(res, await statusOf(targetUserId(req)))));

// POST /api/telegram/link — одноразовая ссылка t.me/<bot>?start=<token> (15 минут)
router.post(
  "/link",
  asyncHandler(async (req, res) => {
    const userId = targetUserId(req);
    const link = await createLinkToken(userId);
    if (!link.url) throw new ValidationError("Telegram-бот не запущен на сервере — ссылку создать нельзя");
    return ApiResponse.success(res, { url: link.url, expiresAt: link.expiresAt });
  })
);

// DELETE /api/telegram/link[?userId=] — отвязать
router.delete(
  "/link",
  asyncHandler(async (req, res) => {
    const userId = targetUserId(req);
    await unlinkTelegram(userId);
    return ApiResponse.success(res, await statusOf(userId));
  })
);

const prefsSchema = z.object({
  body: z.object({ prefs: z.record(z.string(), z.boolean()) }),
});

// PUT /api/telegram/prefs — свои настройки уведомлений
router.put(
  "/prefs",
  validate(prefsSchema),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { role: true, telegramPrefs: true } });
    if (!user) throw new NotFoundError("Пользователь");
    const allowed = categoriesForRole(user.role);
    const prefs = readPrefs(user.telegramPrefs);
    for (const [key, value] of Object.entries(req.body.prefs as Record<string, boolean>)) {
      if (allowed.includes(key as NotificationCategory)) prefs[key as NotificationCategory] = value;
    }
    await prisma.user.update({ where: { id: req.user!.id }, data: { telegramPrefs: prefs } });
    return ApiResponse.success(res, await statusOf(req.user!.id));
  })
);

// POST /api/telegram/test — проверочное сообщение себе
router.post(
  "/test",
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { telegramChatId: true } });
    if (!user?.telegramChatId) throw new ValidationError("Telegram не привязан");
    const messageId = await sendToChat(user.telegramChatId, {
      text: lines("✅ <b>Проверка связи</b>", "Уведомления ERP доходят до вас."),
    });
    if (!messageId) throw new ValidationError("Не удалось отправить. Откройте бота и нажмите «Старт».");
    return ApiResponse.success(res, { delivered: true });
  })
);

export default router;
