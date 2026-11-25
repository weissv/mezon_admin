// src/routes/orders.routes.ts
// Реестр приказов (документооборот и кадровые приказы сотрудников)
import { Router, Request } from "express";
import { checkRole } from "../middleware/checkRole";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/errorHandler";
import { ApiResponse } from "../utils/response";
import { OrderService, type OrderActor } from "../services/OrderService";
import {
  cancelOrderSchema,
  createOrderSchema,
  listOrdersQuerySchema,
  nextOrderNumberQuerySchema,
  orderIdParamSchema,
  signOrderSchema,
  updateOrderSchema,
  type ListOrdersQuery,
  type OrderTypeValue,
} from "../schemas/order.schema";

const router = Router();

router.use(checkRole(["DEPUTY", "ADMIN"]));

const actorOf = (req: Request): OrderActor => ({
  userId: req.user?.id ?? null,
  employeeId: req.user?.employeeId ?? null,
});

// GET /api/orders — список приказов с фильтрами, пагинацией и сводкой
router.get(
  "/",
  validate(listOrdersQuerySchema),
  asyncHandler(async (req, res) => {
    const result = await OrderService.list(req.query as unknown as ListOrdersQuery);
    return ApiResponse.success(res, result);
  })
);

// GET /api/orders/next-number — подобрать следующий номер приказа по типу и году
router.get(
  "/next-number",
  validate(nextOrderNumberQuerySchema),
  asyncHandler(async (req, res) => {
    const type = (req.query.type as OrderTypeValue) || "GENERAL";
    const year = req.query.year ? Number(req.query.year) : undefined;
    return ApiResponse.success(res, await OrderService.getNextNumber(type, year));
  })
);

// GET /api/orders/:id — карточка приказа
router.get(
  "/:id",
  validate(orderIdParamSchema),
  asyncHandler(async (req, res) => ApiResponse.success(res, await OrderService.getById(Number(req.params.id))))
);

// POST /api/orders — создать приказ (черновик или сразу подписанный)
router.post(
  "/",
  validate(createOrderSchema),
  asyncHandler(async (req, res) => ApiResponse.created(res, await OrderService.create(req.body, actorOf(req))))
);

// PUT /api/orders/:id — обновить приказ
router.put(
  "/:id",
  validate(updateOrderSchema),
  asyncHandler(async (req, res) =>
    ApiResponse.updated(res, await OrderService.update(Number(req.params.id), req.body, actorOf(req)))
  )
);

// POST /api/orders/:id/sign — подписать приказ и синхронизировать с карточкой/посещаемостью
router.post(
  "/:id/sign",
  validate(signOrderSchema),
  asyncHandler(async (req, res) =>
    ApiResponse.updated(res, await OrderService.sign(Number(req.params.id), req.body ?? {}, actorOf(req)))
  )
);

// POST /api/orders/:id/cancel — отменить приказ
router.post(
  "/:id/cancel",
  validate(cancelOrderSchema),
  asyncHandler(async (req, res) =>
    ApiResponse.updated(res, await OrderService.cancel(Number(req.params.id), req.body?.reason, actorOf(req)))
  )
);

// DELETE /api/orders/:id — удалить приказ
router.delete(
  "/:id",
  validate(orderIdParamSchema),
  asyncHandler(async (req, res) => {
    await OrderService.remove(Number(req.params.id), actorOf(req));
    return ApiResponse.deleted(res);
  })
);

export default router;
