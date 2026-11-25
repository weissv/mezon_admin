// src/test/prismaLeadMocks.ts
// Дополняет глобальный мок Prisma (src/test/setup.ts) моделями заявок и бота
import { vi } from "vitest";
import { prisma } from "../prisma";

const model = () => ({
  findUnique: vi.fn(),
  findFirst: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  createMany: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  delete: vi.fn(),
  deleteMany: vi.fn(),
  count: vi.fn(),
  groupBy: vi.fn(),
});

export function installLeadMocks() {
  const p = prisma as any;
  p.lead = model();
  p.leadActivity = model();
  p.telegramMessageRef = model();
  p.telegramLinkToken = model();
  p.maintenanceRequest = model();
  p.purchaseOrder = model();
  p.actionLog = model();
  p.user = { ...model(), ...(p.user ?? {}) };
  for (const key of Object.keys(model())) {
    if (!p.user[key]) p.user[key] = vi.fn();
    p.user[key].mockReset?.();
  }
  p.$transaction = vi.fn(async (ops: unknown) => (Array.isArray(ops) ? Promise.all(ops) : (ops as any)(p)));
  return p;
}
