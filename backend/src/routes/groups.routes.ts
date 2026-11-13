// src/routes/groups.routes.ts
import { Router } from "express";
import { prisma } from "../prisma";
import { checkRole } from "../middleware/checkRole";
import { ScheduleImportExportService } from "../services/ScheduleImportExportService";

const router = Router();

// GET /api/groups
router.get("/", checkRole(["DEPUTY", "ADMIN", "TEACHER", "ACCOUNTANT"]), async (req, res) => {
  try {
    await ScheduleImportExportService.consolidateGroups();
  } catch (err) {
    console.warn("Group consolidation warning:", err);
  }

  const groups = await prisma.group.findMany({
    include: {
      _count: {
        select: {
          children: {
            where: { status: "ACTIVE" },
          },
        },
      },
      teacher: {
        select: { id: true, firstName: true, lastName: true }
      },
      children: {
        where: { status: "ACTIVE" },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          middleName: true,
          birthDate: true,
          gender: true,
          status: true,
          groupId: true,
        },
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }]
      }
    },
    orderBy: [{ grade: 'asc' }, { name: 'asc' }]
  });
  
  // Сортировка по номеру класса (1-А, 1-Б, 2-А, ... 11-А)
  groups.sort((a, b) => {
    const numA = a.grade !== null && a.grade > 0 ? a.grade : parseInt(a.name.match(/\d+/)?.[0] || "99", 10);
    const numB = b.grade !== null && b.grade > 0 ? b.grade : parseInt(b.name.match(/\d+/)?.[0] || "99", 10);
    if (numA !== numB) {
      return numA - numB;
    }
    return a.name.localeCompare(b.name, "ru", { numeric: true });
  });
  
  return res.json(groups);
});

// POST /api/groups - создать класс
router.post("/", checkRole(["ADMIN", "DEPUTY"]), async (req, res) => {
  const { name, grade, academicYear, teacherId, capacity, description } = req.body;
  
  if (!name) {
    return res.status(400).json({ error: "Название обязательно" });
  }
  
  const group = await prisma.group.create({
    data: { 
      name,
      grade: grade !== undefined && grade !== null && grade !== '' ? Number(grade) : null,
      academicYear: academicYear ?? null,
      teacherId: teacherId ? Number(teacherId) : null,
      capacity: capacity ? Number(capacity) : 30,
      description: description ?? null
    },
    include: {
      teacher: {
        select: { id: true, firstName: true, lastName: true }
      }
    }
  });
  
  return res.status(201).json(group);
});

// PUT /api/groups/:id - обновить класс
router.put("/:id", checkRole(["ADMIN", "DEPUTY"]), async (req, res) => {
  const { id } = req.params;
  const { name, grade, academicYear, teacherId, capacity, description } = req.body;
  
  const group = await prisma.group.update({
    where: { id: Number(id) },
    data: { 
      ...(name !== undefined && { name }),
      ...(grade !== undefined && { grade: grade !== null && grade !== '' ? Number(grade) : null }),
      ...(academicYear !== undefined && { academicYear: academicYear ?? null }),
      ...(teacherId !== undefined && { teacherId: teacherId ? Number(teacherId) : null }),
      ...(capacity !== undefined && { capacity: Number(capacity) }),
      ...(description !== undefined && { description: description ?? null })
    },
    include: {
      teacher: {
        select: { id: true, firstName: true, lastName: true }
      }
    }
  });
  
  return res.json(group);
});

// DELETE /api/groups/:id - удалить класс
router.delete("/:id", checkRole(["ADMIN", "DEPUTY", "DIRECTOR"]), async (req, res, next) => {
  try {
    const groupId = Number(req.params.id);
    if (!groupId || isNaN(groupId)) {
      return res.status(400).json({ error: "Некорректный ID класса" });
    }

    const force = req.query.force === "true";
    const result = await ScheduleImportExportService.deleteGroup(groupId, { force });

    return res.json({
      success: true,
      message: `Класс «${result.groupName}» успешно удалён${
        result.movedChildrenCount > 0
          ? ` (переведено ${result.movedChildrenCount} учеников в ${result.targetGroupName})`
          : ""
      }`,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
