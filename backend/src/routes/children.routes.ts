// src/routes/children.routes.ts
// Thin controller — вся бизнес-логика в ChildService
import { Router } from "express";
import { checkRole } from "../middleware/checkRole";
import { logAction } from "../middleware/actionLogger";
import { validate } from "../middleware/validate";
import {
  createChildSchema,
  updateChildSchema,
  changeChildGroupSchema,
  createAbsenceSchema,
  updateAbsenceSchema,
  childListQuerySchema,
  attachStudentDocumentSchema,
  updateStudentDocumentSchema,
} from "../schemas/child.schema";
import { StudentDocumentCategory } from "@prisma/client";
import { prisma } from "../prisma";
import { ChildService } from "../services/ChildService";

const router = Router();

// Вспомогательные функции для проверки прав классного руководителя
async function getTeacherClassGroupIds(employeeId?: number): Promise<number[]> {
  if (!employeeId) return [];
  const groups = await prisma.group.findMany({
    where: { teacherId: employeeId },
    select: { id: true },
  });
  return groups.map((g) => g.id);
}

async function verifyTeacherCanAccessChild(employeeId: number, childId: number): Promise<boolean> {
  const teacherGroupIds = await getTeacherClassGroupIds(employeeId);
  if (teacherGroupIds.length === 0) return false;
  const child = await prisma.child.findUnique({
    where: { id: childId },
    select: { groupId: true },
  });
  if (!child) return false;
  return teacherGroupIds.includes(child.groupId);
}

// ======== Child CRUD ========

// GET /api/children — список с фильтрами, поиском, пагинацией
router.get(
  "/",
  checkRole(["DEPUTY", "ADMIN", "TEACHER", "ACCOUNTANT"]),
  validate(childListQuerySchema),
  async (req, res) => {
    const { page, pageSize, sortBy, sortOrder, status, groupId, search, gender } = req.query as Record<string, string | undefined>;
    
    let targetGroupId = groupId ? Number(groupId) : undefined;
    let targetGroupIds: number[] | undefined = undefined;

    // Ограничение для учителя: только классные руководители и только свой класс
    if (req.user?.role === "TEACHER") {
      const teacherGroupIds = await getTeacherClassGroupIds(req.user.employeeId);
      if (teacherGroupIds.length === 0) {
        return res.status(403).json({
          message: "Доступ к разделу учеников открыт только для классных руководителей",
        });
      }
      if (targetGroupId) {
        if (!teacherGroupIds.includes(targetGroupId)) {
          return res.status(403).json({
            message: "У вас нет доступа к ученикам другого класса",
          });
        }
      } else {
        targetGroupIds = teacherGroupIds;
      }
    }

    const result = await ChildService.findMany({
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      sortBy,
      sortOrder: sortOrder as 'asc' | 'desc' | undefined,
      status,
      groupId: targetGroupId,
      groupIds: targetGroupIds,
      search,
      gender,
    });
    return res.json(result);
  }
);

// GET /api/children/:id — детальный профиль ребёнка
router.get(
  "/:id",
  checkRole(["DEPUTY", "ADMIN", "TEACHER", "ACCOUNTANT"]),
  async (req, res) => {
    const childId = Number(req.params.id);
    if (req.user?.role === "TEACHER") {
      const hasAccess = await verifyTeacherCanAccessChild(req.user.employeeId, childId);
      if (!hasAccess) {
        return res.status(403).json({
          message: "У вас нет доступа к данным учеников другого класса",
        });
      }
    }
    const child = await ChildService.findById(childId);
    return res.json(child);
  }
);

// POST /api/children — создать ребёнка
router.post(
  "/",
  checkRole(["DEPUTY", "ADMIN"]),
  validate(createChildSchema),
  logAction("CREATE_CHILD", (req) => ({ body: req.body })),
  async (req, res) => {
    const child = await ChildService.create(req.body);
    return res.status(201).json(child);
  }
);

// PUT /api/children/:id — обновить ребёнка
router.put(
  "/:id",
  checkRole(["DEPUTY", "ADMIN"]),
  validate(updateChildSchema),
  logAction("UPDATE_CHILD", (req) => ({ id: req.params.id, body: req.body })),
  async (req, res) => {
    const child = await ChildService.update(Number(req.params.id), req.body);
    return res.json(child);
  }
);

// PATCH /api/children/:id/group — быстрый перевод ученика в другой класс (двусторонняя синхронизация с Классами)
router.patch(
  "/:id/group",
  checkRole(["DEPUTY", "ADMIN"]),
  validate(changeChildGroupSchema),
  logAction("CHANGE_CHILD_GROUP", (req) => ({ id: req.params.id, groupId: req.body.groupId })),
  async (req, res) => {
    const child = await ChildService.changeGroup(Number(req.params.id), Number(req.body.groupId));
    return res.json(child);
  }
);

// PUT /api/children/:id/archive — архивировать (soft-delete)
router.put(
  "/:id/archive",
  checkRole(["DEPUTY", "ADMIN"]),
  logAction("ARCHIVE_CHILD", (req) => ({ id: req.params.id })),
  async (req, res) => {
    await ChildService.archive(Number(req.params.id));
    return res.status(204).send();
  }
);

// PUT /api/children/:id/unarchive — восстановить из архива в активные
router.put(
  "/:id/unarchive",
  checkRole(["DEPUTY", "ADMIN"]),
  logAction("UNARCHIVE_CHILD", (req) => ({ id: req.params.id })),
  async (req, res) => {
    await ChildService.unarchive(Number(req.params.id));
    return res.status(204).send();
  }
);

// DELETE /api/children/:id — полное удаление (только админ)
router.delete(
  "/:id",
  checkRole(["ADMIN"]),
  logAction("DELETE_CHILD", (req) => ({ id: req.params.id })),
  async (req, res) => {
    await ChildService.delete(Number(req.params.id));
    return res.status(204).send();
  }
);

// ======== TemporaryAbsence CRUD ========

// GET /api/children/:id/absences
router.get(
  "/:id/absences",
  checkRole(["DEPUTY", "ADMIN", "TEACHER"]),
  async (req, res) => {
    const childId = Number(req.params.id);
    if (req.user?.role === "TEACHER") {
      const hasAccess = await verifyTeacherCanAccessChild(req.user.employeeId, childId);
      if (!hasAccess) {
        return res.status(403).json({
          message: "У вас нет доступа к данным учеников другого класса",
        });
      }
    }
    const absences = await ChildService.getAbsences(childId);
    return res.json(absences);
  }
);

// POST /api/children/:id/absences
router.post(
  "/:id/absences",
  checkRole(["DEPUTY", "ADMIN"]),
  validate(createAbsenceSchema),
  async (req, res) => {
    const absence = await ChildService.addAbsence(Number(req.params.id), req.body);
    return res.status(201).json(absence);
  }
);

// PUT /api/children/absences/:absenceId
router.put(
  "/absences/:absenceId",
  checkRole(["DEPUTY", "ADMIN"]),
  validate(updateAbsenceSchema),
  async (req, res) => {
    const absence = await ChildService.updateAbsence(Number(req.params.absenceId), req.body);
    return res.json(absence);
  }
);

// DELETE /api/children/absences/:absenceId
router.delete(
  "/absences/:absenceId",
  checkRole(["ADMIN"]),
  async (req, res) => {
    await ChildService.deleteAbsence(Number(req.params.absenceId));
    return res.status(204).send();
  }
);

// ======== Student Documents ========

// GET /api/children/:id/documents — получить документы ученика
router.get(
  "/:id/documents",
  checkRole(["DEPUTY", "ADMIN", "TEACHER", "ACCOUNTANT"]),
  async (req, res) => {
    const childId = Number(req.params.id);
    if (req.user?.role === "TEACHER") {
      const hasAccess = await verifyTeacherCanAccessChild(req.user.employeeId, childId);
      if (!hasAccess) {
        return res.status(403).json({
          message: "У вас нет доступа к документам учеников другого класса",
        });
      }
    }
    const { category, search } = req.query as { category?: StudentDocumentCategory; search?: string };
    const documents = await ChildService.getChildDocuments(childId, { category, search });
    return res.json(documents);
  }
);

// POST /api/children/:id/documents — прикрепить документ к ученику
router.post(
  "/:id/documents",
  checkRole(["DEPUTY", "ADMIN", "TEACHER"]),
  validate(attachStudentDocumentSchema),
  logAction("ATTACH_CHILD_DOCUMENT", (req) => ({ id: req.params.id, name: req.body.name, category: req.body.category })),
  async (req, res) => {
    const childId = Number(req.params.id);
    if (req.user?.role === "TEACHER") {
      const hasAccess = await verifyTeacherCanAccessChild(req.user.employeeId, childId);
      if (!hasAccess) {
        return res.status(403).json({
          message: "У вас нет прав прикреплять документы к ученикам другого класса",
        });
      }
    }
    const document = await ChildService.attachDocument(childId, req.body);
    return res.status(201).json(document);
  }
);

// PUT /api/children/:id/documents/:docId — обновить метаданные документа
router.put(
  "/:id/documents/:docId",
  checkRole(["DEPUTY", "ADMIN", "TEACHER"]),
  validate(updateStudentDocumentSchema),
  logAction("UPDATE_CHILD_DOCUMENT", (req) => ({ id: req.params.id, docId: req.params.docId })),
  async (req, res) => {
    const childId = Number(req.params.id);
    if (req.user?.role === "TEACHER") {
      const hasAccess = await verifyTeacherCanAccessChild(req.user.employeeId, childId);
      if (!hasAccess) {
        return res.status(403).json({
          message: "У вас нет прав редактировать документы учеников другого класса",
        });
      }
    }
    const document = await ChildService.updateDocument(childId, Number(req.params.docId), req.body);
    return res.json(document);
  }
);

// DELETE /api/children/:id/documents/:docId — удалить документ
router.delete(
  "/:id/documents/:docId",
  checkRole(["DEPUTY", "ADMIN", "TEACHER"]),
  logAction("DELETE_CHILD_DOCUMENT", (req) => ({ id: req.params.id, docId: req.params.docId })),
  async (req, res) => {
    const childId = Number(req.params.id);
    if (req.user?.role === "TEACHER") {
      const hasAccess = await verifyTeacherCanAccessChild(req.user.employeeId, childId);
      if (!hasAccess) {
        return res.status(403).json({
          message: "У вас нет прав удалять документы учеников другого класса",
        });
      }
    }
    await ChildService.deleteDocument(childId, Number(req.params.docId));
    return res.status(204).send();
  }
);

export default router;
