// src/schemas/order.schema.ts
// Валидация приказов по школе и кадрам
import { z } from "zod";

export const ORDER_TYPES = [
  "HIRE",
  "FIRE",
  "TRANSFER",
  "VACATION",
  "SICK_LEAVE",
  "BUSINESS_TRIP",
  "BONUS",
  "DISCIPLINARY",
  "GENERAL",
  "OTHER",
] as const;

export type OrderTypeValue = (typeof ORDER_TYPES)[number];

export const ORDER_STATUSES = ["DRAFT", "SIGNED", "CANCELLED"] as const;
export type OrderStatusValue = (typeof ORDER_STATUSES)[number];

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v === undefined ? undefined : v ? v : null))
    .optional();

const optionalDate = z.preprocess(
  (v) => (v === "" || v === undefined ? undefined : v === null ? null : v),
  z.coerce.date().nullable().optional()
);

const optionalPositiveInt = z.preprocess(
  (v) => (v === "" || v === undefined ? undefined : v === null ? null : v),
  z.coerce.number().int().positive().nullable().optional()
);

export const orderMetaSchema = z
  .object({
    newPosition: optionalText(150),
    newRate: z.preprocess(
      (v) => (v === "" || v === undefined ? undefined : v === null ? null : v),
      z.coerce.number().positive().nullable().optional()
    ),
    prevPosition: optionalText(150),
    prevRate: z.preprocess(
      (v) => (v === "" || v === undefined ? undefined : v === null ? null : v),
      z.coerce.number().positive().nullable().optional()
    ),
    amount: z.preprocess(
      (v) => (v === "" || v === undefined ? undefined : v === null ? null : v),
      z.coerce.number().nonnegative().nullable().optional()
    ),
    reason: optionalText(500),
    cancelReason: optionalText(500),
  })
  .passthrough()
  .optional()
  .nullable();

export const orderIdParamSchema = z.object({
  params: z.object({
    id: z.coerce.number().int().positive("Некорректный ID приказа"),
  }),
});

export const nextOrderNumberQuerySchema = z.object({
  query: z.object({
    type: z.enum(ORDER_TYPES).default("GENERAL"),
    year: z.coerce.number().int().min(2000).max(2100).optional(),
  }),
});

export const listOrdersQuerySchema = z.object({
  query: z.object({
    type: z.enum(ORDER_TYPES).optional(),
    status: z.enum(ORDER_STATUSES).optional(),
    employeeId: z.coerce.number().int().positive().optional(),
    from: optionalDate,
    to: optionalDate,
    search: z.string().trim().max(150).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(20),
  }),
});

export type ListOrdersQuery = z.infer<typeof listOrdersQuerySchema>["query"];

export const createOrderSchema = z.object({
  body: z.object({
    number: z.string().trim().min(1, "Укажите номер приказа").max(64).optional(),
    title: z.string().trim().min(2, "Укажите заголовок приказа").max(255),
    type: z.enum(ORDER_TYPES).default("GENERAL"),
    status: z.enum(["DRAFT", "SIGNED"]).default("DRAFT"),
    orderDate: z.coerce.date(),
    effectiveDate: optionalDate,
    endDate: optionalDate,
    content: optionalText(20000),
    basis: optionalText(500),
    signedBy: optionalText(150),
    signedAt: optionalDate,
    employeeId: optionalPositiveInt,
    templateId: optionalPositiveInt,
    fileUrl: z.string().trim().optional().nullable(),
    fileName: optionalText(255),
    fileSize: z.preprocess(
      (v) => (v === "" || v === undefined ? undefined : v === null ? null : v),
      z.coerce.number().int().nonnegative().nullable().optional()
    ),
    fileType: optionalText(120),
    applyToEmployee: z.boolean().optional().default(true),
    syncAttendance: z.boolean().optional().default(true),
    meta: orderMetaSchema,
  }),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>["body"];

export const updateOrderSchema = z.object({
  params: orderIdParamSchema.shape.params,
  body: z
    .object({
      number: z.string().trim().min(1).max(64).optional(),
      title: z.string().trim().min(2).max(255).optional(),
      type: z.enum(ORDER_TYPES).optional(),
      status: z.enum(ORDER_STATUSES).optional(),
      orderDate: z.coerce.date().optional(),
      effectiveDate: optionalDate,
      endDate: optionalDate,
      content: optionalText(20000),
      basis: optionalText(500),
      signedBy: optionalText(150),
      signedAt: optionalDate,
      employeeId: optionalPositiveInt,
      templateId: optionalPositiveInt,
      fileUrl: z.string().trim().optional().nullable(),
      fileName: optionalText(255),
      fileSize: z.preprocess(
        (v) => (v === "" || v === undefined ? undefined : v === null ? null : v),
        z.coerce.number().int().nonnegative().nullable().optional()
      ),
      fileType: optionalText(120),
      removeScan: z.boolean().optional(),
      applyToEmployee: z.boolean().optional(),
      syncAttendance: z.boolean().optional(),
      meta: orderMetaSchema,
    })
    .refine((obj) => Object.keys(obj).length > 0, { message: "Нет данных для обновления" }),
});

export type UpdateOrderInput = z.infer<typeof updateOrderSchema>["body"];

export const signOrderSchema = z.object({
  params: orderIdParamSchema.shape.params,
  body: z
    .object({
      signedBy: optionalText(150),
      signedAt: optionalDate,
      applyToEmployee: z.boolean().optional().default(true),
      syncAttendance: z.boolean().optional().default(true),
    })
    .optional(),
});

export type SignOrderInput = NonNullable<z.infer<typeof signOrderSchema>["body"]>;

export const cancelOrderSchema = z.object({
  params: orderIdParamSchema.shape.params,
  body: z
    .object({
      reason: optionalText(500),
    })
    .optional(),
});
