// src/routes/tasks.routes.ts
// Раздел «Поручения»: журнал, переходы, регулярные
import { Router, Request } from "express";
import { checkRole } from "../middleware/checkRole";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/errorHandler";
import { ApiResponse } from "../utils/response";
import { ConflictError } from "../utils/errors";
import { TASK_ROLES, TaskService, taskViewerOf } from "../services/TaskService";
import { taskRequests as schema } from "../schemas/task.schema";
import { sendTaskReminder } from "../modules/telegram/handlers/tasks";

const router = Router();
router.use(checkRole(TASK_ROLES));

const viewer = (req: Request) => taskViewerOf(req.user!);
const idOf = (req: Request) => Number(req.params.id);

router.get("/meta", asyncHandler(async (req, res) => ApiResponse.success(res, { people: await TaskService.people(), me: viewer(req).employeeId })));
router.get("/attention", asyncHandler(async (req, res) => ApiResponse.success(res, await TaskService.attention(viewer(req)))));

// ───────── Регулярные ─────────
router.get("/templates", asyncHandler(async (req, res) => ApiResponse.success(res, await TaskService.listTemplates(viewer(req)))));
router.post(
  "/templates",
  validate(schema.createTemplate),
  asyncHandler(async (req, res) => ApiResponse.created(res, await TaskService.saveTemplate(null, req.body, viewer(req))))
);
router.put(
  "/templates/:id",
  validate(schema.updateTemplate),
  asyncHandler(async (req, res) => ApiResponse.updated(res, await TaskService.saveTemplate(idOf(req), req.body, viewer(req))))
);

// ───────── Журнал ─────────
router.get("/", validate(schema.list), asyncHandler(async (req, res) => ApiResponse.success(res, await TaskService.list(viewer(req), req.query.closed === "1"))));
router.post("/", validate(schema.create), asyncHandler(async (req, res) => ApiResponse.created(res, await TaskService.create(req.body.items, viewer(req)))));
router.get("/:id", validate(schema.id), asyncHandler(async (req, res) => ApiResponse.success(res, await TaskService.get(idOf(req), viewer(req)))));
router.patch("/:id", validate(schema.update), asyncHandler(async (req, res) => ApiResponse.updated(res, await TaskService.update(idOf(req), req.body, viewer(req)))));

router.post("/:id/take", validate(schema.id), asyncHandler(async (req, res) => ApiResponse.updated(res, await TaskService.take(idOf(req), viewer(req)))));
router.post("/:id/move", validate(schema.move), asyncHandler(async (req, res) => ApiResponse.updated(res, await TaskService.move(idOf(req), req.body.dueOn, req.body.reason, viewer(req)))));
router.post("/:id/submit", validate(schema.submit), asyncHandler(async (req, res) => ApiResponse.updated(res, await TaskService.submit(idOf(req), req.body.text, viewer(req)))));
router.post("/:id/approve", validate(schema.id), asyncHandler(async (req, res) => ApiResponse.updated(res, await TaskService.approve(idOf(req), viewer(req)))));
router.post("/:id/return", validate(schema.reason), asyncHandler(async (req, res) => ApiResponse.updated(res, await TaskService.giveBack(idOf(req), req.body.text, viewer(req)))));
router.post("/:id/cancel", validate(schema.reason), asyncHandler(async (req, res) => ApiResponse.updated(res, await TaskService.cancel(idOf(req), req.body.text, viewer(req)))));
router.post("/:id/comments", validate(schema.comment), asyncHandler(async (req, res) => ApiResponse.created(res, await TaskService.comment(idOf(req), req.body.text, viewer(req)))));
router.post(
  "/:id/remind",
  validate(schema.id),
  asyncHandler(async (req, res) => {
    const task = await TaskService.remindable(idOf(req), viewer(req));
    if (!(await sendTaskReminder(task.id, "👋 <b>Автор напоминает о поручении</b>"))) {
      throw new ConflictError("Бот не смог написать: у сотрудника не подключён Telegram или отключены уведомления о поручениях");
    }
    await TaskService.log(task.id, "REMINDED", viewer(req));
    return ApiResponse.updated(res, { id: task.id });
  })
);

export default router;
