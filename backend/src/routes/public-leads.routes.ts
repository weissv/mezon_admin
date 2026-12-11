// src/routes/public-leads.routes.ts
// Приём заявок с лендинга. Вызывается сервер-сервер (lead_api.py на сервере лендинга)
// и защищён общим ключом: в браузер посетителя ключ никогда не попадает.
import { Router, Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/errorHandler";
import { createRateLimiter } from "../middleware/rateLimiter";
import { leadsExportRequestSchema, publicLeadRequestSchema, type LeadsExportQuery } from "../schemas/lead.schema";
import { LeadService } from "../services/LeadService";
import { prisma } from "../prisma";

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

// Выгрузка для синхронизации. Только чтение, отдельный ключ, без JWT.
const exportRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  message: "Слишком много запросов на выгрузку заявок. Повторите позже.",
});

/** Поля, которые вообще читаются из БД и попадают в ответ. Остальное не выбирается. */
export const LEAD_EXPORT_FIELDS = [
  "id",
  "createdAt",
  "updatedAt",
  "source",
  "channel",
  "utmSource",
  "utmMedium",
  "utmCampaign",
  "utmContent",
  "utmTerm",
  "referrer",
  "status",
  "lostReason",
  "repeatCount",
] as const;

export type LeadExportField = (typeof LEAD_EXPORT_FIELDS)[number];

export const leadExportSelect = {
  id: true,
  createdAt: true,
  updatedAt: true,
  source: true,
  channel: true,
  utmSource: true,
  utmMedium: true,
  utmCampaign: true,
  utmContent: true,
  utmTerm: true,
  referrer: true,
  status: true,
  lostReason: true,
  repeatCount: true,
} as const satisfies Prisma.LeadSelect & Record<LeadExportField, true>;

type ExtraLeadExportField = Exclude<keyof typeof leadExportSelect, LeadExportField>;
const _leadExportFieldsAreExact: ExtraLeadExportField extends never ? true : never = true;
void _leadExportFieldsAreExact;

type LeadExportRow = Prisma.LeadGetPayload<{ select: typeof leadExportSelect }>;
type DecodedExportCursor = { createdAt: Date; id: number };

function readHeader(req: Request, name: string): string {
  const value = req.headers[name];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export function requireExportKey(req: Request, res: Response, next: NextFunction) {
  const expected = process.env.LEADS_EXPORT_API_KEY?.trim();
  if (!expected) {
    console.error("[leads] LEADS_EXPORT_API_KEY не задан — выгрузка заявок отключена");
    return res.status(503).json({ ok: false, error: "Lead export is not configured" });
  }
  const provided = readHeader(req, "x-leads-export-key");
  if (!safeEqual(provided, expected)) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }
  next();
}

export function encodeLeadExportCursor(createdAt: Date, id: number): string {
  return Buffer.from(JSON.stringify({ createdAt: createdAt.toISOString(), id }), "utf8").toString("base64url");
}

export function decodeLeadExportCursor(cursor: string): DecodedExportCursor | null {
  try {
    const json = Buffer.from(cursor, "base64url").toString("utf8");
    if (!json || json.length > 200) return null;
    const parsed: unknown = JSON.parse(json);
    if (!parsed || typeof parsed !== "object") return null;
    const createdAtRaw = (parsed as { createdAt?: unknown }).createdAt;
    const id = (parsed as { id?: unknown }).id;
    if (typeof createdAtRaw !== "string" || typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) return null;
    const createdAt = new Date(createdAtRaw);
    if (Number.isNaN(createdAt.getTime()) || createdAt.toISOString() !== createdAtRaw) return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}

function buildLeadExportWhere(query: LeadsExportQuery, cursor: DecodedExportCursor | null): Prisma.LeadWhereInput {
  const where: Prisma.LeadWhereInput = {};
  const channel = query.channel ?? "WEBSITE";
  if (channel !== "all") where.channel = channel;
  if (query.status) where.status = query.status;

  const createdAt: Prisma.DateTimeFilter = {};
  if (query.from) createdAt.gte = query.from.date;
  if (query.to) {
    if (query.to.plain) createdAt.lt = new Date(query.to.date.getTime() + 86_400_000);
    else createdAt.lte = query.to.date;
  }
  if (createdAt.gte || createdAt.lt || createdAt.lte) where.createdAt = createdAt;
  if (query.updatedSince) where.updatedAt = { gte: query.updatedSince.date };

  if (!cursor) return where;
  const paging: Prisma.LeadWhereInput = {
    OR: [
      { createdAt: { gt: cursor.createdAt } },
      { createdAt: cursor.createdAt, id: { gt: cursor.id } },
    ],
  };
  return Object.keys(where).length ? { AND: [where, paging] } : paging;
}

function toExportItem(row: LeadExportRow): { [K in LeadExportField]: LeadExportRow[K] } {
  return {
    id: row.id,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    source: row.source,
    channel: row.channel,
    utmSource: row.utmSource,
    utmMedium: row.utmMedium,
    utmCampaign: row.utmCampaign,
    utmContent: row.utmContent,
    utmTerm: row.utmTerm,
    referrer: row.referrer,
    status: row.status,
    lostReason: row.lostReason,
    repeatCount: row.repeatCount,
  };
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = value instanceof Date ? value.toISOString() : String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function toCsv(items: Array<{ [K in LeadExportField]: LeadExportRow[K] }>): string {
  const header = LEAD_EXPORT_FIELDS.join(",");
  const lines = items.map((item) => LEAD_EXPORT_FIELDS.map((field) => csvCell(item[field])).join(","));
  return [header, ...lines].join("\r\n") + "\r\n";
}

const exportLeads = asyncHandler(async (req, res) => {
  const query = req.query as unknown as LeadsExportQuery;
  const cursor = query.cursor ? decodeLeadExportCursor(query.cursor) : null;
  if (query.cursor && !cursor) {
    return res.status(400).json({ ok: false, error: "Invalid cursor" });
  }

  const limit = query.limit ?? 1000;
  const rows = await prisma.lead.findMany({
    where: buildLeadExportWhere(query, cursor),
    select: leadExportSelect,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: limit + 1,
    ...(cursor || !query.offset ? {} : { skip: query.offset }),
  });

  const hasMore = rows.length > limit;
  const items = (hasMore ? rows.slice(0, limit) : rows).map(toExportItem);
  const last = items[items.length - 1];
  const nextCursor = hasMore && last ? encodeLeadExportCursor(last.createdAt, last.id) : null;

  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Count", String(items.length));
  if (nextCursor) res.setHeader("X-Next-Cursor", nextCursor);

  if ((query.format ?? "json") === "csv") {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    return res.status(200).send(toCsv(items));
  }
  return res.status(200).json({ items, nextCursor, count: items.length });
});

router.get("/export", exportRateLimiter, requireExportKey, validate(leadsExportRequestSchema), exportLeads);

router.all("/export", (_req, res) => {
  res.setHeader("Allow", "GET");
  return res.status(405).json({ ok: false, error: "Method not allowed" });
});

export default router;
