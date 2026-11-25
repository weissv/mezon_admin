// src/routes/attendance.routes.ts
import { Router } from "express";
import { prisma } from "../prisma";
import { checkRole } from "../middleware/checkRole";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/errorHandler";
import { ApiResponse } from "../utils/response";
import { EmployeeAttendanceService } from "../services/EmployeeAttendanceService";
import {
  bulkEmployeeAttendanceSchema,
  dailyEmployeeAttendanceQuerySchema,
  deleteEmployeeAttendanceParamsSchema,
  employeeAttendanceReportQuerySchema,
  markAttendanceSchema,
  markEmployeeAttendanceSchema,
  type DailyEmployeeAttendanceQuery,
  type EmployeeAttendanceReportQuery,
} from "../schemas/attendance.schema";

const router = Router();

// POST /api/attendance — перекличка учеников
router.post(
  "/",
  checkRole(["DEPUTY", "ADMIN", "TEACHER"]),
  validate(markAttendanceSchema),
  asyncHandler(async (req, res) => {
    const { date, childId, clubId, isPresent } = req.body as {
      date: string;
      childId: number;
      clubId?: number | null;
      isPresent: boolean;
    };

    if (req.user!.role === "TEACHER") {
      if (!clubId) {
        return res.status(403).json({ message: "Teachers can only mark attendance for their clubs" });
      }
      const employeeId = req.user!.employeeId;
      if (!employeeId) {
        return res.status(403).json({ message: "Forbidden: User is not a valid employee." });
      }
      const club = await prisma.club.findUnique({ where: { id: clubId } });
      if (!club || club.teacherId !== employeeId) {
        return res.status(403).json({ message: "Forbidden" });
      }
    }

    const attendanceDate = new Date(date);
    const attendanceWhere = {
      date: attendanceDate,
      childId,
      clubId: clubId ?? null,
    };

    const existing = await prisma.attendance.findFirst({ where: attendanceWhere });

    const record = existing
      ? await prisma.attendance.update({
          where: { id: existing.id },
          data: { isPresent },
        })
      : await prisma.attendance.create({
          data: {
            date: attendanceDate,
            childId,
            clubId: clubId ?? null,
            isPresent,
          },
        });

    return res.status(existing ? 200 : 201).json(record);
  })
);

// ======== Мониторинг посещаемости сотрудников ========

// GET /api/attendance/employees/daily — сводка и статусы сотрудников на конкретный день
router.get(
  "/employees/daily",
  checkRole(["DEPUTY", "ADMIN"]),
  validate(dailyEmployeeAttendanceQuerySchema),
  asyncHandler(async (req, res) => {
    const result = await EmployeeAttendanceService.getDaily(
      req.query as unknown as DailyEmployeeAttendanceQuery
    );
    return ApiResponse.success(res, result);
  })
);

// PUT /api/attendance/employees/mark — отметить одного сотрудника за дату (upsert)
router.put(
  "/employees/mark",
  checkRole(["DEPUTY", "ADMIN"]),
  validate(markEmployeeAttendanceSchema),
  asyncHandler(async (req, res) => {
    const record = await EmployeeAttendanceService.mark(req.body, req.user?.employeeId ?? null);
    return ApiResponse.success(res, record);
  })
);

// POST /api/attendance/employees/bulk — массовая отметка (остальных или списком)
router.post(
  "/employees/bulk",
  checkRole(["DEPUTY", "ADMIN"]),
  validate(bulkEmployeeAttendanceSchema),
  asyncHandler(async (req, res) => {
    const result = await EmployeeAttendanceService.bulkMark(req.body, req.user?.employeeId ?? null);
    return ApiResponse.success(res, result);
  })
);

// GET /api/attendance/employees/report — табель и аналитика посещаемости за месяц/период
router.get(
  "/employees/report",
  checkRole(["DEPUTY", "ADMIN"]),
  validate(employeeAttendanceReportQuerySchema),
  asyncHandler(async (req, res) => {
    const report = await EmployeeAttendanceService.getReport(
      req.query as unknown as EmployeeAttendanceReportQuery
    );
    return ApiResponse.success(res, report);
  })
);

// GET /api/attendance/employees/export.csv — выгрузка табеля в CSV
router.get(
  "/employees/export.csv",
  checkRole(["DEPUTY", "ADMIN"]),
  validate(employeeAttendanceReportQuerySchema),
  asyncHandler(async (req, res) => {
    const { filename, csv } = await EmployeeAttendanceService.exportCsv(
      req.query as unknown as EmployeeAttendanceReportQuery
    );
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.send(csv);
  })
);

// DELETE /api/attendance/employees/:employeeId/:date — снять отметку за день
router.delete(
  "/employees/:employeeId/:date",
  checkRole(["DEPUTY", "ADMIN"]),
  validate(deleteEmployeeAttendanceParamsSchema),
  asyncHandler(async (req, res) => {
    await EmployeeAttendanceService.remove(Number(req.params.employeeId), req.params.date);
    return ApiResponse.deleted(res);
  })
);

export default router;
