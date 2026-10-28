// src/routes/schedule.routes.ts
import { Router } from "express";
import multer from "multer";
import { prisma } from "../prisma";
import { checkRole } from "../middleware/checkRole";
import { scheduleSolverService } from "../services/ScheduleSolverService";
import { ScheduleImportExportService } from "../services/ScheduleImportExportService";

const router = Router();
const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

// =====================
// ПРЕДМЕТЫ (Subjects)
// =====================

// GET /api/schedule/subjects
router.get("/subjects", checkRole(["DIRECTOR", "DEPUTY", "ADMIN", "TEACHER"]), async (_req, res) => {
  const subjects = await prisma.subject.findMany({
    orderBy: { name: "asc" },
  });
  return res.json(subjects);
});

// POST /api/schedule/subjects
router.post("/subjects", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (req, res) => {
  const { name, shortName, color } = req.body;
  if (!name) {
    return res.status(400).json({ error: "Название предмета обязательно" });
  }
  const subject = await prisma.subject.create({
    data: { name, shortName, color },
  });
  return res.status(201).json(subject);
});

// PUT /api/schedule/subjects/:id
router.put("/subjects/:id", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (req, res) => {
  const { id } = req.params;
  const { name, shortName, color } = req.body;
  const subject = await prisma.subject.update({
    where: { id: Number(id) },
    data: { name, shortName, color },
  });
  return res.json(subject);
});

// DELETE /api/schedule/subjects/:id
router.delete("/subjects/:id", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (req, res) => {
  const { id } = req.params;
  
  // Проверяем использование в расписании
  const slotsCount = await prisma.scheduleSlot.count({
    where: { subjectId: Number(id) },
  });
  if (slotsCount > 0) {
    return res.status(400).json({
      error: `Предмет используется в ${slotsCount} слотах расписания. Сначала удалите их.`,
    });
  }
  
  await prisma.subject.delete({ where: { id: Number(id) } });
  return res.status(204).send();
});

// POST /api/schedule/consolidate-subjects
// Объединяет дубликаты предметов, назначает Баходура Эшонова на Логику Б, раздает концептуальные цвета и чистит неиспользуемые
router.post("/consolidate-subjects", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (_req, res) => {
  try {
    const result = await ScheduleImportExportService.consolidateSubjects();
    return res.json({
      success: true,
      message: "Предметы успешно приведены в порядок",
      result,
    });
  } catch (error: any) {
    console.error("Consolidate subjects error:", error);
    return res.status(500).json({ error: error.message || "Ошибка при объединении предметов" });
  }
});

// =====================
// КАБИНЕТЫ (Rooms)
// =====================

// GET /api/schedule/rooms
router.get("/rooms", checkRole(["DIRECTOR", "DEPUTY", "ADMIN", "TEACHER"]), async (_req, res) => {
  const rooms = await prisma.room.findMany({
    orderBy: { name: "asc" },
  });
  return res.json(rooms);
});

// POST /api/schedule/rooms
router.post("/rooms", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (req, res) => {
  const { name, capacity } = req.body;
  if (!name) {
    return res.status(400).json({ error: "Название кабинета обязательно" });
  }
  const room = await prisma.room.create({
    data: { name, capacity: capacity ? Number(capacity) : null },
  });
  return res.status(201).json(room);
});

// PUT /api/schedule/rooms/:id
router.put("/rooms/:id", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (req, res) => {
  const { id } = req.params;
  const { name, capacity } = req.body;
  const room = await prisma.room.update({
    where: { id: Number(id) },
    data: { name, capacity: capacity !== undefined ? Number(capacity) : undefined },
  });
  return res.json(room);
});

// DELETE /api/schedule/rooms/:id
router.delete("/rooms/:id", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (req, res) => {
  const { id } = req.params;
  await prisma.room.delete({ where: { id: Number(id) } });
  return res.status(204).send();
});

// =====================
// ВРЕМЕННЫЕ СЛОТЫ (TimeSlots)
// =====================

// GET /api/schedule/timeslots
router.get("/timeslots", checkRole(["DIRECTOR", "DEPUTY", "ADMIN", "TEACHER"]), async (_req, res) => {
  const slots = await prisma.timeSlot.findMany({
    orderBy: { number: "asc" },
  });
  return res.json(slots);
});

// POST /api/schedule/timeslots
router.post("/timeslots", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (req, res) => {
  const { number, startTime, endTime } = req.body;
  if (!number || !startTime || !endTime) {
    return res.status(400).json({ error: "Номер урока, время начала и окончания обязательны" });
  }
  const slot = await prisma.timeSlot.create({
    data: { number: Number(number), startTime, endTime },
  });
  return res.status(201).json(slot);
});

// PUT /api/schedule/timeslots/:id
router.put("/timeslots/:id", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (req, res) => {
  const { id } = req.params;
  const { number, startTime, endTime } = req.body;
  const slot = await prisma.timeSlot.update({
    where: { id: Number(id) },
    data: {
      ...(number !== undefined && { number: Number(number) }),
      ...(startTime && { startTime }),
      ...(endTime && { endTime }),
    },
  });
  return res.json(slot);
});

// DELETE /api/schedule/timeslots/:id
router.delete("/timeslots/:id", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (req, res) => {
  const { id } = req.params;
  await prisma.timeSlot.delete({ where: { id: Number(id) } });
  return res.status(204).send();
});

// =====================
// ПРИВЯЗКА УЧИТЕЛЬ-ПРЕДМЕТ (TeacherSubjects)
// =====================

// GET /api/schedule/teacher-subjects
router.get("/teacher-subjects", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (_req, res) => {
  const links = await prisma.teacherSubject.findMany({
    orderBy: { employeeId: "asc" },
  });
  return res.json(links);
});

// GET /api/schedule/teacher-subjects/:employeeId
router.get("/teacher-subjects/:employeeId", checkRole(["DIRECTOR", "DEPUTY", "ADMIN", "TEACHER"]), async (req, res) => {
  const { employeeId } = req.params;
  const links = await prisma.teacherSubject.findMany({
    where: { employeeId: Number(employeeId) },
  });
  return res.json(links);
});

// POST /api/schedule/teacher-subjects
router.post("/teacher-subjects", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (req, res) => {
  const { employeeId, subjectId, isPrimary } = req.body;
  if (!employeeId || !subjectId) {
    return res.status(400).json({ error: "ID сотрудника и предмета обязательны" });
  }
  const link = await prisma.teacherSubject.create({
    data: {
      employeeId: Number(employeeId),
      subjectId: Number(subjectId),
      isPrimary: isPrimary || false,
    },
  });
  return res.status(201).json(link);
});

// DELETE /api/schedule/teacher-subjects/:id
router.delete("/teacher-subjects/:id", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (req, res) => {
  const { id } = req.params;
  await prisma.teacherSubject.delete({ where: { id: Number(id) } });
  return res.status(204).send();
});

// =====================
// СЛОТЫ РАСПИСАНИЯ (ScheduleSlots)
// =====================

// GET /api/schedule/slots - все слоты с фильтрами
router.get("/slots", checkRole(["DIRECTOR", "DEPUTY", "ADMIN", "TEACHER"]), async (req, res) => {
  const { groupId, teacherId, dayOfWeek } = req.query;

  const where: any = { isActive: true };
  if (groupId) where.groupId = Number(groupId);
  if (teacherId) where.teacherId = Number(teacherId);
  if (dayOfWeek) where.dayOfWeek = Number(dayOfWeek);

  const slots = await prisma.scheduleSlot.findMany({
    where,
    include: {
      timeSlot: true,
      subject: true,
      room: true,
    },
    orderBy: [{ dayOfWeek: "asc" }, { timeSlot: { number: "asc" } }],
  });
  return res.json(slots);
});

// GET /api/schedule/grid/:groupId - расписание для класса в виде сетки
router.get("/grid/:groupId", checkRole(["DIRECTOR", "DEPUTY", "ADMIN", "TEACHER"]), async (req, res) => {
  const { groupId } = req.params;

  const slots = await prisma.scheduleSlot.findMany({
    where: { groupId: Number(groupId), isActive: true, dayOfWeek: { lte: 5 } },
    include: {
      timeSlot: true,
      subject: true,
      room: true,
    },
    orderBy: [{ dayOfWeek: "asc" }, { timeSlot: { number: "asc" } }],
  });

  // Получаем информацию об учителях (только если teacherId задан)
  const teacherIds = [...new Set(slots.map((s) => s.teacherId).filter((id): id is number => typeof id === "number"))];
  const teachers = teacherIds.length > 0 ? await prisma.employee.findMany({
    where: { id: { in: teacherIds } },
    select: { id: true, firstName: true, lastName: true },
  }) : [];
  const teacherMap = Object.fromEntries(teachers.map((t) => [t.id, t]));

  // Формируем сетку: dayOfWeek (1..5 Пн-Пт) -> timeSlotNumber -> slot
  const grid: Record<number, Record<number, any>> = {};
  for (let day = 1; day <= 5; day++) {
    grid[day] = {};
  }

  for (const slot of slots) {
    if (!grid[slot.dayOfWeek]) continue;
    const teacher = slot.teacherId ? teacherMap[slot.teacherId] : null;
    grid[slot.dayOfWeek][slot.timeSlot.number] = {
      ...slot,
      teacherName: teacher ? `${teacher.lastName} ${teacher.firstName[0]}.` : "",
    };
  }

  return res.json(grid);
});

// GET /api/schedule/teachers - список всех учителей и сотрудников, назначенных на уроки/предметы
router.get("/teachers", checkRole(["DIRECTOR", "DEPUTY", "ADMIN", "TEACHER"]), async (req, res) => {
  try {
    // 1. Собираем ID всех сотрудников, которые назначены в расписании (ScheduleSlot)
    const slotTeachers = await prisma.scheduleSlot.findMany({
      where: { teacherId: { not: null } },
      select: { teacherId: true },
      distinct: ["teacherId"],
    });

    // 2. Собираем ID всех сотрудников, привязанных к предметам (TeacherSubject)
    const subjectTeachers = await prisma.teacherSubject.findMany({
      select: { employeeId: true },
      distinct: ["employeeId"],
    });

    // 3. Собираем ID всех сотрудников, назначенных классными руководителями (Group)
    const groupTeachers = await prisma.group.findMany({
      where: { teacherId: { not: null } },
      select: { teacherId: true },
      distinct: ["teacherId"],
    });

    const assignedIds = [
      ...new Set([
        ...slotTeachers.map((s) => s.teacherId!).filter(Boolean),
        ...subjectTeachers.map((s) => s.employeeId).filter(Boolean),
        ...groupTeachers.map((g) => g.teacherId!).filter(Boolean),
      ]),
    ];

    // 4. Запрашиваем всех сотрудников:
    // - учителей по должности или роли TEACHER
    // - ПЛЮС всех сотрудников, назначенных учителями в расписании/предметах/классах (даже если у них другая должность, напр. Директор)
    const teachers = await prisma.employee.findMany({
      where: {
        status: { not: "ARCHIVED" },
        fireDate: null,
        OR: [
          { user: { role: "TEACHER" } },
          { position: { contains: "учитель", mode: "insensitive" } },
          { position: { contains: "педагог", mode: "insensitive" } },
          { position: { contains: "преподаватель", mode: "insensitive" } },
          ...(assignedIds.length > 0 ? [{ id: { in: assignedIds } }] : []),
        ],
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        middleName: true,
        position: true,
        user: {
          select: { role: true },
        },
      },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    });

    return res.json(teachers);
  } catch (error) {
    console.error("Error fetching schedule teachers:", error);
    return res.status(500).json({ error: "Failed to fetch schedule teachers" });
  }
});

// GET /api/schedule/teacher-grid/:teacherId - расписание для учителя
router.get("/teacher-grid/:teacherId", checkRole(["DIRECTOR", "DEPUTY", "ADMIN", "TEACHER"]), async (req, res) => {
  const { teacherId } = req.params;

  const slots = await prisma.scheduleSlot.findMany({
    where: { teacherId: Number(teacherId), isActive: true, dayOfWeek: { lte: 5 } },
    include: {
      timeSlot: true,
      subject: true,
      room: true,
    },
    orderBy: [{ dayOfWeek: "asc" }, { timeSlot: { number: "asc" } }],
  });

  // Получаем информацию о классах
  const groupIds = [...new Set(slots.map((s) => s.groupId))];
  const groups = await prisma.group.findMany({
    where: { id: { in: groupIds } },
    select: { id: true, name: true },
  });
  const groupMap = Object.fromEntries(groups.map((g) => [g.id, g]));

  // Формируем сетку (1..5 Пн-Пт)
  const grid: Record<number, Record<number, any>> = {};
  for (let day = 1; day <= 5; day++) {
    grid[day] = {};
  }

  for (const slot of slots) {
    if (!grid[slot.dayOfWeek]) continue;
    const group = groupMap[slot.groupId];
    const key = slot.timeSlot.number;
    
    // Учитель может вести несколько уроков в один слот (разные классы)
    if (!grid[slot.dayOfWeek][key]) {
      grid[slot.dayOfWeek][key] = [];
    }
    grid[slot.dayOfWeek][key].push({
      ...slot,
      groupName: group ? group.name : "—",
    });
  }

  return res.json(grid);
});

// POST /api/schedule/slots - создать слот
router.post("/slots", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (req, res) => {
  const { dayOfWeek, timeSlotId, groupId, subjectId, teacherId, roomId, notes } = req.body;

  if (!dayOfWeek || !timeSlotId || !groupId || !subjectId) {
    return res.status(400).json({
      error: "День недели, урок, класс и предмет обязательны",
    });
  }

  // Проверка конфликтов (только если учитель указан)
  const conflicts = await checkConflicts({
    dayOfWeek: Number(dayOfWeek),
    timeSlotId: Number(timeSlotId),
    groupId: Number(groupId),
    teacherId: teacherId ? Number(teacherId) : undefined,
    roomId: roomId ? Number(roomId) : undefined,
  });

  if (conflicts.length > 0) {
    return res.status(409).json({
      error: "Обнаружены конфликты в расписании",
      conflicts,
    });
  }

  const slot = await prisma.scheduleSlot.create({
    data: {
      dayOfWeek: Number(dayOfWeek),
      timeSlotId: Number(timeSlotId),
      groupId: Number(groupId),
      subjectId: Number(subjectId),
      teacherId: teacherId ? Number(teacherId) : null,
      roomId: roomId ? Number(roomId) : null,
      notes,
    },
    include: {
      timeSlot: true,
      subject: true,
      room: true,
    },
  });

  return res.status(201).json(slot);
});

// PUT /api/schedule/slots/:id
router.put("/slots/:id", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (req, res) => {
  const { id } = req.params;
  const { dayOfWeek, timeSlotId, groupId, subjectId, teacherId, roomId, notes, isActive } = req.body;

  // Проверка конфликтов (исключая текущий слот)
  if (dayOfWeek || timeSlotId || teacherId || roomId) {
    const currentSlot = await prisma.scheduleSlot.findUnique({ where: { id: Number(id) } });
    if (!currentSlot) {
      return res.status(404).json({ error: "Слот не найден" });
    }

    const tId = teacherId !== undefined ? (teacherId ? Number(teacherId) : undefined) : currentSlot.teacherId ?? undefined;

    const conflicts = await checkConflicts(
      {
        dayOfWeek: Number(dayOfWeek ?? currentSlot.dayOfWeek),
        timeSlotId: Number(timeSlotId ?? currentSlot.timeSlotId),
        groupId: Number(groupId ?? currentSlot.groupId),
        teacherId: tId,
        roomId: roomId !== undefined ? (roomId ? Number(roomId) : undefined) : currentSlot.roomId ?? undefined,
      },
      Number(id)
    );

  if (conflicts.length > 0) {
    return res.status(409).json({
      error: "Обнаружены конфликты в расписании",
      conflicts,
    });
  }
}

  const slot = await prisma.scheduleSlot.update({
    where: { id: Number(id) },
    data: {
      ...(dayOfWeek !== undefined && { dayOfWeek: Number(dayOfWeek) }),
      ...(timeSlotId !== undefined && { timeSlotId: Number(timeSlotId) }),
      ...(groupId !== undefined && { groupId: Number(groupId) }),
      ...(subjectId !== undefined && { subjectId: Number(subjectId) }),
      ...(teacherId !== undefined && { teacherId: teacherId ? Number(teacherId) : null }),
      ...(roomId !== undefined && { roomId: roomId ? Number(roomId) : null }),
      ...(notes !== undefined && { notes }),
      ...(isActive !== undefined && { isActive }),
    },
    include: {
      timeSlot: true,
      subject: true,
      room: true,
    },
  });

  return res.json(slot);
});

// DELETE /api/schedule/slots/:id
router.delete("/slots/:id", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (req, res) => {
  const { id } = req.params;
  await prisma.scheduleSlot.delete({ where: { id: Number(id) } });
  return res.status(204).send();
});

// =====================
// ПРОВЕРКА КОНФЛИКТОВ
// =====================

interface ConflictCheckParams {
  dayOfWeek: number;
  timeSlotId: number;
  groupId: number;
  teacherId?: number | null;
  roomId?: number;
}

interface Conflict {
  type: "teacher" | "room" | "group";
  message: string;
  slotId: number;
}

async function checkConflicts(params: ConflictCheckParams, excludeSlotId?: number): Promise<Conflict[]> {
  const { dayOfWeek, timeSlotId, groupId, teacherId, roomId } = params;
  const conflicts: Conflict[] = [];

  const baseWhere = {
    dayOfWeek,
    timeSlotId,
    isActive: true,
    ...(excludeSlotId && { id: { not: excludeSlotId } }),
  };

  // 1. Проверка: учитель уже занят в это время (если учитель указан)
  if (teacherId) {
    const teacherConflict = await prisma.scheduleSlot.findFirst({
      where: { ...baseWhere, teacherId },
      include: { subject: true, room: true },
    });
    if (teacherConflict) {
      const teacher = await prisma.employee.findUnique({
        where: { id: teacherId },
        select: { firstName: true, lastName: true },
      });
      const group = await prisma.group.findUnique({ where: { id: teacherConflict.groupId } });
      conflicts.push({
        type: "teacher",
        message: `Учитель ${teacher?.lastName} ${teacher?.firstName} уже ведёт урок в классе ${group?.name || teacherConflict.groupId}`,
        slotId: teacherConflict.id,
      });
    }
  }

  // 2. Проверка: класс уже занят в это время
  const groupConflict = await prisma.scheduleSlot.findFirst({
    where: { ...baseWhere, groupId },
    include: { subject: true },
  });
  if (groupConflict) {
    conflicts.push({
      type: "group",
      message: `У класса уже есть урок (${groupConflict.subject.name}) в это время`,
      slotId: groupConflict.id,
    });
  }

  // 3. Проверка: кабинет занят (если указан)
  if (roomId) {
    const roomConflict = await prisma.scheduleSlot.findFirst({
      where: { ...baseWhere, roomId },
      include: { subject: true },
    });
    if (roomConflict) {
      const room = await prisma.room.findUnique({ where: { id: roomId } });
      const group = await prisma.group.findUnique({ where: { id: roomConflict.groupId } });
      conflicts.push({
        type: "room",
        message: `Кабинет ${room?.name || roomId} занят классом ${group?.name || roomConflict.groupId}`,
        slotId: roomConflict.id,
      });
    }
  }

  return conflicts;
}

// GET /api/schedule/check-conflicts - проверить конфликты без сохранения
router.post("/check-conflicts", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (req, res) => {
  const { dayOfWeek, timeSlotId, groupId, teacherId, roomId, excludeSlotId } = req.body;

  const conflicts = await checkConflicts(
    {
      dayOfWeek: Number(dayOfWeek),
      timeSlotId: Number(timeSlotId),
      groupId: Number(groupId),
      teacherId: teacherId ? Number(teacherId) : undefined,
      roomId: roomId ? Number(roomId) : undefined,
    },
    excludeSlotId ? Number(excludeSlotId) : undefined
  );

  return res.json({ conflicts, hasConflicts: conflicts.length > 0 });
});

// GET /api/schedule/all-conflicts - найти все конфликты в расписании
router.get("/all-conflicts", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (_req, res) => {
  const allSlots = await prisma.scheduleSlot.findMany({
    where: { isActive: true },
    include: { timeSlot: true, subject: true, room: true },
    orderBy: [{ dayOfWeek: "asc" }, { timeSlot: { number: "asc" } }],
  });

  const conflicts: Array<{
    type: string;
    dayOfWeek: number;
    timeSlot: number;
    slots: number[];
    message: string;
  }> = [];

  // Группируем по день+слот
  const grouped: Record<string, typeof allSlots> = {};
  for (const slot of allSlots) {
    const key = `${slot.dayOfWeek}-${slot.timeSlotId}`;
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(slot);
  }

  // Проверяем каждую группу на конфликты
  for (const [key, slots] of Object.entries(grouped)) {
    const [dayOfWeek, timeSlotId] = key.split("-").map(Number);

    // Проверка учителей
    const teacherGroups: Record<number, typeof allSlots> = {};
    for (const slot of slots) {
      if (!slot.teacherId) continue;
      if (!teacherGroups[slot.teacherId]) teacherGroups[slot.teacherId] = [];
      teacherGroups[slot.teacherId].push(slot);
    }
    for (const [teacherId, teacherSlots] of Object.entries(teacherGroups)) {
      if (teacherSlots.length > 1) {
        const teacher = await prisma.employee.findUnique({
          where: { id: Number(teacherId) },
          select: { firstName: true, lastName: true },
        });
        const groups = await prisma.group.findMany({
          where: { id: { in: teacherSlots.map((s) => s.groupId) } },
        });
        conflicts.push({
          type: "teacher",
          dayOfWeek,
          timeSlot: slots[0].timeSlot.number,
          slots: teacherSlots.map((s) => s.id),
          message: `${teacher?.lastName} ${teacher?.firstName} назначен(а) в ${teacherSlots.length} классах одновременно: ${groups.map((g) => g.name).join(", ")}`,
        });
      }
    }

    // Проверка кабинетов
    const roomGroups: Record<number, typeof allSlots> = {};
    for (const slot of slots) {
      if (slot.roomId) {
        if (!roomGroups[slot.roomId]) roomGroups[slot.roomId] = [];
        roomGroups[slot.roomId].push(slot);
      }
    }
    for (const [roomId, roomSlots] of Object.entries(roomGroups)) {
      if (roomSlots.length > 1) {
        const room = await prisma.room.findUnique({ where: { id: Number(roomId) } });
        const groups = await prisma.group.findMany({
          where: { id: { in: roomSlots.map((s) => s.groupId) } },
        });
        conflicts.push({
          type: "room",
          dayOfWeek,
          timeSlot: slots[0].timeSlot.number,
          slots: roomSlots.map((s) => s.id),
          message: `Кабинет ${room?.name} назначен ${roomSlots.length} классам одновременно: ${groups.map((g) => g.name).join(", ")}`,
        });
      }
    }
  }

  return res.json(conflicts);
});

// GET /api/schedule/teacher-load/:teacherId - нагрузка учителя
router.get("/teacher-load/:teacherId", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (req, res) => {
  const { teacherId } = req.params;

  const slots = await prisma.scheduleSlot.findMany({
    where: { teacherId: Number(teacherId), isActive: true },
    include: { timeSlot: true, subject: true },
  });

  // Подсчёт уроков по предметам
  const bySubject: Record<string, number> = {};
  for (const slot of slots) {
    bySubject[slot.subject.name] = (bySubject[slot.subject.name] || 0) + 1;
  }

  // Подсчёт уроков по дням
  const byDay: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  for (const slot of slots) {
    byDay[slot.dayOfWeek]++;
  }

  return res.json({
    totalLessons: slots.length,
    bySubject,
    byDay,
    lessonsPerWeek: slots.length,
  });
});

// ====================================================
// АВТОМАТИЧЕСКАЯ ГЕНЕРАЦИЯ РАСПИСАНИЯ (CP-SAT Solver API)
// ====================================================

// 1. POST /api/schedule/generate - Запуск асинхронной задачи генерации
router.post("/generate", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (req, res) => {
  try {
    const jobId = await scheduleSolverService.startGenerateJob(req.body);
    return res.status(202).json({
      jobId,
      status: "PENDING",
      message: "Задача автоматической генерации расписания через CP-SAT Solver успешно запущена.",
    });
  } catch (error: any) {
    return res.status(500).json({ error: error.message || "Ошибка при запуске генерации расписания" });
  }
});

// 2. GET /api/schedule/jobs/:jobId - Получение статуса и результатов задачи
router.get("/jobs/:jobId", checkRole(["DIRECTOR", "DEPUTY", "ADMIN", "TEACHER"]), async (req, res) => {
  const { jobId } = req.params;
  const job = scheduleSolverService.getJob(jobId);

  if (!job) {
    return res.status(404).json({ error: `Задача с ID '${jobId}' не найдена` });
  }

  return res.json({
    jobId: job.id,
    status: job.status,
    score: job.score,
    executionTimeMs: job.executionTimeMs,
    conflicts: job.conflicts,
    solution: job.solution,
    error: job.error || null,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  });
});

// 3. POST /api/schedule/apply - Применение сгенерированного черновика в рабочую БД
router.post("/apply", checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]), async (req, res) => {
  const { jobId, solution } = req.body;
  try {
    const result = await scheduleSolverService.applySchedule(jobId, solution);
    return res.json({
      success: true,
      appliedCount: result.appliedCount,
      message: `Успешно сохранено ${result.appliedCount} слотов расписания в базу данных ERP.`,
    });
  } catch (error: any) {
    return res.status(400).json({ error: error.message || "Ошибка при применении расписания" });
  }
});

// 4. POST /api/schedule/validate-move - Мгновенная онлайн-проверка Drag-and-Drop перетаскивания
router.post("/validate-move", checkRole(["DIRECTOR", "DEPUTY", "ADMIN", "TEACHER"]), async (req, res) => {
  const { slotId, groupId, teacherId, roomId, dayOfWeek, timeSlotId, teacherAvailability, roomAvailability } = req.body;

  if (!groupId || !teacherId || !dayOfWeek || !timeSlotId) {
    return res.status(400).json({
      error: "Параметры groupId, teacherId, dayOfWeek и timeSlotId являются обязательными",
    });
  }

  try {
    const validation = await scheduleSolverService.validateMove({
      slotId,
      groupId: Number(groupId),
      teacherId: Number(teacherId),
      roomId: roomId ? Number(roomId) : null,
      dayOfWeek: Number(dayOfWeek),
      timeSlotId: Number(timeSlotId),
      teacherAvailability,
      roomAvailability,
    });

    return res.json(validation);
  } catch (error: any) {
    return res.status(500).json({ error: error.message || "Ошибка при валидации перемещения" });
  }
});

// =====================
// ИМПОРТ И ЭКСПОРТ РАСПИСАНИЯ
// =====================

// GET /api/schedule/export - Экспорт всей сетки расписания (Excel или CSV)
router.get("/export", checkRole(["DIRECTOR", "DEPUTY", "ADMIN", "TEACHER"]), async (req, res) => {
  try {
    const format = (req.query.format as string)?.toLowerCase() || "xlsx";
    const dateStr = new Date().toISOString().split("T")[0];

    if (format === "csv") {
      const csvData = await ScheduleImportExportService.exportToCsv();
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="mezon-schedule-${dateStr}.csv"`);
      return res.send("\uFEFF" + csvData); // BOM для корректного открытия кириллицы в Excel
    }

    const excelBuffer = await ScheduleImportExportService.exportToExcel();
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="mezon-schedule-${dateStr}.xlsx"`);
    return res.send(excelBuffer);
  } catch (error: any) {
    console.error("Schedule export error:", error);
    return res.status(500).json({ error: error.message || "Ошибка при экспорте расписания" });
  }
});

// POST /api/schedule/import/preview - Загрузка и расчет Diff изменений (ТОЛЬКО ЗАВУЧ И ВЫШЕ)
router.post(
  "/import/preview",
  checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]),
  memoryUpload.single("file"),
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "Файл расписания не был передан" });
      }

      const isXlsx =
        req.file.originalname.toLowerCase().endsWith(".xlsx") ||
        req.file.originalname.toLowerCase().endsWith(".xls");
      let availableSheets: string[] = [];
      let defaultSheet = "";
      if (isXlsx) {
        const sheetInfo = ScheduleImportExportService.getAvailableSheets(req.file.buffer);
        availableSheets = sheetInfo.sheets;
        defaultSheet = sheetInfo.defaultSheet;
      }

      const requestedSheet =
        (req.body?.sheetName as string) || (req.query?.sheetName as string) || defaultSheet;

      // Парсим файл в 2D сетку
      const grid = ScheduleImportExportService.fileToGrid(
        req.file.buffer,
        req.file.originalname,
        requestedSheet
      );
      // Извлекаем уроки
      const parsedSlots = ScheduleImportExportService.parseGrid(grid);

      if (parsedSlots.length === 0) {
        return res.status(400).json({
          error: "В файле (или выбранном листе) не найдено корректных уроков. Проверьте заголовки дней и классов.",
          availableSheets,
          selectedSheet: requestedSheet,
        });
      }

      // Вычисляем Diff с текущей БД
      const diffResult = await ScheduleImportExportService.computeDiff(parsedSlots);
      return res.json({
        ...diffResult,
        availableSheets,
        selectedSheet: requestedSheet,
      });
    } catch (error: any) {
      console.error("Schedule import preview error:", error);
      return res.status(400).json({ error: error.message || "Ошибка при разборе файла расписания" });
    }
  }
);

// POST /api/schedule/import/apply - Подтверждение и применение Diff изменений (ТОЛЬКО ЗАВУЧ И ВЫШЕ)
router.post(
  "/import/apply",
  checkRole(["DIRECTOR", "DEPUTY", "ADMIN"]),
  async (req, res) => {
    try {
      const { diffItems, applyDays } = req.body;

      if (!Array.isArray(diffItems) || diffItems.length === 0) {
        return res.status(400).json({ error: "Список изменений пуст или некорректен" });
      }

      const result = await ScheduleImportExportService.applyDiff(
        diffItems,
        { applyDays: Array.isArray(applyDays) ? applyDays : undefined },
        req.user?.id
      );

      return res.json({
        success: true,
        message: `Успешно применено ${result.appliedCount} изменений`,
        appliedCount: result.appliedCount,
        affectedDays: result.affectedDays,
      });
    } catch (error: any) {
      console.error("Schedule import apply error:", error);
      return res.status(500).json({ error: error.message || "Ошибка при сохранении расписания" });
    }
  }
);

export default router;
