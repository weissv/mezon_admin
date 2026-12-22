// src/services/ApplicantIntakeService.ts
// Отклики со страницы «Работа у нас»: вакансии для сайта и приём анкет
import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import type { SiteResponseInput } from "../schemas/applicant.schema";
import { applicantEvents } from "./applicantEvents";
import { checkSiteFile } from "./applicantFiles";
import { MAX_APPLICANT_FILES } from "./ApplicantService";
import { OPEN_STAGES } from "./applicantRules";

const MERGE_DAYS = 60;

class ApplicantIntakeServiceClass {
  /** Только то, что можно показать всем: без заметок, ответственных и закрытых вакансий */
  publicVacancies() {
    return prisma.vacancy.findMany({
      where: { status: "OPEN", isPublic: true, isPrivate: false },
      select: { id: true, title: true, category: true, publicText: true, salaryText: true, scheduleText: true },
      orderBy: [{ category: "asc" }, { title: "asc" }],
    });
  }

  async respond(input: SiteResponseInput): Promise<{ id: number; duplicate: boolean }> {
    const known = await this.findByExternalId(input.externalId);
    if (known) return { id: known, duplicate: true };

    const file = input.file ? checkSiteFile(input.file.name, Buffer.from(input.file.data, "base64")) : null;
    // Вакансию могли закрыть, пока человек заполнял анкету: отклик всё равно принимаем
    const vacancy = input.vacancyId
      ? await prisma.vacancy.findFirst({ where: { id: input.vacancyId, isPublic: true, isPrivate: false }, select: { id: true, title: true } })
      : null;
    const text = [
      !vacancy && input.position ? `Хочет работать: ${input.position}` : null,
      input.message,
    ].filter(Boolean).join("\n") || null;
    const files = file ? { create: { name: file.name, mimeType: file.mimeType, size: file.data.length, data: new Uint8Array(file.data) } } : undefined;
    const payload = { externalId: input.externalId, ...(input.utm ? { utm: input.utm } : {}), ...(input.referrer ? { referrer: input.referrer } : {}) } as Prisma.InputJsonValue;

    // Человек откликнулся ещё раз, пока прошлая карточка в работе: дополняем её, а не заводим вторую
    const open = await prisma.applicant.findFirst({
      where: {
        OR: [{ phone: input.phone }, { phoneExtra: input.phone }],
        stage: { in: OPEN_STAGES },
        createdAt: { gte: new Date(Date.now() - MERGE_DAYS * 86_400_000) },
        // Второй отклик на другую вакансию — отдельная история. К закрытой вакансии с сайта не цепляем
        AND: [{ OR: [{ vacancyId: null }, { vacancy: { isPrivate: false } }] }, vacancy ? { OR: [{ vacancyId: vacancy.id }, { vacancyId: null }] } : {}],
      },
      select: { id: true, vacancyId: true, _count: { select: { files: true } } },
      orderBy: { createdAt: "desc" },
    });
    if (open) {
      await prisma.applicant.update({
        where: { id: open.id },
        data: {
          updatedAt: new Date(),
          ...(vacancy && !open.vacancyId ? { vacancyId: vacancy.id } : {}),
          ...(files && open._count.files < MAX_APPLICANT_FILES ? { files } : {}),
          activities: { create: { type: "COMMENT", via: "SYSTEM", text: ["Повторный отклик с сайта", text].filter(Boolean).join(". "), payload } },
        },
      });
      applicantEvents.emit("responded", { applicantId: open.id, repeated: true });
      return { id: open.id, duplicate: false };
    }

    try {
      const created = await prisma.applicant.create({
        data: {
          externalId: input.externalId,
          fullName: input.fullName,
          phone: input.phone,
          vacancyId: vacancy?.id ?? null,
          source: "Сайт",
          consentAt: new Date(),
          files,
          activities: {
            create: [
              { type: "CREATED", via: "SYSTEM", text: "Отклик с сайта", payload },
              ...(text ? [{ type: "COMMENT" as const, via: "SYSTEM" as const, text }] : []),
            ],
          },
        },
        select: { id: true },
      });
      applicantEvents.emit("responded", { applicantId: created.id, repeated: false });
      return { id: created.id, duplicate: false };
    } catch (error) {
      // Та же отправка пришла дважды одновременно
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const raced = await this.findByExternalId(input.externalId);
        if (raced) return { id: raced, duplicate: true };
      }
      throw error;
    }
  }

  private async findByExternalId(externalId: string): Promise<number | null> {
    const own = await prisma.applicant.findUnique({ where: { externalId }, select: { id: true } });
    if (own) return own.id;
    const merged = await prisma.applicantActivity.findFirst({ where: { type: "COMMENT", payload: { path: ["externalId"], equals: externalId } }, select: { applicantId: true } });
    return merged?.applicantId ?? null;
  }
}

export const ApplicantIntakeService = new ApplicantIntakeServiceClass();
