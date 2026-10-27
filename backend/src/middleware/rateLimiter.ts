// src/middleware/rateLimiter.ts
import { Request, Response, NextFunction } from "express";

interface RateLimitOptions {
  windowMs: number;
  max: number;
  message?: string;
}

interface ClientRecord {
  count: number;
  resetTime: number;
}

export function createRateLimiter(options: RateLimitOptions) {
  const { windowMs, max, message = "Слишком много запросов. Пожалуйста, повторите позже." } = options;
  const clients = new Map<string, ClientRecord>();

  // Очистка устаревших записей каждые 5 минут
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [ip, record] of clients.entries()) {
      if (now > record.resetTime) {
        clients.delete(ip);
      }
    }
  }, 5 * 60 * 1000);
  timer.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    // В тестовой среде пропускаем проверки
    if (process.env.NODE_ENV === "test") {
      return next();
    }

    const ip = req.ip || req.socket.remoteAddress || "unknown-ip";
    const now = Date.now();
    const record = clients.get(ip);

    if (!record || now > record.resetTime) {
      clients.set(ip, {
        count: 1,
        resetTime: now + windowMs,
      });
      return next();
    }

    if (record.count >= max) {
      const retryAfterSeconds = Math.ceil((record.resetTime - now) / 1000);
      res.setHeader("Retry-After", retryAfterSeconds.toString());
      return res.status(429).json({
        error: message,
        retryAfter: retryAfterSeconds,
      });
    }

    record.count += 1;
    next();
  };
}

// 1. Защита от брутфорса паролей (15 попыток за 15 минут)
export const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: "Слишком много попыток входа с этого IP-адреса. Попробуйте через 15 минут.",
});

// 2. Лимитер на загрузку файлов (30 загрузок за 10 минут)
export const uploadRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 30,
  message: "Превышен лимит на загрузку файлов. Подождите несколько минут.",
});
