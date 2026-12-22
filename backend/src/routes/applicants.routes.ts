// src/routes/applicants.routes.ts
// Раздел «Соискатели»: вакансии, карточки, встречи, резюме
import path from "path";
import { Router, Request, Response, NextFunction } from "express";
import multer from "multer";
import { checkRole } from "../middleware/checkRole";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/errorHandler";
import { uploadRateLimiter } from "../middleware/rateLimiter";
import { prisma } from "../prisma";
import { ApiResponse } from "../utils/response";
import { ValidationError } from "../utils/errors";
import { APPLICANT_ROLES, ApplicantService, viewerOf } from "../services/ApplicantService";
import {
  applicantRequests as schema,
  type AnalyticsQuery,
  type AvailabilityQuery,
  type CalendarQuery,
  type ListApplicantsQuery,
} from "../schemas/applicant.schema";

const router = Router();
router.use(checkRole(APPLICANT_ROLES));

const viewer = (req: Request) => viewerOf(req.user!);
const idOf = (req: Request) => Number(req.params.id);

router.get("/meta", asyncHandler(async (_req, res) => ApiResponse.success(res, await ApplicantService.meta())));
router.get("/stats", asyncHandler(async (req, res) => ApiResponse.success(res, await ApplicantService.stats(viewer(req)))));
router.get(
  "/awaiting-count",
  asyncHandler(async (req, res) => ApiResponse.success(res, await ApplicantService.attention(viewer(req))))
);
router.get("/incoming", asyncHandler(async (req, res) => ApiResponse.success(res, await ApplicantService.incoming(viewer(req)))));
router.get(
  "/analytics",
  validate(schema.analytics),
  asyncHandler(async (req, res) => ApiResponse.success(res, await ApplicantService.analytics(req.query as unknown as AnalyticsQuery, viewer(req))))
);
router.get("/lessons", asyncHandler(async (_req, res) => ApiResponse.success(res, await ApplicantService.weekLessons())));
router.get(
  "/calendar",
  validate(schema.calendar),
  asyncHandler(async (req, res) =>
    ApiResponse.success(res, await ApplicantService.calendar(req.query as unknown as CalendarQuery, viewer(req)))
  )
);
router.get(
  "/availability",
  validate(schema.availability),
  asyncHandler(async (req, res) =>
    ApiResponse.success(res, await ApplicantService.availability(req.query as unknown as AvailabilityQuery))
  )
);
router.get(
  "/lookup",
  validate(schema.lookup),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as { phone: string; excludeId?: number };
    return ApiResponse.success(res, await ApplicantService.lookup(query.phone, viewer(req), query.excludeId));
  })
);

// ───────── Вакансии ─────────
router.get("/vacancies", asyncHandler(async (req, res) => ApiResponse.success(res, await ApplicantService.listVacancies(viewer(req)))));
router.post(
  "/vacancies",
  validate(schema.createVacancy),
  asyncHandler(async (req, res) => ApiResponse.created(res, await ApplicantService.createVacancy(req.body, viewer(req))))
);
router.patch(
  "/vacancies/:id",
  validate(schema.updateVacancy),
  asyncHandler(async (req, res) => ApiResponse.updated(res, await ApplicantService.updateVacancy(idOf(req), req.body, viewer(req))))
);
router.delete(
  "/vacancies/:id",
  validate(schema.id),
  asyncHandler(async (req, res) => {
    await ApplicantService.removeVacancy(idOf(req), viewer(req));
    return ApiResponse.deleted(res);
  })
);

// ───────── Встречи ─────────
router.patch(
  "/meetings/:id",
  validate(schema.updateMeeting),
  asyncHandler(async (req, res) => ApiResponse.updated(res, await ApplicantService.updateMeeting(idOf(req), req.body, viewer(req))))
);
router.post(
  "/meetings/:id/result",
  validate(schema.meetingResult),
  asyncHandler(async (req, res) => ApiResponse.updated(res, await ApplicantService.setResult(idOf(req), req.body, viewer(req))))
);
router.put(
  "/meetings/:id/quick-result",
  validate(schema.quickResult),
  asyncHandler(async (req, res) => {
    await ApplicantService.setQuickResult(idOf(req), req.body.result, viewer(req));
    return ApiResponse.updated(res, { id: idOf(req) });
  })
);
router.delete(
  "/meetings/:id",
  validate(schema.id),
  asyncHandler(async (req, res) => {
    await ApplicantService.removeMeeting(idOf(req), viewer(req));
    return ApiResponse.deleted(res);
  })
);

// ───────── Свои дела в журнале ─────────
router.post(
  "/notes",
  validate(schema.createNote),
  asyncHandler(async (req, res) => ApiResponse.created(res, await ApplicantService.createNote(req.body, viewer(req))))
);
router.patch(
  "/notes/:id",
  validate(schema.updateNote),
  asyncHandler(async (req, res) => ApiResponse.updated(res, await ApplicantService.updateNote(idOf(req), req.body)))
);
router.delete(
  "/notes/:id",
  validate(schema.id),
  asyncHandler(async (req, res) => {
    await ApplicantService.removeNote(idOf(req));
    return ApiResponse.deleted(res);
  })
);

// ───────── Файлы ─────────
/** Тип определяем по расширению сами: присланному браузером MIME не доверяем */
const FILE_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};
const MAX_FILE_MB = 10;
const fileUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: 1 } }).single("file");
const receiveFile = (req: Request, res: Response, next: NextFunction) =>
  fileUpload(req, res, (error: unknown) => {
    if (!error) return next();
    const tooBig = error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE";
    next(new ValidationError(tooBig ? `Файл больше ${MAX_FILE_MB} МБ` : "Не удалось принять файл"));
  });

router.get(
  "/files/:id",
  validate(schema.id),
  asyncHandler(async (req, res) => {
    const file = await ApplicantService.getFile(idOf(req), viewer(req));
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`);
    return res.send(Buffer.from(file.data));
  })
);
router.delete(
  "/files/:id",
  validate(schema.id),
  asyncHandler(async (req, res) => {
    await ApplicantService.removeFile(idOf(req), viewer(req));
    return ApiResponse.deleted(res);
  })
);

// ───────── Соискатели ─────────
router.get(
  "/",
  validate(schema.list),
  asyncHandler(async (req, res) => {
    const result = await ApplicantService.list(req.query as unknown as ListApplicantsQuery, viewer(req));
    return ApiResponse.list(res, result.items, result.total, result.page, result.pageSize);
  })
);
router.post(
  "/",
  validate(schema.create),
  asyncHandler(async (req, res) => ApiResponse.created(res, await ApplicantService.create(req.body, viewer(req))))
);
router.get("/:id", validate(schema.id), asyncHandler(async (req, res) => ApiResponse.success(res, await ApplicantService.get(idOf(req), viewer(req)))));
router.patch(
  "/:id",
  validate(schema.update),
  asyncHandler(async (req, res) => ApiResponse.updated(res, await ApplicantService.update(idOf(req), req.body, viewer(req))))
);
router.delete(
  "/:id",
  validate(schema.id),
  asyncHandler(async (req, res) => {
    await ApplicantService.remove(idOf(req), viewer(req));
    // В журнале — только номер карточки: данные человека удалены по-настоящему
    await prisma.actionLog
      .create({ data: { userId: req.user!.id, action: "APPLICANT_DELETED", details: { applicantId: idOf(req) } } })
      .catch((error) => console.warn("ActionLog error:", error));
    return ApiResponse.deleted(res);
  })
);
router.post(
  "/:id/comments",
  validate(schema.comment),
  asyncHandler(async (req, res) => ApiResponse.created(res, await ApplicantService.addComment(idOf(req), req.body.text, viewer(req))))
);
router.post(
  "/:id/meetings",
  validate(schema.createMeeting),
  asyncHandler(async (req, res) => ApiResponse.created(res, await ApplicantService.createMeeting(idOf(req), req.body, viewer(req))))
);
router.post(
  "/:id/hire",
  validate(schema.hire),
  asyncHandler(async (req, res) => ApiResponse.updated(res, await ApplicantService.hire(idOf(req), req.body, viewer(req))))
);
router.post(
  "/:id/files",
  uploadRateLimiter,
  validate(schema.id),
  receiveFile,
  asyncHandler(async (req, res) => {
    if (!req.file) throw new ValidationError("Файл не передан");
    // multer отдаёт имя в latin1: возвращаем кириллицу
    const name = path.basename(Buffer.from(req.file.originalname, "latin1").toString("utf8")).slice(0, 200);
    const mimeType = FILE_TYPES[path.extname(name).toLowerCase()];
    if (!mimeType) throw new ValidationError("Можно приложить PDF, Word или фото (JPG, PNG, WEBP)");
    return ApiResponse.created(res, await ApplicantService.addFile(idOf(req), { name, mimeType, data: req.file.buffer }, viewer(req)));
  })
);

export default router;
