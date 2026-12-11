// src/routes/public-leads-export.routes.test.ts
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import http from "http";
import type { AddressInfo } from "net";
import app from "../app";
import { prisma } from "../prisma";
import { installLeadMocks } from "../test/prismaLeadMocks";
import { LEAD_EXPORT_FIELDS } from "./public-leads.routes";

const KEY = "export-key-0123456789abcdef";

const FORBIDDEN = [
  "parentName",
  "childName",
  "phone",
  "ip",
  "userAgent",
  "pageUrl",
  "quizScore",
  "quizMax",
  "quizTier",
  "assignee",
  "assigneeId",
  "externalId",
  "contactMethod",
  "grade",
  "meetingAt",
  "activities",
];

function leadRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    createdAt: new Date("2026-01-15T10:00:00.000Z"),
    updatedAt: new Date("2026-01-16T12:00:00.000Z"),
    source: "Hero Screen",
    channel: "WEBSITE",
    utmSource: "google",
    utmMedium: "cpc",
    utmCampaign: "spring",
    utmContent: "ad",
    utmTerm: "school",
    referrer: "https://example.com/a?b=1",
    status: "NEW",
    lostReason: null,
    repeatCount: 2,
    parentName: "Secret Parent",
    childName: "Secret Child",
    phone: "+998901112233",
    ip: "203.0.113.10",
    userAgent: "Mozilla/Secret",
    pageUrl: "https://mezon.uz/apply?utm=secret",
    quizScore: 9,
    quizMax: 10,
    quizTier: "high",
    assigneeId: 4,
    assignee: { id: 4, firstName: "Hidden", lastName: "Person" },
    externalId: "ext-should-not-leak",
    contactMethod: "call",
    grade: 3,
    meetingAt: new Date("2026-02-01T09:00:00.000Z"),
    activities: [{ text: "secret note" }],
    ...overrides,
  };
}

let server: http.Server;
let base: string;

function listen(application: typeof app): Promise<http.Server> {
  return new Promise((resolve) => {
    const instance = application.listen(0, "127.0.0.1", () => resolve(instance));
  });
}

function request(method: string, path: string, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; body: string; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
    const req = http.request(base + path, { method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        resolve({
          status: res.statusCode ?? 0,
          body: Buffer.concat(chunks).toString("utf8"),
          headers: res.headers,
        });
      });
    });
    req.on("error", reject);
    req.end();
  });
}

function jsonBody(body: string) {
  return JSON.parse(body) as Record<string, unknown>;
}

describe("GET /api/public/leads/export", () => {
  let db: ReturnType<typeof installLeadMocks>;

  beforeAll(async () => {
    server = await listen(app);
    const { port } = server.address() as AddressInfo;
    base = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });

  beforeEach(() => {
    vi.stubEnv("LEADS_EXPORT_API_KEY", KEY);
    vi.stubEnv("NODE_ENV", "test");
    db = installLeadMocks();
    db.lead.findMany.mockResolvedValue([]);
  });

  it("без ключа — 401 и без чтения заявок", async () => {
    const res = await request("GET", "/api/public/leads/export");
    expect(res.status).toBe(401);
    expect(jsonBody(res.body)).toEqual({ ok: false, error: "Unauthorized" });
    expect(db.lead.findMany).not.toHaveBeenCalled();
  });

  it("с неверным ключом другой длины — 401, а не ошибка сравнения", async () => {
    const res = await request("GET", "/api/public/leads/export", { "X-Leads-Export-Key": "x" });
    expect(res.status).toBe(401);
    expect(jsonBody(res.body)).toEqual({ ok: false, error: "Unauthorized" });
    expect(db.lead.findMany).not.toHaveBeenCalled();
  });

  it("ключ приёма заявок не открывает выгрузку", async () => {
    vi.stubEnv("LEAD_INTAKE_API_KEY", KEY);
    const res = await request("GET", "/api/public/leads/export", { "X-Lead-Intake-Key": KEY });
    expect(res.status).toBe(401);
    expect(db.lead.findMany).not.toHaveBeenCalled();
  });

  it("если ключ выгрузки не задан — 503, даже с заголовком", async () => {
    vi.stubEnv("LEADS_EXPORT_API_KEY", "");
    const res = await request("GET", "/api/public/leads/export", { "X-Leads-Export-Key": KEY });
    expect(res.status).toBe(503);
    expect(jsonBody(res.body)).toEqual({ ok: false, error: "Lead export is not configured" });
    expect(db.lead.findMany).not.toHaveBeenCalled();
  });

  it("пробельный ключ в окружении тоже выключает выгрузку", async () => {
    vi.stubEnv("LEADS_EXPORT_API_KEY", "   ");
    const res = await request("GET", "/api/public/leads/export", { "X-Leads-Export-Key": "   " });
    expect(res.status).toBe(503);
    expect(db.lead.findMany).not.toHaveBeenCalled();
  });

  it("верный ключ возвращает только разрешённые поля и ничего не записывает", async () => {
    db.lead.findMany.mockResolvedValue([leadRow()]);
    const res = await request("GET", "/api/public/leads/export", {
      "X-Leads-Export-Key": KEY,
      Authorization: "Bearer not-a-jwt",
    });
    expect(res.status).toBe(200);
    const body = jsonBody(res.body);
    expect(Object.keys(body).sort()).toEqual(["count", "items", "nextCursor"]);
    expect(body.count).toBe(1);
    expect(body.nextCursor).toBeNull();
    const item = (body.items as Record<string, unknown>[])[0];
    expect(Object.keys(item).sort()).toEqual([...LEAD_EXPORT_FIELDS].sort());
    expect(item).toMatchObject({
      id: 1,
      createdAt: "2026-01-15T10:00:00.000Z",
      updatedAt: "2026-01-16T12:00:00.000Z",
      source: "Hero Screen",
      channel: "WEBSITE",
      utmSource: "google",
      status: "NEW",
      lostReason: null,
      repeatCount: 2,
      referrer: "https://example.com/a?b=1",
    });
    for (const field of FORBIDDEN) expect(item).not.toHaveProperty(field);
    expect(res.body).not.toContain("Secret Parent");
    expect(res.body).not.toContain("+998901112233");
    expect(res.body).not.toContain("203.0.113.10");
    expect(res.body).not.toContain("utm=secret");

    const args = db.lead.findMany.mock.calls[0][0];
    expect(args.select).toEqual(Object.fromEntries(LEAD_EXPORT_FIELDS.map((field) => [field, true])));
    expect(args.include).toBeUndefined();
    expect(args.orderBy).toEqual([{ createdAt: "asc" }, { id: "asc" }]);
    expect(args.take).toBe(1001);
    expect(args.where).toEqual({ channel: "WEBSITE" });
    expect(db.lead.create).not.toHaveBeenCalled();
    expect(db.lead.update).not.toHaveBeenCalled();
    expect(db.lead.updateMany).not.toHaveBeenCalled();
    expect(db.lead.delete).not.toHaveBeenCalled();
    expect(db.lead.deleteMany).not.toHaveBeenCalled();
    expect(db.lead.createMany).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it("фильтрует период, статус, канал, updatedSince, limit и offset", async () => {
    await request(
      "GET",
      "/api/public/leads/export?from=2026-01-01&to=2026-01-31&status=enrolled&channel=manual&updatedSince=2026-01-15T00:00:00.000Z&limit=10&offset=5",
      { "X-Leads-Export-Key": KEY }
    );
    expect(db.lead.findMany).toHaveBeenCalledWith({
      where: {
        channel: "MANUAL",
        status: "ENROLLED",
        createdAt: {
          gte: new Date("2026-01-01T00:00:00.000Z"),
          lt: new Date("2026-02-01T00:00:00.000Z"),
        },
        updatedAt: { gte: new Date("2026-01-15T00:00:00.000Z") },
      },
      select: expect.any(Object),
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: 11,
      skip: 5,
    });
  });

  it("to с временем включает этот момент и не растягивается на весь день", async () => {
    await request("GET", "/api/public/leads/export?from=2026-03-01T08:00:00.000Z&to=2026-03-31T15:04:05.000Z", {
      "X-Leads-Export-Key": KEY,
    });
    expect(db.lead.findMany.mock.calls[0][0].where.createdAt).toEqual({
      gte: new Date("2026-03-01T08:00:00.000Z"),
      lte: new Date("2026-03-31T15:04:05.000Z"),
    });
  });

  it("channel=all не сужает канал, по умолчанию остаётся WEBSITE", async () => {
    await request("GET", "/api/public/leads/export?channel=all", { "X-Leads-Export-Key": KEY });
    expect(db.lead.findMany.mock.calls[0][0].where).toEqual({});
  });

  it("cursor задаёт следующую страницу и перекрывает offset", async () => {
    const first = leadRow({ id: 5, createdAt: new Date("2026-04-01T00:00:00.000Z") });
    const second = leadRow({ id: 8, createdAt: new Date("2026-04-01T00:00:00.000Z") });
    db.lead.findMany.mockResolvedValueOnce([first, second]);
    const page = await request("GET", "/api/public/leads/export?limit=1&offset=20", { "X-Leads-Export-Key": KEY });
    const body = jsonBody(page.body);
    expect(body.count).toBe(1);
    expect((body.items as { id: number }[])[0].id).toBe(5);
    expect(typeof body.nextCursor).toBe("string");
    expect(page.headers["x-next-cursor"]).toBe(body.nextCursor);

    db.lead.findMany.mockResolvedValueOnce([second]);
    const next = await request(
      "GET",
      `/api/public/leads/export?limit=1&offset=20&cursor=${encodeURIComponent(String(body.nextCursor))}`,
      { "X-Leads-Export-Key": KEY }
    );
    expect(jsonBody(next.body)).toMatchObject({ count: 1, nextCursor: null });
    expect(db.lead.findMany.mock.calls[1][0].skip).toBeUndefined();
    expect(db.lead.findMany.mock.calls[1][0].where).toEqual({
      AND: [
        { channel: "WEBSITE" },
        {
          OR: [
            { createdAt: { gt: new Date("2026-04-01T00:00:00.000Z") } },
            { createdAt: new Date("2026-04-01T00:00:00.000Z"), id: { gt: 5 } },
          ],
        },
      ],
    });
  });

  it("битый cursor — 400 без запроса в базу", async () => {
    const res = await request("GET", "/api/public/leads/export?cursor=not-a-cursor", { "X-Leads-Export-Key": KEY });
    expect(res.status).toBe(400);
    expect(jsonBody(res.body).error).toBe("Invalid cursor");
    expect(db.lead.findMany).not.toHaveBeenCalled();
  });

  it("неизвестный статус и слишком большой limit — 400", async () => {
    const status = await request("GET", "/api/public/leads/export?status=ARCHIVED", { "X-Leads-Export-Key": KEY });
    const limit = await request("GET", "/api/public/leads/export?limit=5001", { "X-Leads-Export-Key": KEY });
    const date = await request("GET", "/api/public/leads/export?to=2026-02-31", { "X-Leads-Export-Key": KEY });
    expect(status.status).toBe(400);
    expect(limit.status).toBe(400);
    expect(date.status).toBe(400);
    expect(db.lead.findMany).not.toHaveBeenCalled();
  });

  it("format=csv отдаёт строку заголовков и экранирует значения", async () => {
    db.lead.findMany.mockResolvedValue([
      leadRow({ source: 'Hero, "Screen"', referrer: "https://example.com/a?q=1", lostReason: null }),
    ]);
    const res = await request("GET", "/api/public/leads/export?format=csv", { "X-Leads-Export-Key": KEY });
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.headers["x-count"]).toBe("1");
    const [header, row] = res.body.trim().split(/\r?\n/);
    expect(header).toBe(LEAD_EXPORT_FIELDS.join(","));
    expect(row).toContain('"Hero, ""Screen"""');
    expect(res.body).not.toContain("Secret Parent");
    expect(res.body).not.toContain("+998901112233");
  });

  it("пустая выборка csv всё равно содержит заголовок", async () => {
    const res = await request("GET", "/api/public/leads/export?format=CSV", { "X-Leads-Export-Key": KEY });
    expect(res.status).toBe(200);
    expect(res.body).toBe(`${LEAD_EXPORT_FIELDS.join(",")}\r\n`);
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])("%s /export — 405", async (method) => {
    const res = await request(method, "/api/public/leads/export", { "X-Leads-Export-Key": KEY });
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe("GET");
    expect(db.lead.findMany).not.toHaveBeenCalled();
  });

  it("приём заявок остаётся на своём ключе", async () => {
    vi.stubEnv("LEAD_INTAKE_API_KEY", "intake-secret");
    const res = await request("POST", "/api/public/leads", { "X-Leads-Export-Key": KEY });
    expect(res.status).toBe(401);
    expect(jsonBody(res.body)).toEqual({ ok: false, error: "Unauthorized" });
    expect(db.lead.create).not.toHaveBeenCalled();
  });

  it("JWT на /api/leads не ослаблен", async () => {
    const listed = await request("GET", "/api/leads");
    const created = await request("POST", "/api/leads");
    expect(listed.status).toBe(401);
    expect(jsonBody(listed.body)).toEqual({ message: "Unauthorized" });
    expect(created.status).toBe(401);
    expect(jsonBody(created.body)).toEqual({ message: "Unauthorized" });
  });

  it("ограничивает частоту тем же лимитером", async () => {
    vi.stubEnv("NODE_ENV", "development");
    try {
      let lastStatus = 0;
      for (let i = 0; i < 31; i += 1) {
        const res = await request("GET", "/api/public/leads/export");
        lastStatus = res.status;
      }
      expect(lastStatus).toBe(429);
      expect(db.lead.findMany).not.toHaveBeenCalled();
    } finally {
      vi.stubEnv("NODE_ENV", "test");
    }
  });
});
