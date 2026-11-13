// src/routes/employees.routes.ts
import { Router } from "express";
import { StudentDocumentCategory } from "@prisma/client";
import { prisma } from "../prisma";
import { checkRole } from "../middleware/checkRole";
import { validate } from "../middleware/validate";
import { EmployeeService } from "../services/EmployeeService";
import { createEmployeeSchema, updateEmployeeSchema } from "../schemas/employee.schema";
import { attachStudentDocumentSchema, updateStudentDocumentSchema } from "../schemas/child.schema";
const router = Router();

router.get("/", checkRole(["DEPUTY", "ADMIN"]), async (req, res) => {
  const { page, pageSize, sortBy, sortOrder, position, lastName, search, category } = req.query as any;
  const result = await EmployeeService.findMany({
    page: page ? Number(page) : undefined,
    pageSize: pageSize ? Number(pageSize) : undefined,
    sortBy,
    sortOrder,
    position,
    lastName,
    search,
    category,
  });
  return res.json(result);
});

// GET /api/employees/reminders - напоминания о медосмотрах и аттестации (ВАЖНО: до /:id)
router.get("/reminders", checkRole(["DEPUTY", "ADMIN"]), async (req, res) => {
  const { days = 30 } = req.query;
  const futureDate = new Date(Date.now() + Number(days) * 24 * 3600 * 1000);
  
  const [medicalCheckups, attestations] = await Promise.all([
    prisma.employee.findMany({
      where: {
        fireDate: null,
        medicalCheckupDate: { lte: futureDate },
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        position: true,
        medicalCheckupDate: true,
      },
      orderBy: { medicalCheckupDate: "asc" },
    }),
    prisma.employee.findMany({
      where: {
        fireDate: null,
        attestationDate: { lte: futureDate },
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        position: true,
        attestationDate: true,
      },
      orderBy: { attestationDate: "asc" },
    }),
  ]);
  
  return res.json({
    medicalCheckups: medicalCheckups.map((e: any) => ({
      ...e,
      daysUntil: Math.ceil((new Date(e.medicalCheckupDate!).getTime() - Date.now()) / (24 * 3600 * 1000)),
    })),
    attestations: attestations.map((e: any) => ({
      ...e,
      daysUntil: Math.ceil((new Date(e.attestationDate!).getTime() - Date.now()) / (24 * 3600 * 1000)),
    })),
  });
});

// GET /api/employees/:id - детальная карточка сотрудника со сканами и документами
router.get("/:id", checkRole(["DEPUTY", "ADMIN"]), async (req, res) => {
  const employee = await EmployeeService.findById(Number(req.params.id));
  return res.json(employee);
});

router.post("/", checkRole(["DEPUTY", "ADMIN"]), validate(createEmployeeSchema), async (req, res) => {
  const created = await EmployeeService.create(req.body);
  return res.status(201).json(created);
});

router.put("/:id", checkRole(["DEPUTY", "ADMIN"]), validate(updateEmployeeSchema), async (req, res) => {
  const updated = await EmployeeService.update(Number(req.params.id), req.body);
  return res.json(updated);
});

// PUT /api/employees/:id/archive - архивировать (soft-delete)
router.put("/:id/archive", checkRole(["DEPUTY", "ADMIN"]), async (req, res) => {
  await EmployeeService.archive(Number(req.params.id));
  return res.status(204).send();
});

// PUT /api/employees/:id/unarchive - восстановить из архива в активные
router.put("/:id/unarchive", checkRole(["DEPUTY", "ADMIN"]), async (req, res) => {
  await EmployeeService.unarchive(Number(req.params.id));
  return res.status(204).send();
});

// DELETE /api/employees/:id - удаление сотрудника
router.delete("/:id", checkRole(["ADMIN"]), async (req, res) => {
  const id = Number(req.params.id);
  if (Number.isNaN(id)) {
    return res.status(400).json({ message: "Invalid employee id" });
  }

  try {
    await EmployeeService.delete(id);
  } catch (error: any) {
    if (error?.code === "P2025") {
      return res.status(204).send();
    }
    throw error;
  }

  return res.status(204).send();
});

// ======== Employee Documents ========

router.get("/:id/documents", checkRole(["DEPUTY", "ADMIN"]), async (req, res) => {
  const { category, search } = req.query as { category?: StudentDocumentCategory; search?: string };
  const result = await EmployeeService.getEmployeeDocuments(Number(req.params.id), { category, search });
  return res.json(result);
});

router.post(
  "/:id/documents",
  checkRole(["DEPUTY", "ADMIN"]),
  validate(attachStudentDocumentSchema),
  async (req, res) => {
    const doc = await EmployeeService.attachDocument(Number(req.params.id), req.body);
    return res.status(201).json(doc);
  }
);

router.put(
  "/:id/documents/:docId",
  checkRole(["DEPUTY", "ADMIN"]),
  validate(updateStudentDocumentSchema),
  async (req, res) => {
    const doc = await EmployeeService.updateDocument(
      Number(req.params.id),
      Number(req.params.docId),
      req.body
    );
    return res.json(doc);
  }
);

router.delete("/:id/documents/:docId", checkRole(["DEPUTY", "ADMIN"]), async (req, res) => {
  await EmployeeService.deleteDocument(Number(req.params.id), Number(req.params.docId));
  return res.status(204).send();
});

export default router;
