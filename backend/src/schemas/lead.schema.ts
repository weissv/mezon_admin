// src/schemas/lead.schema.ts
// Валидация заявок с сайта (публичный приём и работа в ERP)
import { z } from "zod";
import { normalizePhone } from "../utils/phone";

export const LEAD_STATUSES = [
  "NEW",
  "CONTACTED",
  "MEETING_SCHEDULED",
  "MEETING_DONE",
  "ENROLLED",
  "LOST",
  "SPAM",
] as const;

export type LeadStatusValue = (typeof LEAD_STATUSES)[number];

/** Как родителю удобнее, чтобы с ним связались */
export const CONTACT_METHODS = ["call", "telegram", "whatsapp"] as const;
export type ContactMethod = (typeof CONTACT_METHODS)[number];

/** Частые причины отказа — для аналитики (можно указать и свою) */
export const LOST_REASON_PRESETS = [
  "Дорого",
  "Далеко от дома",
  "Выбрали другую школу",
  "Не подошла программа",
  "Нет мест в нужном классе",
  "Не выходит на связь",
  "Передумали / неактуально",
] as const;

const contactMethodField = z
  .string()
  .trim()
  .toLowerCase()
  .optional()
  .nullable()
  .transform((value) => (value && (CONTACT_METHODS as readonly string[]).includes(value) ? (value as ContactMethod) : value === undefined ? undefined : null))
  .optional();

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    // undefined (поле не передано) остаётся undefined, пустая строка → null
    .transform((value) => (value === undefined ? undefined : value ? value : null))
    .optional();

const phoneField = z
  .string()
  .trim()
  .max(32)
  .transform((value, ctx) => {
    const normalized = normalizePhone(value);
    if (!normalized) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Некорректный номер телефона" });
      return z.NEVER;
    }
    return normalized;
  });

const gradeField = z.coerce.number().int().min(1).max(11).optional().nullable();

const personName = z.string().trim().min(2, "Укажите имя (минимум 2 символа)").max(100);

/** Тело публичной заявки с лендинга (приходит от сервера лендинга) */
export const publicLeadBodySchema = z.object({
  externalId: z
    .string()
    .trim()
    .min(8)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/, "Некорректный идентификатор заявки"),
  parentName: personName,
  phone: phoneField,
  childName: optionalText(100),
  grade: gradeField,
  source: z.string().trim().min(1).max(120).default("Сайт"),
  quiz: z
    .object({
      score: z.coerce.number().int().min(0).max(100),
      max: z.coerce.number().int().min(1).max(100),
      tier: z.string().trim().max(32).optional().nullable(),
    })
    .optional()
    .nullable(),
  pageUrl: optionalText(500),
  referrer: optionalText(500),
  utm: z
    .object({
      source: optionalText(200),
      medium: optionalText(200),
      campaign: optionalText(200),
      content: optionalText(200),
      term: optionalText(200),
    })
    .partial()
    .optional()
    .nullable(),
  userAgent: optionalText(400),
  ip: optionalText(64),
  consent: z.boolean().optional(),
  contactMethod: contactMethodField,
});

export type PublicLeadInput = z.infer<typeof publicLeadBodySchema>;

/** Ручное создание заявки в ERP (звонок, визит) */
export const createLeadBodySchema = z.object({
  parentName: personName,
  phone: phoneField,
  childName: optionalText(100),
  grade: gradeField,
  source: z.string().trim().min(1).max(120).default("Звонок"),
  comment: optionalText(2000),
  assigneeId: z.coerce.number().int().positive().optional().nullable(),
  contactMethod: contactMethodField,
});

export type CreateLeadInput = z.infer<typeof createLeadBodySchema>;

export const updateLeadBodySchema = z
  .object({
    status: z.enum(LEAD_STATUSES).optional(),
    assigneeId: z.coerce.number().int().positive().nullable().optional(),
    meetingAt: z.coerce.date().nullable().optional(),
    lostReason: optionalText(500),
    parentName: personName.optional(),
    phone: phoneField.optional(),
    childName: optionalText(100),
    grade: gradeField,
    source: z.string().trim().min(1).max(120).optional(),
    contactMethod: contactMethodField,
    nextActionAt: z.coerce.date().nullable().optional(),
    nextActionNote: optionalText(300),
  })
  .refine((data) => Object.keys(data).length > 0, { message: "Нет данных для обновления" });

export type UpdateLeadInput = z.infer<typeof updateLeadBodySchema>;

export const leadCommentBodySchema = z.object({
  text: z.string().trim().min(1, "Комментарий пустой").max(2000),
});

export const listLeadsQuerySchema = z.object({
  status: z
    .string()
    .optional()
    .transform((value) =>
      value
        ? value
            .split(",")
            .map((s) => s.trim().toUpperCase())
            .filter((s): s is LeadStatusValue => (LEAD_STATUSES as readonly string[]).includes(s))
        : undefined
    ),
  q: z.string().trim().max(100).optional(),
  grade: z.coerce.number().int().min(1).max(11).optional(),
  source: z.string().trim().max(120).optional(),
  assignee: z.union([z.literal("me"), z.literal("none"), z.coerce.number().int().positive()]).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  /** Только открытые заявки с просроченным следующим шагом */
  overdue: z
    .union([z.literal("1"), z.literal("true"), z.literal(true)])
    .optional()
    .transform((value) => Boolean(value)),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export type ListLeadsQuery = z.infer<typeof listLeadsQuerySchema>;

export const idParamSchema = z.object({ id: z.coerce.number().int().positive() });

export const analyticsQuerySchema = z.object({
  days: z.coerce.number().int().min(7).max(730).default(90),
});

// Обёртки для middleware validate ({ body, query, params })
export const publicLeadRequestSchema = z.object({ body: publicLeadBodySchema });
export const createLeadRequestSchema = z.object({ body: createLeadBodySchema });
export const updateLeadRequestSchema = z.object({ params: idParamSchema, body: updateLeadBodySchema });
export const leadCommentRequestSchema = z.object({ params: idParamSchema, body: leadCommentBodySchema });
export const leadIdRequestSchema = z.object({ params: idParamSchema });
export const listLeadsRequestSchema = z.object({ query: listLeadsQuerySchema });
export const analyticsRequestSchema = z.object({ query: analyticsQuerySchema });

/** Календарный день или момент. `plain` — дата без времени, сутки по UTC. */
export type ExportDateBound = { date: Date; plain: boolean };

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export function parseExportDate(value: string): ExportDateBound | null {
  const plain = ISO_DATE.exec(value);
  if (plain) {
    const year = Number(plain[1]);
    const month = Number(plain[2]);
    const day = Number(plain[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return { date, plain: true };
  }
  const normalized = value.endsWith("z") ? `${value.slice(0, -1)}Z` : value;
  if (!ISO_DATETIME.test(normalized)) return null;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return null;
  return { date, plain: false };
}

const exportDateField = z
  .string()
  .trim()
  .optional()
  .transform((value, ctx) => {
    if (value === undefined || value === "") return undefined;
    const parsed = parseExportDate(value);
    if (!parsed) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Ожидается дата ISO: YYYY-MM-DD или YYYY-MM-DDTHH:mm:ssZ",
      });
      return z.NEVER;
    }
    return parsed;
  });

const exportChannelField = z
  .string()
  .trim()
  .optional()
  .transform((value, ctx) => {
    if (value === undefined || value === "") return "WEBSITE" as const;
    if (value.toLowerCase() === "all") return "all" as const;
    const normalized = value.toUpperCase();
    if (normalized === "WEBSITE" || normalized === "MANUAL" || normalized === "META") return normalized;
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "channel: WEBSITE, MANUAL, META или all" });
    return z.NEVER;
  });

const exportStatusField = z
  .string()
  .trim()
  .optional()
  .transform((value, ctx) => {
    if (value === undefined || value === "") return undefined;
    const normalized = value.toUpperCase();
    if ((LEAD_STATUSES as readonly string[]).includes(normalized)) return normalized as LeadStatusValue;
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Неизвестный статус заявки" });
    return z.NEVER;
  });

const exportFormatField = z
  .string()
  .trim()
  .optional()
  .transform((value, ctx) => {
    if (value === undefined || value === "") return "json" as const;
    const normalized = value.toLowerCase();
    if (normalized === "json" || normalized === "csv") return normalized;
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "format: json или csv" });
    return z.NEVER;
  });

/** Read-only выгрузка заявок. Все параметры необязательны. */
export const leadsExportQuerySchema = z
  .object({
    from: exportDateField,
    to: exportDateField,
    status: exportStatusField,
    channel: exportChannelField,
    updatedSince: exportDateField,
    limit: z.coerce.number().int().min(1).max(5000).default(1000),
    cursor: z.string().trim().min(1).max(512).optional(),
    offset: z.coerce.number().int().min(0).max(1_000_000).optional(),
    format: exportFormatField,
  })
  .refine(
    (data) => {
      if (!data.from || !data.to) return true;
      if (data.to.plain) return data.from.date.getTime() < data.to.date.getTime() + 86_400_000;
      return data.from.date.getTime() <= data.to.date.getTime();
    },
    { message: "from позже to", path: ["from"] }
  );

export type LeadsExportQuery = z.infer<typeof leadsExportQuerySchema>;

export const leadsExportRequestSchema = z.object({ query: leadsExportQuerySchema });
