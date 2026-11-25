// src/routes/public-leads.routes.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { requireIntakeKey, safeEqual } from "./public-leads.routes";
import { publicLeadBodySchema } from "../schemas/lead.schema";
import { normalizePhone, formatPhone } from "../utils/phone";

function run(headers: Record<string, string>) {
  const req: any = { headers };
  const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
  const next = vi.fn();
  requireIntakeKey(req, res, next);
  return { res, next };
}

describe("Приём заявок с лендинга", () => {
  beforeEach(() => vi.stubEnv("LEAD_INTAKE_API_KEY", "secret-key-1234567890"));
  afterEach(() => vi.unstubAllEnvs());

  it("без ключа — 401", () => {
    const { res, next } = run({});
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("с неверным ключом — 401", () => {
    const { res, next } = run({ "x-lead-intake-key": "wrong" });
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("с верным ключом — пропускает", () => {
    const { next } = run({ "x-lead-intake-key": "secret-key-1234567890" });
    expect(next).toHaveBeenCalled();
  });

  it("если ключ не настроен на сервере — 503, а не открытый доступ", () => {
    vi.stubEnv("LEAD_INTAKE_API_KEY", "");
    const { res, next } = run({ "x-lead-intake-key": "" });
    expect(res.status).toHaveBeenCalledWith(503);
    expect(next).not.toHaveBeenCalled();
  });

  it("safeEqual сравнивает строки разной длины без исключений", () => {
    expect(safeEqual("a", "abc")).toBe(false);
    expect(safeEqual("abc", "abc")).toBe(true);
  });
});

describe("Валидация заявки", () => {
  const valid = { externalId: "abc-12345678", parentName: "Тимур", phone: "+998 (90) 123-45-67" };

  it("принимает минимальную заявку", () => {
    const parsed = publicLeadBodySchema.parse(valid);
    expect(parsed.phone).toBe("+998901234567");
    expect(parsed.source).toBe("Сайт");
  });

  it.each([
    [{ ...valid, phone: "12345" }, "телефон"],
    [{ ...valid, parentName: "Т" }, "имя"],
    [{ ...valid, externalId: "bad id!" }, "externalId"],
    [{ ...valid, grade: 15 }, "класс"],
    [{ ...valid, parentName: "x".repeat(101) }, "длинное имя"],
  ] as Array<[Record<string, unknown>, string]>)("отклоняет некорректные данные (%#: %s)", (input, _label) => {
    expect(publicLeadBodySchema.safeParse(input).success).toBe(false);
  });
});

describe("Телефоны", () => {
  it.each([
    ["+998 (90) 123-45-67", "+998901234567"],
    ["998901234567", "+998901234567"],
    ["90 123 45 67", "+998901234567"],
    ["+7 912 345 67 89", "+79123456789"],
    ["99890123", null],
    ["", null],
  ])("normalizePhone(%s) → %s", (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it("formatPhone", () => {
    expect(formatPhone("+998901234567")).toBe("+998 90 123-45-67");
    expect(formatPhone("+79123456789")).toBe("+79123456789");
  });
});
