// src/routes/leads.routes.ts
// Раздел «Заявки с сайта» в ERP
import { Router, Request } from "express";
import { checkRole } from "../middleware/checkRole";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/errorHandler";
import { prisma } from "../prisma";
import { ApiResponse } from "../utils/response";
import { CONTACT_METHOD_LABELS, LeadService, LEAD_ROLES, type LeadActor } from "../services/LeadService";
import {
  analyticsRequestSchema,
  createLeadRequestSchema,
  leadCommentRequestSchema,
  leadIdRequestSchema,
  listLeadsRequestSchema,
  updateLeadRequestSchema,
  type ListLeadsQuery,
  LOST_REASON_PRESETS,
} from "../schemas/lead.schema";

const router = Router();

router.use(checkRole(LEAD_ROLES));

const webActor = (req: Request): LeadActor => ({
  employeeId: req.user!.employeeId,
  userId: req.user!.id,
  via: "WEB",
});

// GET /api/leads — список с фильтрами и пагинацией
router.get(
  "/",
  validate(listLeadsRequestSchema),
  asyncHandler(async (req, res) => {
    const result = await LeadService.list(req.query as unknown as ListLeadsQuery, req.user!.employeeId);
    return ApiResponse.list(res, result.items, result.total, result.page, result.pageSize);
  })
);

// GET /api/leads/stats — воронка и метрики
router.get(
  "/stats",
  asyncHandler(async (_req, res) => ApiResponse.success(res, await LeadService.stats()))
);

// GET /api/leads/analytics?days=90 — воронка, источники, динамика, причины отказов
router.get(
  "/analytics",
  validate(analyticsRequestSchema),
  asyncHandler(async (req, res) => ApiResponse.success(res, await LeadService.analytics(Number(req.query.days))))
);

// GET /api/leads/meta — справочники для форм (причины отказа, способы связи)
router.get("/meta", (_req, res) =>
  ApiResponse.success(res, { lostReasons: LOST_REASON_PRESETS, contactMethods: CONTACT_METHOD_LABELS })
);

// GET /api/leads/new-count — для бейджа в боковом меню
router.get(
  "/new-count",
  asyncHandler(async (_req, res) => ApiResponse.success(res, { count: await LeadService.countNew() }))
);

// GET /api/leads/assignees — кому можно назначить заявку
router.get(
  "/assignees",
  asyncHandler(async (_req, res) => ApiResponse.success(res, await LeadService.listAssignees()))
);

// GET /api/leads/export.csv — выгрузка с текущими фильтрами
router.get(
  "/export.csv",
  validate(listLeadsRequestSchema),
  asyncHandler(async (req, res) => {
    const csv = await LeadService.exportCsv(req.query as unknown as ListLeadsQuery, req.user!.employeeId);
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="leads-${date}.csv"`);
    return res.send(csv);
  })
);

// GET /api/leads/:id — карточка с историей и связанными заявками
router.get(
  "/:id",
  validate(leadIdRequestSchema),
  asyncHandler(async (req, res) => ApiResponse.success(res, await LeadService.get(Number(req.params.id))))
);

// POST /api/leads — ручное создание (звонок, визит)
router.post(
  "/",
  validate(createLeadRequestSchema),
  asyncHandler(async (req, res) => ApiResponse.created(res, await LeadService.createManual(req.body, webActor(req))))
);

// PATCH /api/leads/:id — статус, ответственный, встреча, данные
router.patch(
  "/:id",
  validate(updateLeadRequestSchema),
  asyncHandler(async (req, res) =>
    ApiResponse.updated(res, await LeadService.update(Number(req.params.id), req.body, webActor(req)))
  )
);

// POST /api/leads/:id/comments — комментарий в ленту
router.post(
  "/:id/comments",
  validate(leadCommentRequestSchema),
  asyncHandler(async (req, res) =>
    ApiResponse.created(res, await LeadService.addComment(Number(req.params.id), req.body.text, webActor(req)))
  )
);

// DELETE /api/leads/:id — удаление персональных данных (с записью в журнал действий)
router.delete(
  "/:id",
  validate(leadIdRequestSchema),
  asyncHandler(async (req, res) => {
    const removed = await LeadService.remove(Number(req.params.id));
    await prisma.actionLog
      .create({
        data: {
          userId: req.user!.id,
          action: "LEAD_DELETED",
          details: { leadId: removed.id, parentName: removed.parentName },
        },
      })
      .catch((error) => console.warn("ActionLog error:", error));
    return ApiResponse.deleted(res);
  })
);

export default router;
