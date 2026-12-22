// src/routes/public-applicants.routes.ts
// «Работа у нас» на сайте. Вызывает только сервер сайта, ключ тот же, что у заявок: в браузер он не попадает.
import { Router } from "express";
import { createRateLimiter } from "../middleware/rateLimiter";
import { siteResponseBody } from "../schemas/applicant.schema";
import { ApplicantIntakeService } from "../services/ApplicantIntakeService";
import { AppError } from "../utils/errors";
import { requireIntakeKey } from "./public-leads.routes";

const router = Router();
// Все запросы идут с одного адреса сервера сайта, лимит по посетителю — там
const limiter = createRateLimiter({ windowMs: 60 * 1000, max: 60, message: "Слишком много запросов. Повторите позже." });

router.get("/vacancies", limiter, requireIntakeKey, async (_req, res) => {
  try {
    return res.json({ ok: true, items: await ApplicantIntakeService.publicVacancies() });
  } catch (error) {
    console.error("[applicants] вакансии для сайта:", error instanceof Error ? error.message : error);
    return res.status(500).json({ ok: false, error: "Internal error" });
  }
});

// Ошибки разбираем здесь, а не в общем обработчике: он пишет тело запроса в журнал, а в нём резюме и телефон
router.post("/", limiter, requireIntakeKey, async (req, res) => {
  const parsed = siteResponseBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message ?? "Проверьте анкету" });
  try {
    const { id, duplicate } = await ApplicantIntakeService.respond(parsed.data);
    return res.status(duplicate ? 200 : 201).json({ ok: true, id, duplicate });
  } catch (error) {
    if (error instanceof AppError && error.statusCode < 500) return res.status(400).json({ ok: false, error: error.message });
    console.error("[applicants] отклик с сайта не принят:", error instanceof Error ? error.name : "unknown");
    return res.status(500).json({ ok: false, error: "Internal error" });
  }
});

export default router;
