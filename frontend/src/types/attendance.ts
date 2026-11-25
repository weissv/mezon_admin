// src/types/attendance.ts
// Типы и справочник статусов для мониторинга посещаемости сотрудников
import type { EmployeeAttendanceStatus } from './common';
import type { OrderType } from './order';

export type { EmployeeAttendanceStatus };

export const EMPLOYEE_ATTENDANCE_ORDER: EmployeeAttendanceStatus[] = [
  'PRESENT',
  'LATE',
  'SICK_LEAVE',
  'VACATION',
  'ABSENT',
];

export const EMPLOYEE_ATTENDANCE_META: Record<
  EmployeeAttendanceStatus,
  {
    label: string;
    shortCode: string;
    dot: 'success' | 'warning' | 'info' | 'purple' | 'danger';
    badgeVariant: 'success' | 'warning' | 'default' | 'purple' | 'danger';
    chipClass: string;
    cellClass: string;
  }
> = {
  PRESENT: {
    label: 'На месте',
    shortCode: 'Я',
    dot: 'success',
    badgeVariant: 'success',
    chipClass: 'bg-tint-green text-[var(--text-success)] border-macos-green/30',
    cellClass: 'bg-tint-green text-[var(--text-success)]',
  },
  LATE: {
    label: 'Опоздал',
    shortCode: 'Оп',
    dot: 'warning',
    badgeVariant: 'warning',
    chipClass: 'bg-tint-orange text-[var(--text-warning)] border-macos-orange/30',
    cellClass: 'bg-tint-orange text-[var(--text-warning)]',
  },
  SICK_LEAVE: {
    label: 'Больничный',
    shortCode: 'Б',
    dot: 'info',
    badgeVariant: 'default',
    chipClass: 'bg-tint-blue text-[var(--text-info)] border-macos-blue/30',
    cellClass: 'bg-tint-blue text-[var(--text-info)]',
  },
  VACATION: {
    label: 'Отпуск',
    shortCode: 'От',
    dot: 'purple',
    badgeVariant: 'purple',
    chipClass: 'bg-tint-purple text-accent border-accent/30',
    cellClass: 'bg-tint-purple text-accent',
  },
  ABSENT: {
    label: 'Отсутствует',
    shortCode: 'Н',
    dot: 'danger',
    badgeVariant: 'danger',
    chipClass: 'bg-tint-red text-[var(--text-danger)] border-macos-red/30',
    cellClass: 'bg-tint-red text-[var(--text-danger)]',
  },
};

export interface EmployeeAttendanceRecord {
  id: number;
  employeeId: number;
  date: string;
  status: EmployeeAttendanceStatus;
  hoursWorked: number | null;
  checkInTime: string | null;
  checkOutTime: string | null;
  notes: string | null;
  markedBy?: { id: number; firstName: string; lastName: string } | null;
  updatedAt?: string;
}

export interface DailyEmployeeAttendanceRow {
  employee: {
    id: number;
    firstName: string;
    lastName: string;
    middleName?: string | null;
    position: string;
    rate: number;
    user?: { id: number; role: string } | null;
  };
  attendance: EmployeeAttendanceRecord | null;
  activeOrder: {
    id: number;
    number: string;
    type: OrderType;
    title: string;
    effectiveDate?: string | null;
    endDate?: string | null;
  } | null;
}

export interface DailyEmployeeAttendanceSummary {
  total: number;
  marked: number;
  unmarked: number;
  present: number;
  late: number;
  sickLeave: number;
  vacation: number;
  absent: number;
  attendancePercent: number;
}

export interface DailyEmployeeAttendanceResponse {
  date: string;
  summary: DailyEmployeeAttendanceSummary;
  employees: DailyEmployeeAttendanceRow[];
}

export interface EmployeeAttendanceReportDay {
  date: string;
  dayNumber: number;
  dayOfWeek: number;
  isWeekend: boolean;
}

export interface EmployeeAttendanceReportRow {
  employee: {
    id: number;
    firstName: string;
    lastName: string;
    middleName?: string | null;
    position: string;
    rate: number;
    status: string;
  };
  stats: {
    present: number;
    late: number;
    sickLeave: number;
    vacation: number;
    absent: number;
    markedDays: number;
    totalHours: number;
    attendancePercent: number;
  };
  byDate: Record<
    string,
    {
      status: EmployeeAttendanceStatus;
      hoursWorked: number | null;
      checkInTime: string | null;
      checkOutTime: string | null;
      notes: string | null;
    }
  >;
}

export interface EmployeeAttendanceReportResponse {
  period: {
    from: string;
    to: string;
    month: string;
    workdaysCount: number;
    days: EmployeeAttendanceReportDay[];
  };
  overview: {
    employeeCount: number;
    markedRecords: number;
    present: number;
    late: number;
    sickLeave: number;
    vacation: number;
    absent: number;
    totalHours: number;
    attendancePercent: number;
  };
  dailyTrend: Array<{
    date: string;
    dayNumber: number;
    isWeekend: boolean;
    present: number;
    late: number;
    sickLeave: number;
    vacation: number;
    absent: number;
    totalMarked: number;
  }>;
  rows: EmployeeAttendanceReportRow[];
  attentionList: Array<{
    employee: EmployeeAttendanceReportRow['employee'];
    absent: number;
    late: number;
    sickLeave: number;
    vacation: number;
    attendancePercent: number;
  }>;
}
