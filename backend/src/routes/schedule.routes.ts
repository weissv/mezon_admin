// src/routes/schedule.routes.ts
import { Router } from "express";
import multer from "multer";
import { prisma } from "../prisma";
import { checkRole } from "../middleware/checkRole";
import { asyncHandler } from "../middleware/errorHandler";
import { scheduleSolverService } from "../services/ScheduleSolverService";
import { ScheduleImportExportService } from "../services/ScheduleImportExportService";
import {
  gradeOfGroup,
  gradeRangeLabel,
  isJointLesson,
  periodAppliesToGrade,
  subgroupsOverlap,
} from "../services/schedulePeriods";

const router = Router();
const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

const EDITORS = ["DIRECTOR", "DEPUTY", "ADMIN"];
const VIEWERS = ["DIRECTOR", "DEPUTY", "ADMIN", "TEACHER"];

const toNumberOrNull = (value: unknown): number | null => {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const isTime = (value: unknown): value is string => typeof value === "string" && /^\d{2}:\d{2}$/.test(value);

// =====================
// ПРЕДМЕТЫ (Subjects)
// =====================

router.get("/subjects", checkRole(VIEWERS), asyncHandler(async (_req, res) => {
  const subjects = await prisma.subject.findMany({ orderBy: { name: "asc" } });
  return res.json(subjects);
}));

router.post("/subjects", checkRole(EDITORS), asyncHandler(async (req, res) => {
  const { name, shortName, color } = req.body;
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: "Название предмета обязательно" });
  }
  const subject = await prisma.subject.create({
    data: { name: String(name).trim(), shortName, color },
  });
  return res.status(201).json(subject);
}));

router.put("/subjects/:id", checkRole(EDITORS), asyncHandler(async (req, res) => {
  const { name, shortName, color } = req.body;
  const subject = await prisma.subject.update({
    where: { id: Number(req.params.id) },
    data: { name: name !== undefined ? String(name).trim() : undefined, shortName, color },
  });
  return res.json(subject);
}));

router.delete("/subjects/:id", checkRole(EDITORS), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const slotsCount = await prisma.scheduleSlot.count({ where: { subjectId: id } });
  if (slotsCount > 0) {
    return res.status(400).json({
      error: `Предмет используется в ${slotsCount} уроках расписания. Сначала удалите их.`,
    });
  }
  await prisma.teacherSubject.deleteMany({ where: { subjectId: id } });
  await prisma.subject.delete({ where: { id } });
  return res.status(204).send();
}));

// POST /api/schedule/consolidate-subjects
// Объединяет дубликаты предметов, назначает Баходура Эшонова на Логику Б, раздает концептуальные цвета и чистит неиспользуемые
router.post("/consolidate-subjects", checkRole(EDITORS), asyncHandler(async (_req, res) => {
  const result = await ScheduleImportExportService.consolidateSubjects();
  return res.json({
    success: true,
    message: "Предметы успешно приведены в порядок",
    result,
  });
}));

// =====================
// КАБИНЕТЫ (Rooms)
// =====================

router.get("/rooms", checkRole(VIEWERS), asyncHandler(async (_req, res) => {
  const rooms = await prisma.room.findMany({ orderBy: { name: "asc" } });
  return res.json(rooms);
}));

router.post("/rooms", checkRole(EDITORS), asyncHandler(async (req, res) => {
  const { name, capacity } = req.body;
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: "Название кабинета обязательно" });
  }
  const room = await prisma.room.create({
    data: { name: String(name).trim(), capacity: toNumberOrNull(capacity) },
  });
  return res.status(201).json(room);
}));

router.put("/rooms/:id", checkRole(EDITORS), asyncHandler(async (req, res) => {
  const { name, capacity } = req.body;
  const room = await prisma.room.update({
    where: { id: Number(req.params.id) },
    data: {
      name: name !== undefined ? String(name).trim() : undefined,
      capacity: capacity !== undefined ? toNumberOrNull(capacity) : undefined,
    },
  });
  return res.json(room);
}));

router.delete("/rooms/:id", checkRole(EDITORS), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  // Уроки в этом кабинете остаются, просто без кабинета
  await prisma.scheduleSlot.updateMany({ where: { roomId: id }, data: { roomId: null } });
  await prisma.room.delete({ where: { id } });
  return res.status(204).send();
}));

// =====================
// ЗВОНКИ (TimeSlots)
// =====================

/** Перенумеровывает звонки по времени начала (number уникален, поэтому в две фазы). */
async function renumberTimeSlots() {
  const all = await prisma.timeSlot.findMany({ orderBy: [{ startTime: "asc" }, { id: "asc" }] });
  await prisma.$transaction([
    ...all.map((ts) => prisma.timeSlot.update({ where: { id: ts.id }, data: { number: -ts.id } })),
    ...all.map((ts, i) => prisma.timeSlot.update({ where: { id: ts.id }, data: { number: i + 1 } })),
  ]);
}

function validateTimeSlotBody(body: any, partial: boolean): string | null {
  const { startTime, endTime } = body;
  if (!partial && (!isTime(startTime) || !isTime(endTime))) {
    return "Время начала и окончания обязательны (ЧЧ:ММ)";
  }
  if (startTime !== undefined && !isTime(startTime)) return "Время начала в формате ЧЧ:ММ";
  if (endTime !== undefined && !isTime(endTime)) return "Время окончания в формате ЧЧ:ММ";
  if (isTime(startTime) && isTime(endTime) && startTime >= endTime) {
    return "Урок должен заканчиваться позже, чем начинается";
  }
  const minGrade = toNumberOrNull(body.minGrade);
  const maxGrade = toNumberOrNull(body.maxGrade);
  if (minGrade !== null && (minGrade < 1 || minGrade > 12)) return "Класс «с» — от 1 до 12";
  if (maxGrade !== null && (maxGrade < 1 || maxGrade > 12)) return "Класс «по» — от 1 до 12";
  if (minGrade !== null && maxGrade !== null && minGrade > maxGrade) return "Класс «с» больше класса «по»";
  return null;
}

router.get("/timeslots", checkRole(VIEWERS), asyncHandler(async (_req, res) => {
  const slots = await prisma.timeSlot.findMany({ orderBy: [{ startTime: "asc" }, { number: "asc" }] });
  return res.json(slots.map((ts) => ({ ...ts, gradeLabel: gradeRangeLabel(ts) })));
}));

router.post("/timeslots", checkRole(EDITORS), asyncHandler(async (req, res) => {
  const error = validateTimeSlotBody(req.body, false);
  if (error) return res.status(400).json({ error });
  const { startTime, endTime } = req.body;
  const exists = await prisma.timeSlot.findFirst({ where: { startTime } });
  if (exists) return res.status(409).json({ error: `Звонок в ${startTime} уже есть` });
  const maxNumber = await prisma.timeSlot.aggregate({ _max: { number: true } });
  const slot = await prisma.timeSlot.create({
    data: {
      number: (maxNumber._max.number || 0) + 1,
      startTime,
      endTime,
      minGrade: toNumberOrNull(req.body.minGrade),
      maxGrade: toNumberOrNull(req.body.maxGrade),
    },
  });
  await renumberTimeSlots();
  return res.status(201).json(await prisma.timeSlot.findUnique({ where: { id: slot.id } }));
}));

router.put("/timeslots/:id", checkRole(EDITORS), asyncHandler(async (req, res) => {
  const error = validateTimeSlotBody(req.body, true);
  if (error) return res.status(400).json({ error });
  const id = Number(req.params.id);
  const { startTime, endTime } = req.body;
  if (startTime) {
    const clash = await prisma.timeSlot.findFirst({ where: { startTime, id: { not: id } } });
    if (clash) return res.status(409).json({ error: `Звонок в ${startTime} уже есть` });
  }
  await prisma.timeSlot.update({
    where: { id },
    data: {
      ...(startTime && { startTime }),
      ...(endTime && { endTime }),
      ...(req.body.minGrade !== undefined && { minGrade: toNumberOrNull(req.body.minGrade) }),
      ...(req.body.maxGrade !== undefined && { maxGrade: toNumberOrNull(req.body.maxGrade) }),
    },
  });
  await renumberTimeSlots();
  return res.json(await prisma.timeSlot.findUnique({ where: { id } }));
}));

router.delete("/timeslots/:id", checkRole(EDITORS), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const used = await prisma.scheduleSlot.count({ where: { timeSlotId: id } });
  if (used > 0) {
    return res.status(400).json({ error: `На этом звонке стоят ${used} уроков. Сначала перенесите или удалите их.` });
  }
  await prisma.timeSlot.delete({ where: { id } });
  await renumberTimeSlots();
  return res.status(204).send();
}));

// =====================
// ПРИВЯЗКА УЧИТЕЛЬ-ПРЕДМЕТ (TeacherSubjects)
// =====================

router.get("/teacher-subjects", checkRole(EDITORS), asyncHandler(async (_req, res) => {
  const links = await prisma.teacherSubject.findMany({ orderBy: { employeeId: "asc" } });
  return res.json(links);
}));

router.get("/teacher-subjects/:employeeId", checkRole(VIEWERS), asyncHandler(async (req, res) => {
  const links = await prisma.teacherSubject.findMany({
    where: { employeeId: Number(req.params.employeeId) },
  });
  return res.json(links);
}));

router.post("/teacher-subjects", checkRole(EDITORS), asyncHandler(async (req, res) => {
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
}));

router.delete("/teacher-subjects/:id", checkRole(EDITORS), asyncHandler(async (req, res) => {
  await prisma.teacherSubject.delete({ where: { id: Number(req.params.id) } });
  return res.status(204).send();
}));

// =====================
// УРОКИ (ScheduleSlots)
// =====================

const slotInclude = { timeSlot: true, subject: true, room: true } as const;

// GET /api/schedule/slots - все уроки с фильтрами
router.get("/slots", checkRole(VIEWERS), asyncHandler(async (req, res) => {
  const { groupId, teacherId, dayOfWeek } = req.query;
  const where: any = { isActive: true };
  if (groupId) where.groupId = Number(groupId);
  if (teacherId) where.teacherId = Number(teacherId);
  if (dayOfWeek) where.dayOfWeek = Number(dayOfWeek);

  const slots = await prisma.scheduleSlot.findMany({
    where,
    include: slotInclude,
    orderBy: [{ dayOfWeek: "asc" }, { timeSlot: { startTime: "asc" } }, { subgroup: "asc" }],
  });
  const teacherIds = [...new Set(slots.map((s) => s.teacherId).filter((id): id is number => typeof id === "number"))];
  const teachers = teacherIds.length
    ? await prisma.employee.findMany({ where: { id: { in: teacherIds } }, select: { id: true, firstName: true, lastName: true } })
    : [];
  const teacherMap = new Map(teachers.map((t) => [t.id, t]));
  return res.json(
    slots.map((s) => {
      const t = s.teacherId ? teacherMap.get(s.teacherId) : null;
      return { ...s, teacherName: t ? teacherShortName(t) : "" };
    })
  );
}));

const teacherShortName = (t: { firstName: string; lastName: string }) =>
  `${t.lastName} ${t.firstName ? `${t.firstName[0]}.` : ""}`.trim();

// GET /api/schedule/grid/:groupId - расписание класса: день (1..5) → номер звонка → урок
router.get("/grid/:groupId", checkRole(VIEWERS), asyncHandler(async (req, res) => {
  const slots = await prisma.scheduleSlot.findMany({
    where: { groupId: Number(req.params.groupId), isActive: true, dayOfWeek: { lte: 5 } },
    include: slotInclude,
    orderBy: [{ dayOfWeek: "asc" }, { timeSlot: { startTime: "asc" } }],
  });

  const teacherIds = [...new Set(slots.map((s) => s.teacherId).filter((id): id is number => typeof id === "number"))];
  const teachers = teacherIds.length
    ? await prisma.employee.findMany({
        where: { id: { in: teacherIds } },
        select: { id: true, firstName: true, lastName: true },
      })
    : [];
  const teacherMap = new Map(teachers.map((t) => [t.id, t]));

  // День → номер звонка → уроки ячейки (один на весь класс или по одному на подгруппу)
  const grid: Record<number, Record<number, any[]>> = { 1: {}, 2: {}, 3: {}, 4: {}, 5: {} };
  for (const slot of slots) {
    const teacher = slot.teacherId ? teacherMap.get(slot.teacherId) : null;
    (grid[slot.dayOfWeek][slot.timeSlot.number] ||= []).push({
      ...slot,
      teacherName: teacher ? teacherShortName(teacher) : "",
    });
  }
  for (const day of Object.values(grid)) {
    for (const cell of Object.values(day)) cell.sort((a, b) => a.subgroup - b.subgroup);
  }
  return res.json(grid);
}));

// GET /api/schedule/teachers - учителя и сотрудники, назначенные на уроки/предметы
router.get("/teachers", checkRole(VIEWERS), asyncHandler(async (_req, res) => {
  const [slotTeachers, subjectTeachers, groupTeachers] = await Promise.all([
    prisma.scheduleSlot.findMany({ where: { teacherId: { not: null } }, select: { teacherId: true }, distinct: ["teacherId"] }),
    prisma.teacherSubject.findMany({ select: { employeeId: true }, distinct: ["employeeId"] }),
    prisma.group.findMany({ where: { teacherId: { not: null } }, select: { teacherId: true }, distinct: ["teacherId"] }),
  ]);

  const assignedIds = [
    ...new Set([
      ...slotTeachers.map((s) => s.teacherId!).filter(Boolean),
      ...subjectTeachers.map((s) => s.employeeId).filter(Boolean),
      ...groupTeachers.map((g) => g.teacherId!).filter(Boolean),
    ]),
  ];

  // Учителя по должности/роли плюс все, кто уже назначен в расписании, даже с другой должностью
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
      user: { select: { role: true } },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });

  return res.json(teachers);
}));

// GET /api/schedule/teacher-grid/:teacherId - расписание учителя
router.get("/teacher-grid/:teacherId", checkRole(VIEWERS), asyncHandler(async (req, res) => {
  const slots = await prisma.scheduleSlot.findMany({
    where: { teacherId: Number(req.params.teacherId), isActive: true, dayOfWeek: { lte: 5 } },
    include: slotInclude,
    orderBy: [{ dayOfWeek: "asc" }, { timeSlot: { startTime: "asc" } }],
  });

  const groupIds = [...new Set(slots.map((s) => s.groupId))];
  const groups = await prisma.group.findMany({ where: { id: { in: groupIds } }, select: { id: true, name: true } });
  const groupMap = new Map(groups.map((g) => [g.id, g]));

  const grid: Record<number, Record<number, any[]>> = { 1: {}, 2: {}, 3: {}, 4: {}, 5: {} };
  for (const slot of slots) {
    const key = slot.timeSlot.number;
    // Учитель может вести совместный урок у нескольких классов в одно время
    (grid[slot.dayOfWeek][key] ||= []).push({ ...slot, groupName: groupMap.get(slot.groupId)?.name || "—" });
  }
  return res.json(grid);
}));

// =====================
// ПРОВЕРКА КОНФЛИКТОВ
// =====================

interface ConflictCheckParams {
  dayOfWeek: number;
  timeSlotId: number;
  groupId: number;
  subjectId?: number | null;
  teacherId?: number | null;
  roomId?: number | null;
  /** 0 — весь класс, 1/2 — подгруппа */
  subgroup?: number | null;
  jointKey?: string | null;
}

interface Conflict {
  type: "teacher" | "room" | "group" | "period";
  message: string;
  slotId: number;
}

async function checkConflicts(params: ConflictCheckParams, excludeSlotIds: number[] = []): Promise<Conflict[]> {
  const { dayOfWeek, timeSlotId, groupId, subjectId, teacherId, roomId } = params;
  const subgroup = params.subgroup ?? 0;
  const conflicts: Conflict[] = [];

  const [group, timeSlot] = await Promise.all([
    prisma.group.findUnique({ where: { id: groupId }, select: { id: true, name: true, grade: true } }),
    prisma.timeSlot.findUnique({ where: { id: timeSlotId } }),
  ]);
  const grade = gradeOfGroup(group);

  // 0. Звонок не действует для этого класса (например 12:45 у 1–4 классов — обед)
  if (timeSlot && !periodAppliesToGrade(timeSlot, grade)) {
    conflicts.push({
      type: "period",
      message: `Звонок ${timeSlot.startTime}–${timeSlot.endTime} ${gradeRangeLabel(timeSlot)}: у ${group?.name || "класса"} в это время перерыв`,
      slotId: 0,
    });
  }

  const sameTime = await prisma.scheduleSlot.findMany({
    where: {
      dayOfWeek,
      timeSlotId,
      isActive: true,
      ...(excludeSlotIds.length > 0 && { id: { notIn: excludeSlotIds } }),
    },
    include: { subject: true },
  });
  const otherGroups = await prisma.group.findMany({
    where: { id: { in: [...new Set(sameTime.map((s) => s.groupId))] } },
    select: { id: true, name: true, grade: true },
  });
  const groupById = new Map(otherGroups.map((g) => [g.id, g]));
  const joint = (other: (typeof sameTime)[0]) =>
    subjectId != null &&
    isJointLesson(
      { groupGrade: grade, subjectId, roomId: roomId ?? null, subgroup, jointKey: params.jointKey ?? null },
      {
        groupGrade: gradeOfGroup(groupById.get(other.groupId)),
        subjectId: other.subjectId,
        roomId: other.roomId,
        subgroup: other.subgroup,
        jointKey: other.jointKey,
      }
    );
  const label = (s: (typeof sameTime)[0]) =>
    `${groupById.get(s.groupId)?.name || s.groupId}${s.subgroup ? ` (${s.subgroup} гр.)` : ""}`;

  // 1. У класса (или этой подгруппы) уже есть урок в это время
  const groupConflict = sameTime.find((s) => s.groupId === groupId && subgroupsOverlap(s.subgroup, subgroup));
  if (groupConflict) {
    conflicts.push({
      type: "group",
      message: `У ${subgroup ? `${subgroup}-й подгруппы` : "класса"} уже есть урок (${groupConflict.subject.name}) в это время`,
      slotId: groupConflict.id,
    });
  }

  // 2. Учитель уже ведёт другой урок (совместный урок — не конфликт)
  if (teacherId) {
    const teacherConflict = sameTime.find(
      (s) => s.teacherId === teacherId && !(s.groupId === groupId && s.subgroup === subgroup) && !joint(s)
    );
    if (teacherConflict) {
      const teacher = await prisma.employee.findUnique({
        where: { id: teacherId },
        select: { firstName: true, lastName: true },
      });
      conflicts.push({
        type: "teacher",
        message: `Учитель ${teacher?.lastName ?? ""} ${teacher?.firstName ?? ""} уже ведёт ${teacherConflict.subject.name} у ${label(teacherConflict)}`.replace(/\s+/g, " "),
        slotId: teacherConflict.id,
      });
    }
  }

  // 3. Кабинет занят другим уроком (совместный урок — не конфликт)
  if (roomId) {
    const roomConflict = sameTime.find(
      (s) => s.roomId === roomId && !(s.groupId === groupId && s.subgroup === subgroup) && !joint(s)
    );
    if (roomConflict) {
      const room = await prisma.room.findUnique({ where: { id: roomId } });
      conflicts.push({
        type: "room",
        message: `Кабинет ${room?.name || roomId} занят: ${roomConflict.subject.name} у ${label(roomConflict)}`,
        slotId: roomConflict.id,
      });
    }
  }

  return conflicts;
}

// POST /api/schedule/slots - создать урок
router.post("/slots", checkRole(EDITORS), asyncHandler(async (req, res) => {
  const { dayOfWeek, timeSlotId, groupId, subjectId, teacherId, roomId, notes } = req.body;
  if (!dayOfWeek || !timeSlotId || !groupId || !subjectId) {
    return res.status(400).json({ error: "День недели, урок, класс и предмет обязательны" });
  }

  const conflicts = await checkConflicts({
    dayOfWeek: Number(dayOfWeek),
    timeSlotId: Number(timeSlotId),
    groupId: Number(groupId),
    subjectId: Number(subjectId),
    teacherId: toNumberOrNull(teacherId),
    roomId: toNumberOrNull(roomId),
  });
  if (conflicts.length > 0) {
    return res.status(409).json({ error: "Обнаружены конфликты в расписании", conflicts });
  }

  const slot = await prisma.scheduleSlot.create({
    data: {
      dayOfWeek: Number(dayOfWeek),
      timeSlotId: Number(timeSlotId),
      groupId: Number(groupId),
      subjectId: Number(subjectId),
      teacherId: toNumberOrNull(teacherId),
      roomId: toNumberOrNull(roomId),
      notes: notes ? String(notes).trim() || null : null,
    },
    include: slotInclude,
  });
  return res.status(201).json(slot);
}));

// PUT /api/schedule/slots/:id
router.put("/slots/:id", checkRole(EDITORS), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const { dayOfWeek, timeSlotId, groupId, subjectId, teacherId, roomId, notes, isActive } = req.body;

  const currentSlot = await prisma.scheduleSlot.findUnique({ where: { id } });
  if (!currentSlot) {
    return res.status(404).json({ error: "Урок не найден" });
  }

  const conflicts = await checkConflicts(
    {
      dayOfWeek: Number(dayOfWeek ?? currentSlot.dayOfWeek),
      timeSlotId: Number(timeSlotId ?? currentSlot.timeSlotId),
      groupId: Number(groupId ?? currentSlot.groupId),
      subjectId: Number(subjectId ?? currentSlot.subjectId),
      teacherId: teacherId !== undefined ? toNumberOrNull(teacherId) : currentSlot.teacherId,
      roomId: roomId !== undefined ? toNumberOrNull(roomId) : currentSlot.roomId,
      subgroup: currentSlot.subgroup,
      jointKey: currentSlot.jointKey,
    },
    [id]
  );
  if (conflicts.length > 0) {
    return res.status(409).json({ error: "Обнаружены конфликты в расписании", conflicts });
  }

  const slot = await prisma.scheduleSlot.update({
    where: { id },
    data: {
      ...(dayOfWeek !== undefined && { dayOfWeek: Number(dayOfWeek) }),
      ...(timeSlotId !== undefined && { timeSlotId: Number(timeSlotId) }),
      ...(groupId !== undefined && { groupId: Number(groupId) }),
      ...(subjectId !== undefined && { subjectId: Number(subjectId) }),
      ...(teacherId !== undefined && { teacherId: toNumberOrNull(teacherId) }),
      ...(roomId !== undefined && { roomId: toNumberOrNull(roomId) }),
      ...(notes !== undefined && { notes: notes ? String(notes).trim() || null : null }),
      ...(isActive !== undefined && { isActive: Boolean(isActive) }),
    },
    include: slotInclude,
  });
  return res.json(slot);
}));

// DELETE /api/schedule/slots/:id
router.delete("/slots/:id", checkRole(EDITORS), asyncHandler(async (req, res) => {
  await prisma.scheduleSlot.delete({ where: { id: Number(req.params.id) } });
  return res.status(204).send();
}));

// =====================
// ЯЧЕЙКА: урок класса в слот целиком (весь класс или две подгруппы)
// =====================

interface CellPartInput {
  subjectId: number;
  teacherId: number | null;
  roomId: number | null;
  notes: string | null;
}

function readCellParts(body: any): { parts: Array<CellPartInput & { subgroup: number }>; error?: string } {
  const raw = Array.isArray(body?.parts) ? body.parts : [];
  if (raw.length !== 1 && raw.length !== 2) {
    return { parts: [], error: "Нужен один урок на весь класс или два — по подгруппам" };
  }
  const parts = raw.map((p: any, i: number) => ({
    subgroup: raw.length === 1 ? 0 : i + 1,
    subjectId: Number(p?.subjectId),
    teacherId: toNumberOrNull(p?.teacherId),
    roomId: toNumberOrNull(p?.roomId),
    notes: p?.notes ? String(p.notes).trim() || null : null,
  }));
  if (parts.some((p: any) => !Number.isFinite(p.subjectId) || p.subjectId <= 0)) {
    return { parts: [], error: "У каждого урока должен быть предмет" };
  }
  return { parts };
}

// PUT /api/schedule/cell - заменить ячейку класса: { groupId, dayOfWeek, timeSlotId, parts: [...] }
router.put("/cell", checkRole(EDITORS), asyncHandler(async (req, res) => {
  const groupId = Number(req.body?.groupId);
  const dayOfWeek = Number(req.body?.dayOfWeek);
  const timeSlotId = Number(req.body?.timeSlotId);
  if (!groupId || !dayOfWeek || !timeSlotId) {
    return res.status(400).json({ error: "Класс, день и урок обязательны" });
  }
  const { parts, error } = readCellParts(req.body);
  if (error) return res.status(400).json({ error });

  const existing = await prisma.scheduleSlot.findMany({ where: { groupId, dayOfWeek, timeSlotId } });
  const existingIds = existing.map((s) => s.id);
  // Совместный урок сохраняет связь, если предмет подгруппы не сменился
  const jointFor = (subgroup: number, subjectId: number) =>
    existing.find((s) => s.subgroup === subgroup && s.subjectId === subjectId)?.jointKey ?? null;

  const conflicts: Conflict[] = [];
  for (const part of parts) {
    const found = await checkConflicts(
      { dayOfWeek, timeSlotId, groupId, ...part, jointKey: jointFor(part.subgroup, part.subjectId) },
      existingIds
    );
    conflicts.push(...found.map((c) => (parts.length > 1 ? { ...c, message: `${part.subgroup} гр.: ${c.message}` } : c)));
  }
  if (parts.length === 2) {
    if (parts[0].teacherId && parts[0].teacherId === parts[1].teacherId) {
      conflicts.push({ type: "teacher", message: "Один учитель не может вести обе подгруппы одновременно", slotId: 0 });
    }
    if (parts[0].roomId && parts[0].roomId === parts[1].roomId) {
      conflicts.push({ type: "room", message: "У подгрупп один и тот же кабинет", slotId: 0 });
    }
  }
  // Повторы одного конфликта по обеим подгруппам (например звонок не для класса) показываем один раз
  const unique = conflicts.filter((c, i) => conflicts.findIndex((x) => x.message === c.message) === i);
  if (unique.length > 0) {
    return res.status(409).json({ error: "Обнаружены конфликты в расписании", conflicts: unique });
  }

  const saved = await prisma.$transaction(async (tx) => {
    await tx.scheduleSlot.deleteMany({ where: { id: { in: existingIds } } });
    const created = [];
    for (const part of parts) {
      created.push(
        await tx.scheduleSlot.create({
          data: {
            dayOfWeek,
            timeSlotId,
            groupId,
            subgroup: part.subgroup,
            subjectId: part.subjectId,
            teacherId: part.teacherId,
            roomId: part.roomId,
            notes: part.notes,
            jointKey: jointFor(part.subgroup, part.subjectId),
          },
          include: slotInclude,
        })
      );
    }
    return created;
  });
  return res.json(saved);
}));

// DELETE /api/schedule/cell?groupId=&dayOfWeek=&timeSlotId= - очистить ячейку класса
router.delete("/cell", checkRole(EDITORS), asyncHandler(async (req, res) => {
  const groupId = Number(req.query.groupId);
  const dayOfWeek = Number(req.query.dayOfWeek);
  const timeSlotId = Number(req.query.timeSlotId);
  if (!groupId || !dayOfWeek || !timeSlotId) {
    return res.status(400).json({ error: "Класс, день и урок обязательны" });
  }
  const result = await prisma.scheduleSlot.deleteMany({ where: { groupId, dayOfWeek, timeSlotId } });
  return res.json({ deleted: result.count });
}));

// POST /api/schedule/check-conflicts - проверить конфликты без сохранения
router.post("/check-conflicts", checkRole(EDITORS), asyncHandler(async (req, res) => {
  const { dayOfWeek, timeSlotId, groupId, subjectId, teacherId, roomId, excludeSlotId } = req.body;
  const conflicts = await checkConflicts(
    {
      dayOfWeek: Number(dayOfWeek),
      timeSlotId: Number(timeSlotId),
      groupId: Number(groupId),
      subjectId: toNumberOrNull(subjectId),
      teacherId: toNumberOrNull(teacherId),
      roomId: toNumberOrNull(roomId),
    },
    excludeSlotId ? [Number(excludeSlotId)] : []
  );
  return res.json({ conflicts, hasConflicts: conflicts.length > 0 });
}));

// GET /api/schedule/all-conflicts - все конфликты в расписании
router.get("/all-conflicts", checkRole(EDITORS), asyncHandler(async (_req, res) => {
  const [allSlots, groups, employees, rooms] = await Promise.all([
    prisma.scheduleSlot.findMany({
      where: { isActive: true },
      include: { timeSlot: true, subject: true },
      orderBy: [{ dayOfWeek: "asc" }, { timeSlot: { startTime: "asc" } }],
    }),
    prisma.group.findMany({ select: { id: true, name: true, grade: true } }),
    prisma.employee.findMany({ select: { id: true, firstName: true, lastName: true } }),
    prisma.room.findMany({ select: { id: true, name: true } }),
  ]);
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const employeeById = new Map(employees.map((e) => [e.id, e]));
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  type SlotRow = (typeof allSlots)[0];

  const conflicts: Array<{
    type: string;
    dayOfWeek: number;
    timeSlot: number;
    timeRange: string;
    slots: number[];
    message: string;
  }> = [];

  // Урок на звонке, который не действует для класса (например у 1–4 в 12:45)
  for (const slot of allSlots) {
    const group = groupById.get(slot.groupId);
    if (!periodAppliesToGrade(slot.timeSlot, gradeOfGroup(group))) {
      conflicts.push({
        type: "period",
        dayOfWeek: slot.dayOfWeek,
        timeSlot: slot.timeSlot.number,
        timeRange: `${slot.timeSlot.startTime}–${slot.timeSlot.endTime}`,
        slots: [slot.id],
        message: `${group?.name}: урок «${slot.subject.name}» стоит на звонке ${gradeRangeLabel(slot.timeSlot)} — у класса в это время перерыв`,
      });
    }
  }

  const grouped = new Map<string, SlotRow[]>();
  for (const slot of allSlots) {
    const key = `${slot.dayOfWeek}-${slot.timeSlotId}`;
    grouped.set(key, [...(grouped.get(key) || []), slot]);
  }

  // Делит уроки на группы совместных уроков; конфликт — если групп больше одной
  const splitByJoint = (slots: SlotRow[]) => {
    const clusters: SlotRow[][] = [];
    for (const slot of slots) {
      const asLesson = (s: SlotRow) => ({
        groupGrade: gradeOfGroup(groupById.get(s.groupId)),
        subjectId: s.subjectId,
        roomId: s.roomId,
        subgroup: s.subgroup,
        jointKey: s.jointKey,
      });
      const cluster = clusters.find((c) => isJointLesson(asLesson(slot), asLesson(c[0])));
      if (cluster) cluster.push(slot);
      else clusters.push([slot]);
    }
    return clusters;
  };
  const names = (slots: SlotRow[]) =>
    slots.map((s) => `${groupById.get(s.groupId)?.name || s.groupId}${s.subgroup ? ` (${s.subgroup} гр.)` : ""}`).join(", ");

  for (const slots of grouped.values()) {
    const { dayOfWeek, timeSlot } = slots[0];
    const base = {
      dayOfWeek,
      timeSlot: timeSlot.number,
      timeRange: `${timeSlot.startTime}–${timeSlot.endTime}`,
    };

    const byTeacher = new Map<number, SlotRow[]>();
    const byRoom = new Map<number, SlotRow[]>();
    for (const slot of slots) {
      if (slot.teacherId) byTeacher.set(slot.teacherId, [...(byTeacher.get(slot.teacherId) || []), slot]);
      if (slot.roomId) byRoom.set(slot.roomId, [...(byRoom.get(slot.roomId) || []), slot]);
    }

    for (const [teacherId, teacherSlots] of byTeacher) {
      if (splitByJoint(teacherSlots).length > 1) {
        const t = employeeById.get(teacherId);
        conflicts.push({
          ...base,
          type: "teacher",
          slots: teacherSlots.map((s) => s.id),
          message: `${t?.lastName ?? ""} ${t?.firstName ?? ""} назначен(а) на разные уроки одновременно: ${names(teacherSlots)}`.trim(),
        });
      }
    }
    for (const [roomId, roomSlots] of byRoom) {
      if (splitByJoint(roomSlots).length > 1) {
        conflicts.push({
          ...base,
          type: "room",
          slots: roomSlots.map((s) => s.id),
          message: `Кабинет ${roomById.get(roomId)?.name ?? roomId} занят разными уроками одновременно: ${names(roomSlots)}`,
        });
      }
    }
  }

  conflicts.sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.timeRange.localeCompare(b.timeRange));
  return res.json(conflicts);
}));

// GET /api/schedule/teacher-load/:teacherId - нагрузка учителя
router.get("/teacher-load/:teacherId", checkRole(EDITORS), asyncHandler(async (req, res) => {
  const slots = await prisma.scheduleSlot.findMany({
    where: { teacherId: Number(req.params.teacherId), isActive: true },
    include: { timeSlot: true, subject: true },
  });

  // Совместный урок у нескольких классов — одно занятие учителя: считаем уникальные (день, звонок)
  const seen = new Set<string>();
  const bySubject: Record<string, number> = {};
  const byDay: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  for (const slot of slots) {
    const key = `${slot.dayOfWeek}_${slot.timeSlotId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    bySubject[slot.subject.name] = (bySubject[slot.subject.name] || 0) + 1;
    byDay[slot.dayOfWeek] = (byDay[slot.dayOfWeek] || 0) + 1;
  }

  return res.json({ totalLessons: seen.size, bySubject, byDay, lessonsPerWeek: seen.size });
}));

// ====================================================
// АВТОМАТИЧЕСКАЯ ГЕНЕРАЦИЯ РАСПИСАНИЯ (CP-SAT Solver API)
// ====================================================

// 1. POST /api/schedule/generate - Запуск асинхронной задачи генерации
router.post("/generate", checkRole(EDITORS), asyncHandler(async (req, res) => {
  const jobId = await scheduleSolverService.startGenerateJob(req.body);
  return res.status(202).json({
    jobId,
    status: "PENDING",
    message: "Задача автоматической генерации расписания через CP-SAT Solver успешно запущена.",
  });
}));

// 2. GET /api/schedule/jobs/:jobId - Получение статуса и результатов задачи
router.get("/jobs/:jobId", checkRole(VIEWERS), asyncHandler(async (req, res) => {
  const job = scheduleSolverService.getJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: `Задача с ID '${req.params.jobId}' не найдена` });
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
}));

// 3. POST /api/schedule/apply - Применение сгенерированного черновика в рабочую БД
router.post("/apply", checkRole(EDITORS), asyncHandler(async (req, res) => {
  const { jobId, solution } = req.body;
  try {
    const result = await scheduleSolverService.applySchedule(jobId, solution);
    return res.json({
      success: true,
      appliedCount: result.appliedCount,
      message: `Успешно сохранено ${result.appliedCount} уроков расписания в базу данных ERP.`,
    });
  } catch (error: any) {
    return res.status(400).json({ error: error.message || "Ошибка при применении расписания" });
  }
}));

// 4. POST /api/schedule/validate-move - Мгновенная онлайн-проверка Drag-and-Drop перетаскивания
router.post("/validate-move", checkRole(VIEWERS), asyncHandler(async (req, res) => {
  const { slotId, groupId, teacherId, roomId, dayOfWeek, timeSlotId, teacherAvailability, roomAvailability } = req.body;
  if (!groupId || !teacherId || !dayOfWeek || !timeSlotId) {
    return res.status(400).json({
      error: "Параметры groupId, teacherId, dayOfWeek и timeSlotId являются обязательными",
    });
  }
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
}));

// =====================
// ИМПОРТ И ЭКСПОРТ РАСПИСАНИЯ
// =====================

// GET /api/schedule/export - Экспорт всей сетки расписания (Excel или CSV)
router.get("/export", checkRole(VIEWERS), asyncHandler(async (req, res) => {
  const format = (req.query.format as string)?.toLowerCase() || "xlsx";
  const dateStr = new Date().toISOString().split("T")[0];

  if (format === "csv") {
    const csvData = await ScheduleImportExportService.exportToCsv();
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="mezon-schedule-${dateStr}.csv"`);
    return res.send("﻿" + csvData); // BOM для корректного открытия кириллицы в Excel
  }

  const excelBuffer = await ScheduleImportExportService.exportToExcel();
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="mezon-schedule-${dateStr}.xlsx"`);
  return res.send(excelBuffer);
}));

// POST /api/schedule/import/preview - Загрузка файла и сравнение с текущим расписанием (завуч и выше)
router.post(
  "/import/preview",
  checkRole(EDITORS),
  memoryUpload.single("file"),
  asyncHandler(async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "Файл расписания не был передан" });
      }

      const lowerName = req.file.originalname.toLowerCase();
      const isXlsx = lowerName.endsWith(".xlsx") || lowerName.endsWith(".xls");
      let availableSheets: string[] = [];
      let hiddenSheets: string[] = [];
      let defaultSheet = "";
      if (isXlsx) {
        const sheetInfo = ScheduleImportExportService.getAvailableSheets(req.file.buffer);
        availableSheets = sheetInfo.sheets;
        hiddenSheets = sheetInfo.hiddenSheets;
        defaultSheet = sheetInfo.defaultSheet;
      }

      const requestedSheet = (req.body?.sheetName as string) || (req.query?.sheetName as string) || defaultSheet;
      const { grid, merges } = ScheduleImportExportService.fileToSheet(
        req.file.buffer,
        req.file.originalname,
        requestedSheet
      );
      const parsedSlots = ScheduleImportExportService.parseGrid(grid, merges);

      if (parsedSlots.length === 0) {
        return res.status(400).json({
          error: "В файле (или выбранном листе) не найдено корректных уроков. Проверьте заголовки дней и классов.",
          availableSheets,
          hiddenSheets,
          selectedSheet: requestedSheet,
        });
      }

      const diffResult = await ScheduleImportExportService.computeDiff(parsedSlots);
      return res.json({ ...diffResult, availableSheets, hiddenSheets, selectedSheet: requestedSheet });
    } catch (error: any) {
      console.error("Schedule import preview error:", error);
      return res.status(400).json({ error: error.message || "Ошибка при разборе файла расписания" });
    }
  })
);

// POST /api/schedule/import/apply - Применение импорта (завуч и выше)
router.post(
  "/import/apply",
  checkRole(EDITORS),
  asyncHandler(async (req, res) => {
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
      message: `Применено изменений: ${result.appliedCount}${result.bellChangedCount ? `, звонков обновлено: ${result.bellChangedCount}` : ""}`,
      appliedCount: result.appliedCount,
      bellChangedCount: result.bellChangedCount,
      affectedDays: result.affectedDays,
    });
  })
);

export default router;
