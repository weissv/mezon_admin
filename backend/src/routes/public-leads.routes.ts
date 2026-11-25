// src/routes/public-leads.routes.ts
// Приём заявок с лендинга. Вызывается сервер-сервер (lead_api.py на сервере лендинга)
// и защищён общим ключом: в браузер посетителя ключ никогда не попадает.
import { Router, Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/errorHandler";
import { createRateLimiter } from "../middleware/rateLimiter";
import { publicLeadRequestSchema } from "../schemas/lead.schema";
import { LeadService } from "../services/LeadService";

const router = Router();

// Страховка от злоупотреблений, основной лимит по IP посетителя — на сервере лендинга
const intakeRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  message: "Слишком много заявок. Повторите позже.",
});

export function safeEqual(a: string, b: string): boolean {
  const left = crypto.createHash("sha256").update(a).digest();
  const right = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(left, right);
}

export function requireIntakeKey(req: Request, res: Response, next: NextFunction) {
  const expected = process.env.LEAD_INTAKE_API_KEY?.trim();
  if (!expected) {
    console.error("[leads] LEAD_INTAKE_API_KEY не задан — приём заявок отключён");
    return res.status(503).json({ ok: false, error: "Lead intake is not configured" });
  }
  const provided = String(req.headers["x-lead-intake-key"] ?? "");
  if (!provided || !safeEqual(provided, expected)) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }
  next();
}

router.post(
  "/",
  intakeRateLimiter,
  requireIntakeKey,
  validate(publicLeadRequestSchema),
  asyncHandler(async (req, res) => {
    const { lead, duplicate, merged } = await LeadService.intake(req.body);
    return res.status(duplicate ? 200 : 201).json({ ok: true, id: lead.id, duplicate, merged });
  })
);

export default router;
