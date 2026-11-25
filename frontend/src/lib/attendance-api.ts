// src/lib/attendance-api.ts
// API-клиент для мониторинга посещаемости сотрудников
import { api } from './api';
import type {
  DailyEmployeeAttendanceResponse,
  EmployeeAttendanceRecord,
  EmployeeAttendanceReportResponse,
  EmployeeAttendanceStatus,
} from '../types/attendance';

export const employeeAttendanceApi = {
  getDaily(params: {
    date?: string;
    search?: string;
    position?: string;
    status?: EmployeeAttendanceStatus | 'UNMARKED';
  } = {}): Promise<DailyEmployeeAttendanceResponse> {
    return api.get<DailyEmployeeAttendanceResponse>('/api/attendance/employees/daily', params);
  },

  mark(payload: {
    employeeId: number;
    date: string;
    status: EmployeeAttendanceStatus;
    hoursWorked?: number | null;
    checkInTime?: string | null;
    checkOutTime?: string | null;
    notes?: string | null;
  }): Promise<EmployeeAttendanceRecord> {
    return api.put<EmployeeAttendanceRecord>('/api/attendance/employees/mark', payload);
  },

  bulkMark(payload: {
    date: string;
    markUnmarkedAs?: EmployeeAttendanceStatus;
    defaultHours?: number;
    records?: Array<{
      employeeId: number;
      status: EmployeeAttendanceStatus;
      hoursWorked?: number | null;
      checkInTime?: string | null;
      checkOutTime?: string | null;
      notes?: string | null;
    }>;
  }): Promise<{ date: string; updatedCount: number }> {
    return api.post('/api/attendance/employees/bulk', payload);
  },

  remove(employeeId: number, date: string): Promise<void> {
    return api.delete(`/api/attendance/employees/${employeeId}/${date}`);
  },

  getReport(params: {
    month?: string;
    from?: string;
    to?: string;
    employeeId?: number;
    search?: string;
  } = {}): Promise<EmployeeAttendanceReportResponse> {
    return api.get<EmployeeAttendanceReportResponse>('/api/attendance/employees/report', params);
  },

  async exportCsv(params: { month?: string; from?: string; to?: string; search?: string } = {}): Promise<void> {
    const query = new URLSearchParams();
    if (params.month) query.set('month', params.month);
    if (params.from) query.set('from', params.from);
    if (params.to) query.set('to', params.to);
    if (params.search) query.set('search', params.search);
    const qs = query.toString();
    const blob = await api.download(`/api/attendance/employees/export.csv${qs ? `?${qs}` : ''}`);
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `employee-attendance-${params.month || new Date().toISOString().slice(0, 7)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  },
};
