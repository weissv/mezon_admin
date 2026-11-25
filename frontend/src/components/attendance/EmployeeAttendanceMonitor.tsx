// src/components/attendance/EmployeeAttendanceMonitor.tsx
// Мониторинг посещаемости сотрудников: журнал дня, месячный табель и аналитика дисциплины
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { toast } from 'sonner';
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileText,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { Modal, ModalActions, ModalSection } from '../Modal';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/button';
import { EmptyListState, ErrorState } from '../ui/EmptyState';
import { Input } from '../ui/input';
import { LoadingCard, SkeletonTable } from '../ui/LoadingState';
import { employeeAttendanceApi } from '../../lib/attendance-api';
import {
  EMPLOYEE_ATTENDANCE_META,
  EMPLOYEE_ATTENDANCE_ORDER,
  type DailyEmployeeAttendanceResponse,
  type DailyEmployeeAttendanceRow,
  type EmployeeAttendanceReportResponse,
  type EmployeeAttendanceStatus,
} from '../../types/attendance';

type SubTab = 'daily' | 'timesheet' | 'analytics';

function toLocalIsoDate(d: Date = new Date()): string {
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().split('T')[0];
}

function toLocalMonth(d: Date = new Date()): string {
  return toLocalIsoDate(d).slice(0, 7);
}

const dayLabel = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
const monthLabel = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' });

interface CellEditTarget {
  employeeId: number;
  employeeName: string;
  position: string;
  rate: number;
  date: string;
  status: EmployeeAttendanceStatus;
  hoursWorked: string;
  checkInTime: string;
  checkOutTime: string;
  notes: string;
  hasExisting: boolean;
}

export function EmployeeAttendanceMonitor() {
  const today = toLocalIsoDate();
  const [subTab, setSubTab] = useState<SubTab>('daily');

  // ── Состояние «Журнал дня» ──
  const [date, setDate] = useState(today);
  const [dailySearch, setDailySearch] = useState('');
  const [dailyStatusFilter, setDailyStatusFilter] = useState<EmployeeAttendanceStatus | 'UNMARKED' | ''>('');
  const [dailyData, setDailyData] = useState<DailyEmployeeAttendanceResponse | null>(null);
  const [dailyLoading, setDailyLoading] = useState(true);
  const [dailyError, setDailyError] = useState<string | null>(null);
  const [bulkSaving, setBulkSaving] = useState(false);

  // ── Состояние «Табель и Мониторинг» ──
  const [month, setMonth] = useState(toLocalMonth());
  const [reportSearch, setReportSearch] = useState('');
  const [reportData, setReportData] = useState<EmployeeAttendanceReportResponse | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  // ── Модалка детального редактирования дня ──
  const [editTarget, setEditTarget] = useState<CellEditTarget | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  const loadDaily = useCallback(async () => {
    setDailyLoading(true);
    setDailyError(null);
    try {
      const res = await employeeAttendanceApi.getDaily({ date });
      setDailyData(res);
    } catch (err: any) {
      setDailyError(err?.message || 'Не удалось загрузить посещаемость сотрудников');
    } finally {
      setDailyLoading(false);
    }
  }, [date]);

  const loadReport = useCallback(async () => {
    setReportLoading(true);
    setReportError(null);
    try {
      const res = await employeeAttendanceApi.getReport({ month });
      setReportData(res);
    } catch (err: any) {
      setReportError(err?.message || 'Не удалось загрузить табель и статистику');
    } finally {
      setReportLoading(false);
    }
  }, [month]);

  useEffect(() => {
    if (subTab === 'daily') void loadDaily();
    else void loadReport();
  }, [subTab, loadDaily, loadReport]);

  const filteredDailyRows = useMemo(() => {
    const rows = dailyData?.employees ?? [];
    return rows.filter((row) => {
      if (dailyStatusFilter === 'UNMARKED' && row.attendance) return false;
      if (dailyStatusFilter && dailyStatusFilter !== 'UNMARKED' && row.attendance?.status !== dailyStatusFilter) {
        return false;
      }
      if (dailySearch.trim()) {
        const q = dailySearch.trim().toLowerCase();
        const name = `${row.employee.lastName} ${row.employee.firstName} ${row.employee.middleName ?? ''}`.toLowerCase();
        if (!name.includes(q) && !row.employee.position.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [dailyData, dailyStatusFilter, dailySearch]);

  const filteredReportRows = useMemo(() => {
    const rows = reportData?.rows ?? [];
    if (!reportSearch.trim()) return rows;
    const q = reportSearch.trim().toLowerCase();
    return rows.filter((row) => {
      const name = `${row.employee.lastName} ${row.employee.firstName} ${row.employee.middleName ?? ''}`.toLowerCase();
      return name.includes(q) || row.employee.position.toLowerCase().includes(q);
    });
  }, [reportData, reportSearch]);

  const handleQuickMark = async (row: DailyEmployeeAttendanceRow, status: EmployeeAttendanceStatus) => {
    const defaultHours =
      status === 'PRESENT' || status === 'LATE'
        ? row.attendance?.hoursWorked ?? Math.round(8 * (row.employee.rate || 1) * 2) / 2
        : null;

    // Оптимистичное обновление UI
    setDailyData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        employees: prev.employees.map((item) =>
          item.employee.id === row.employee.id
            ? {
                ...item,
                attendance: {
                  id: item.attendance?.id ?? 0,
                  employeeId: row.employee.id,
                  date,
                  status,
                  hoursWorked: defaultHours,
                  checkInTime: item.attendance?.checkInTime ?? (status === 'PRESENT' ? '08:30' : null),
                  checkOutTime: item.attendance?.checkOutTime ?? null,
                  notes: item.attendance?.notes ?? null,
                },
              }
            : item
        ),
      };
    });

    try {
      await employeeAttendanceApi.mark({
        employeeId: row.employee.id,
        date,
        status,
        hoursWorked: defaultHours,
        checkInTime: row.attendance?.checkInTime ?? (status === 'PRESENT' ? '08:30' : null),
      });
      void loadDaily();
    } catch (err: any) {
      toast.error('Не удалось сохранить отметку', { description: err?.message });
      void loadDaily();
    }
  };

  const handleMarkRestPresent = async () => {
    if (!dailyData?.summary.unmarked) return;
    setBulkSaving(true);
    try {
      const res = await employeeAttendanceApi.bulkMark({
        date,
        markUnmarkedAs: 'PRESENT',
        defaultHours: 8,
      });
      toast.success(`Отмечено на месте: ${res.updatedCount} сотр.`);
      await loadDaily();
    } catch (err: any) {
      toast.error('Ошибка массовой отметки', { description: err?.message });
    } finally {
      setBulkSaving(false);
    }
  };

  const openEditForRow = (row: DailyEmployeeAttendanceRow) => {
    const att = row.attendance;
    const defaultStatus: EmployeeAttendanceStatus = att?.status ?? 'PRESENT';
    setEditTarget({
      employeeId: row.employee.id,
      employeeName: `${row.employee.lastName} ${row.employee.firstName}`.trim(),
      position: row.employee.position,
      rate: row.employee.rate,
      date,
      status: defaultStatus,
      hoursWorked: att?.hoursWorked != null ? String(att.hoursWorked) : String(Math.round(8 * (row.employee.rate || 1) * 2) / 2),
      checkInTime: att?.checkInTime ?? (defaultStatus === 'PRESENT' ? '08:30' : ''),
      checkOutTime: att?.checkOutTime ?? '',
      notes: att?.notes ?? '',
      hasExisting: Boolean(att),
    });
  };

  const openEditForCell = (row: EmployeeAttendanceReportResponse['rows'][number], cellDate: string) => {
    const cell = row.byDate[cellDate];
    const defaultStatus: EmployeeAttendanceStatus = cell?.status ?? 'PRESENT';
    setEditTarget({
      employeeId: row.employee.id,
      employeeName: `${row.employee.lastName} ${row.employee.firstName}`.trim(),
      position: row.employee.position,
      rate: row.employee.rate,
      date: cellDate,
      status: defaultStatus,
      hoursWorked: cell?.hoursWorked != null ? String(cell.hoursWorked) : '',
      checkInTime: cell?.checkInTime ?? '',
      checkOutTime: cell?.checkOutTime ?? '',
      notes: cell?.notes ?? '',
      hasExisting: Boolean(cell),
    });
  };

  const handleSaveEdit = async () => {
    if (!editTarget) return;
    setEditSaving(true);
    try {
      await employeeAttendanceApi.mark({
        employeeId: editTarget.employeeId,
        date: editTarget.date,
        status: editTarget.status,
        hoursWorked: editTarget.hoursWorked !== '' ? Number(editTarget.hoursWorked) : null,
        checkInTime: editTarget.checkInTime || null,
        checkOutTime: editTarget.checkOutTime || null,
        notes: editTarget.notes.trim() || null,
      });
      toast.success('Отметка посещаемости сохранена');
      setEditTarget(null);
      if (subTab === 'daily') void loadDaily();
      else void loadReport();
    } catch (err: any) {
      toast.error('Не удалось сохранить отметку', { description: err?.message });
    } finally {
      setEditSaving(false);
    }
  };

  const handleRemoveMark = async () => {
    if (!editTarget) return;
    setEditSaving(true);
    try {
      await employeeAttendanceApi.remove(editTarget.employeeId, editTarget.date);
      toast.success('Отметка снята');
      setEditTarget(null);
      if (subTab === 'daily') void loadDaily();
      else void loadReport();
    } catch (err: any) {
      toast.error('Не удалось снять отметку', { description: err?.message });
    } finally {
      setEditSaving(false);
    }
  };

  const shiftDate = (days: number) => {
    const d = new Date(`${date}T12:00:00`);
    d.setDate(d.getDate() + days);
    setDate(toLocalIsoDate(d));
  };

  const shiftMonth = (delta: number) => {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  };

  const dateTitle = (() => {
    const text = dayLabel.format(new Date(`${date}T12:00:00`));
    return text.charAt(0).toUpperCase() + text.slice(1);
  })();

  const monthTitle = (() => {
    const [y, m] = month.split('-').map(Number);
    const text = monthLabel.format(new Date(Date.UTC(y, m - 1, 15)));
    return text.charAt(0).toUpperCase() + text.slice(1);
  })();

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      await employeeAttendanceApi.exportCsv({ month, search: reportSearch.trim() || undefined });
      toast.success('Табель выгружен в CSV');
    } catch (err: any) {
      toast.error('Ошибка выгрузки', { description: err?.message });
    } finally {
      setExporting(false);
    }
  };

  const summary = dailyData?.summary;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="mezon-tabs" aria-label="Режим мониторинга сотрудников">
          <button
            type="button"
            className={clsx('mezon-tab', subTab === 'daily' && 'mezon-tab--active')}
            onClick={() => setSubTab('daily')}
          >
            <Clock className="h-4 w-4" />
            Журнал дня
          </button>
          <button
            type="button"
            className={clsx('mezon-tab', subTab === 'timesheet' && 'mezon-tab--active')}
            onClick={() => setSubTab('timesheet')}
          >
            <CalendarDays className="h-4 w-4" />
            Табель (Месяц)
          </button>
          <button
            type="button"
            className={clsx('mezon-tab', subTab === 'analytics' && 'mezon-tab--active')}
            onClick={() => setSubTab('analytics')}
          >
            <BarChart3 className="h-4 w-4" />
            Мониторинг
          </button>
        </nav>

        {subTab !== 'daily' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <button type="button" className="mezon-icon-btn" onClick={() => shiftMonth(-1)} aria-label="Предыдущий месяц">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <label className="mezon-rollcall__date">
                <span className="mezon-rollcall__date-text">{monthTitle}</span>
                <input
                  type="month"
                  value={month}
                  onChange={(e) => e.target.value && setMonth(e.target.value)}
                  aria-label="Месяц"
                />
              </label>
              <button type="button" className="mezon-icon-btn" onClick={() => shiftMonth(1)} aria-label="Следующий месяц">
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <Button variant="outline" size="sm" onClick={handleExportCsv} isLoading={exporting}>
              <Download className="h-4 w-4" />
              Экспорт CSV
            </Button>
          </div>
        )}
      </div>

      {/* ────────────────────── 1. ЖУРНАЛ ДНЯ ────────────────────── */}
      {subTab === 'daily' && (
        <div className="space-y-4">
          <section className="mezon-rollcall__head">
            <div className="flex items-center gap-1.5">
              <button type="button" className="mezon-icon-btn" onClick={() => shiftDate(-1)} aria-label="Предыдущий день">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <label className="mezon-rollcall__date">
                <span className="mezon-rollcall__date-text">{dateTitle}</span>
                <input
                  type="date"
                  value={date}
                  max={today}
                  onChange={(e) => e.target.value && setDate(e.target.value)}
                  aria-label="Дата"
                />
              </label>
              <button
                type="button"
                className="mezon-icon-btn"
                onClick={() => shiftDate(1)}
                disabled={date >= today}
                aria-label="Следующий день"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              {date !== today && (
                <Button variant="ghost" size="sm" onClick={() => setDate(today)}>
                  Сегодня
                </Button>
              )}
            </div>

            <div className="mezon-rollcall__stats">
              <div className="min-w-[190px] flex-1">
                <div className="flex items-baseline justify-between text-[12.5px] text-text-secondary">
                  <span>
                    Отмечено <strong className="text-text-primary tabular-nums">{summary?.marked ?? 0}</strong> из{' '}
                    <span className="tabular-nums">{summary?.total ?? 0}</span>
                  </span>
                  <span className="tabular-nums font-medium text-text-primary">
                    {summary?.attendancePercent ?? 0}% на месте
                  </span>
                </div>
                <div className="mezon-rollcall__bar" aria-hidden="true">
                  <span
                    className="mezon-rollcall__bar-present"
                    style={{
                      width: `${summary?.total ? (((summary.present + summary.late) / summary.total) * 100) : 0}%`,
                    }}
                  />
                  <span
                    className="mezon-rollcall__bar-absent"
                    style={{
                      width: `${summary?.total ? (((summary.absent + summary.sickLeave + summary.vacation) / summary.total) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>
              <Button
                size="sm"
                onClick={handleMarkRestPresent}
                disabled={!summary?.unmarked || bulkSaving || dailyLoading}
                isLoading={bulkSaving}
              >
                <CheckCheck className="h-4 w-4" />
                {summary?.unmarked
                  ? `Остальные ${summary.unmarked} на месте`
                  : 'Все отмечены'}
              </Button>
            </div>
          </section>

          {summary && (
            <dl className="mezon-stats">
              <div className="mezon-stat mezon-stat--accent">
                <dt className="mezon-stat__label">На месте</dt>
                <dd className="mezon-stat__value">{summary.present}</dd>
              </div>
              <div className="mezon-stat">
                <dt className="mezon-stat__label">Опоздали</dt>
                <dd className="mezon-stat__value">{summary.late}</dd>
              </div>
              <div className="mezon-stat">
                <dt className="mezon-stat__label">Больничный</dt>
                <dd className="mezon-stat__value">{summary.sickLeave}</dd>
              </div>
              <div className="mezon-stat">
                <dt className="mezon-stat__label">Отпуск</dt>
                <dd className="mezon-stat__value">{summary.vacation}</dd>
              </div>
              <div className="mezon-stat">
                <dt className="mezon-stat__label">Отсутствуют</dt>
                <dd className="mezon-stat__value">{summary.absent}</dd>
              </div>
              <div className="mezon-stat">
                <dt className="mezon-stat__label">Не отмечены</dt>
                <dd className="mezon-stat__value">{summary.unmarked}</dd>
              </div>
            </dl>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="mezon-filter-chips" role="group" aria-label="Фильтр по статусу">
              <button
                type="button"
                aria-pressed={dailyStatusFilter === ''}
                onClick={() => setDailyStatusFilter('')}
                className={clsx('mezon-filter-chip', dailyStatusFilter === '' && 'mezon-filter-chip--active')}
              >
                Все
                <span className="mezon-filter-chip__count">{summary?.total ?? 0}</span>
              </button>
              <button
                type="button"
                aria-pressed={dailyStatusFilter === 'UNMARKED'}
                onClick={() => setDailyStatusFilter(dailyStatusFilter === 'UNMARKED' ? '' : 'UNMARKED')}
                className={clsx('mezon-filter-chip', dailyStatusFilter === 'UNMARKED' && 'mezon-filter-chip--active')}
              >
                Не отмечены
                <span className="mezon-filter-chip__count">{summary?.unmarked ?? 0}</span>
              </button>
              {EMPLOYEE_ATTENDANCE_ORDER.map((st) => {
                const meta = EMPLOYEE_ATTENDANCE_META[st];
                const count =
                  st === 'PRESENT'
                    ? summary?.present ?? 0
                    : st === 'LATE'
                      ? summary?.late ?? 0
                      : st === 'SICK_LEAVE'
                        ? summary?.sickLeave ?? 0
                        : st === 'VACATION'
                          ? summary?.vacation ?? 0
                          : summary?.absent ?? 0;
                const active = dailyStatusFilter === st;
                return (
                  <button
                    key={st}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDailyStatusFilter(active ? '' : st)}
                    className={clsx('mezon-filter-chip', active && 'mezon-filter-chip--active')}
                  >
                    <span className={`mezon-filter-chip__dot mezon-filter-chip__dot--${meta.dot}`} />
                    {meta.label}
                    <span className="mezon-filter-chip__count">{count}</span>
                  </button>
                );
              })}
            </div>

            <div className="mezon-input-shell min-w-[250px]">
              <Search className="mezon-input-shell__icon h-4 w-4" />
              <Input
                value={dailySearch}
                onChange={(e) => setDailySearch(e.target.value)}
                placeholder="ФИО или должность"
              />
            </div>
          </div>

          {dailyError && <ErrorState message={dailyError} onRetry={loadDaily} className="py-4" />}

          {dailyLoading ? (
            <SkeletonTable rows={6} columns={4} />
          ) : filteredDailyRows.length === 0 ? (
            <div className="mezon-card">
              <EmptyListState
                title="Сотрудники не найдены"
                description="По выбранному фильтру или поиску нет активных сотрудников."
                className="py-10"
              />
            </div>
          ) : (
            <div className="space-y-2">
              {filteredDailyRows.map((row, idx) => {
                const emp = row.employee;
                const att = row.attendance;
                const currentStatus = att?.status ?? null;
                return (
                  <div
                    key={emp.id}
                    className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-xl border border-border-card bg-surface-primary px-4 py-3 hover:border-border-strong transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-6 text-right text-[12px] tabular-nums text-text-quaternary shrink-0">
                        {idx + 1}
                      </span>
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-tint text-[12px] font-semibold text-accent">
                        {(emp.lastName?.[0] ?? '') + (emp.firstName?.[0] ?? '')}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={`/employees?viewId=${emp.id}`}
                            className="truncate font-medium text-[13.5px] text-text-primary hover:text-accent hover:underline"
                          >
                            {emp.lastName} {emp.firstName} {emp.middleName ?? ''}
                          </Link>
                          {row.activeOrder && (
                            <Link
                              to={`/employees?viewId=${emp.id}&tab=orders`}
                              className="inline-flex items-center gap-1 rounded-md bg-tint-purple px-2 py-0.5 text-[11px] font-medium text-accent hover:opacity-80"
                              title={row.activeOrder.title}
                            >
                              <FileText className="h-3 w-3" />
                              Приказ №{row.activeOrder.number}
                            </Link>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[12px] text-text-tertiary">
                          <span>{emp.position}</span>
                          <span>· ставка {emp.rate}</span>
                          {att?.checkInTime && (
                            <span className="text-text-secondary">
                              · вход {att.checkInTime}
                              {att.checkOutTime ? `–${att.checkOutTime}` : ''}
                            </span>
                          )}
                          {att?.hoursWorked != null && <span className="text-text-secondary">· {att.hoursWorked} ч</span>}
                          {att?.notes && <span className="italic truncate max-w-[200px]">· {att.notes}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {EMPLOYEE_ATTENDANCE_ORDER.map((st) => {
                        const meta = EMPLOYEE_ATTENDANCE_META[st];
                        const active = currentStatus === st;
                        return (
                          <button
                            key={st}
                            type="button"
                            aria-pressed={active}
                            onClick={() => handleQuickMark(row, st)}
                            className={clsx(
                              'rounded-lg border px-2.5 py-1 text-[12px] font-medium transition-all cursor-pointer',
                              active
                                ? meta.chipClass
                                : 'border-border-card bg-bg-inset text-text-secondary hover:bg-fill-quaternary hover:text-text-primary'
                            )}
                          >
                            {meta.label}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => openEditForRow(row)}
                        className="ml-1 inline-flex h-7 w-7 items-center justify-center rounded-lg border border-border-card text-text-tertiary hover:bg-fill-quaternary hover:text-text-primary cursor-pointer"
                        title="Указать время прихода/ухода, часы и примечание"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ────────────────────── 2. ТАБЕЛЬ (МЕСЯЦ) ────────────────────── */}
      {subTab === 'timesheet' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              {EMPLOYEE_ATTENDANCE_ORDER.map((st) => {
                const meta = EMPLOYEE_ATTENDANCE_META[st];
                return (
                  <span key={st} className={clsx('inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium', meta.chipClass)}>
                    <strong>{meta.shortCode}</strong> — {meta.label}
                  </span>
                );
              })}
            </div>
            <div className="mezon-input-shell min-w-[230px]">
              <Search className="mezon-input-shell__icon h-4 w-4" />
              <Input
                value={reportSearch}
                onChange={(e) => setReportSearch(e.target.value)}
                placeholder="Поиск сотрудника"
              />
            </div>
          </div>

          {reportError && <ErrorState message={reportError} onRetry={loadReport} className="py-4" />}

          {reportLoading && !reportData ? (
            <LoadingCard message="Строим табель за месяц…" height={240} />
          ) : reportData && filteredReportRows.length === 0 ? (
            <div className="mezon-card">
              <EmptyListState title="Нет данных за период" description="Измените поиск или отметьте посещаемость в журнале дня." className="py-10" />
            </div>
          ) : reportData ? (
            <div className="overflow-x-auto rounded-[14px] border border-border-card bg-surface-primary shadow-card mezon-scrollbar">
              <table className="w-full border-collapse text-[12px]">
                <thead>
                  <tr className="border-b border-separator bg-bg-inset text-text-tertiary">
                    <th className="sticky left-0 z-10 min-w-[210px] border-r border-separator bg-bg-inset px-3 py-2 text-left font-semibold text-text-primary">
                      Сотрудник
                    </th>
                    {reportData.period.days.map((d) => (
                      <th
                        key={d.date}
                        className={clsx(
                          'min-w-[30px] px-1 py-2 text-center font-medium tabular-nums',
                          d.isWeekend && 'bg-fill-quaternary text-text-quaternary'
                        )}
                        title={d.date}
                      >
                        {d.dayNumber}
                      </th>
                    ))}
                    <th className="border-l border-separator px-2 py-2 text-right font-semibold">Я</th>
                    <th className="px-2 py-2 text-right font-semibold">Оп</th>
                    <th className="px-2 py-2 text-right font-semibold">Б/От</th>
                    <th className="px-2 py-2 text-right font-semibold">Н</th>
                    <th className="px-2 py-2 text-right font-semibold">Часы</th>
                    <th className="px-2.5 py-2 text-right font-semibold">%</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReportRows.map((row) => (
                    <tr key={row.employee.id} className="border-b border-separator last:border-0 hover:bg-fill-quaternary/50">
                      <td className="sticky left-0 z-10 border-r border-separator bg-surface-primary px-3 py-2">
                        <p className="truncate font-medium text-text-primary max-w-[200px]">
                          {row.employee.lastName} {row.employee.firstName}
                        </p>
                        <p className="truncate text-[11px] text-text-tertiary max-w-[200px]">{row.employee.position}</p>
                      </td>
                      {reportData.period.days.map((d) => {
                        const cell = row.byDate[d.date];
                        const meta = cell ? EMPLOYEE_ATTENDANCE_META[cell.status] : null;
                        return (
                          <td
                            key={d.date}
                            className={clsx('p-0.5 text-center', d.isWeekend && 'bg-fill-quaternary/60')}
                          >
                            <button
                              type="button"
                              onClick={() => openEditForCell(row, d.date)}
                              title={
                                cell
                                  ? `${meta?.label}${cell.checkInTime ? ` (${cell.checkInTime})` : ''}${cell.notes ? ` · ${cell.notes}` : ''}`
                                  : `Поставить отметку за ${d.date}`
                              }
                              className={clsx(
                                'flex h-7 w-7 mx-auto items-center justify-center rounded-md text-[11px] font-semibold transition-opacity hover:opacity-80 cursor-pointer',
                                meta ? meta.cellClass : 'text-text-quaternary hover:bg-fill-tertiary'
                              )}
                            >
                              {meta ? meta.shortCode : '·'}
                            </button>
                          </td>
                        );
                      })}
                      <td className="border-l border-separator px-2 py-2 text-right font-semibold tabular-nums text-[var(--text-success)]">
                        {row.stats.present}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-[var(--text-warning)]">{row.stats.late}</td>
                      <td className="px-2 py-2 text-right tabular-nums text-text-secondary">
                        {row.stats.sickLeave + row.stats.vacation}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-[var(--text-danger)]">{row.stats.absent}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{row.stats.totalHours}</td>
                      <td className="px-2.5 py-2 text-right font-semibold tabular-nums">{row.stats.attendancePercent}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      )}

      {/* ────────────────────── 3. МОНИТОРИНГ ────────────────────── */}
      {subTab === 'analytics' && (
        <div className="space-y-4">
          {reportError && <ErrorState message={reportError} onRetry={loadReport} className="py-4" />}

          {reportLoading && !reportData ? (
            <LoadingCard message="Собираем аналитику дисциплины…" height={240} />
          ) : reportData ? (
            <>
              <dl className="mezon-stats">
                <div className="mezon-stat mezon-stat--accent">
                  <dt className="mezon-stat__label">Явка за период</dt>
                  <dd className="mezon-stat__value">{reportData.overview.attendancePercent}%</dd>
                </div>
                <div className="mezon-stat">
                  <dt className="mezon-stat__label">Отработано часов</dt>
                  <dd className="mezon-stat__value">{reportData.overview.totalHours}</dd>
                </div>
                <div className="mezon-stat">
                  <dt className="mezon-stat__label">Опоздания</dt>
                  <dd className="mezon-stat__value">{reportData.overview.late}</dd>
                </div>
                <div className="mezon-stat">
                  <dt className="mezon-stat__label">Больничный / Отпуск</dt>
                  <dd className="mezon-stat__value">
                    {reportData.overview.sickLeave + reportData.overview.vacation}
                  </dd>
                </div>
                <div className="mezon-stat">
                  <dt className="mezon-stat__label">Отсутствия</dt>
                  <dd className="mezon-stat__value">{reportData.overview.absent}</dd>
                </div>
              </dl>

              <div className="grid gap-4 lg:grid-cols-2">
                <section className="rounded-[14px] border border-border-card bg-surface-primary p-5 shadow-card">
                  <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-text-primary">
                    Динамика посещаемости по дням
                  </h3>
                  <p className="mt-0.5 text-[12.5px] text-text-tertiary">
                    Количество сотрудников «На месте» и «Опоздали» по дням месяца
                  </p>
                  <div className="mt-4">
                    <DailyTrendChart trend={reportData.dailyTrend} totalEmployees={reportData.overview.employeeCount} />
                  </div>
                </section>

                <section className="rounded-[14px] border border-border-card bg-surface-primary p-5 shadow-card">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-text-primary">
                        Требуют внимания
                      </h3>
                      <p className="mt-0.5 text-[12.5px] text-text-tertiary">
                        Сотрудники с прогулами или 2+ опозданиями за выбранный месяц
                      </p>
                    </div>
                    <AlertTriangle className="h-5 w-5 text-macos-orange shrink-0" />
                  </div>

                  <div className="mt-4 space-y-2">
                    {reportData.attentionList.length === 0 ? (
                      <p className="py-8 text-center text-[13px] text-text-tertiary">
                        Нарушений дисциплины за период не зафиксировано 👌
                      </p>
                    ) : (
                      reportData.attentionList.slice(0, 8).map((item) => (
                        <div
                          key={item.employee.id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-border-card bg-bg-inset px-3.5 py-2.5"
                        >
                          <div className="min-w-0">
                            <Link
                              to={`/employees?viewId=${item.employee.id}`}
                              className="truncate font-medium text-[13px] text-text-primary hover:text-accent hover:underline"
                            >
                              {item.employee.lastName} {item.employee.firstName}
                            </Link>
                            <p className="truncate text-[11.5px] text-text-tertiary">{item.employee.position}</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {item.absent > 0 && <Badge variant="danger">Прогулы: {item.absent}</Badge>}
                            {item.late > 0 && <Badge variant="warning">Опозд.: {item.late}</Badge>}
                            <span className="text-[12px] font-semibold tabular-nums text-text-secondary">
                              {item.attendancePercent}%
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>

              <section className="rounded-[14px] border border-border-card bg-surface-primary p-5 shadow-card">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                  <div>
                    <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-text-primary">
                      Сводка по сотрудникам
                    </h3>
                    <p className="text-[12.5px] text-text-tertiary">
                      Отработанные дни, часы, опоздания и процент явки
                    </p>
                  </div>
                  <div className="mezon-input-shell min-w-[230px]">
                    <Search className="mezon-input-shell__icon h-4 w-4" />
                    <Input
                      value={reportSearch}
                      onChange={(e) => setReportSearch(e.target.value)}
                      placeholder="Поиск сотрудника"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-[13px]">
                    <thead>
                      <tr className="border-b border-separator text-left text-[12px] text-text-tertiary">
                        <th className="py-2 pr-3 font-medium">Сотрудник</th>
                        <th className="py-2 px-2 text-right font-medium">На месте</th>
                        <th className="py-2 px-2 text-right font-medium">Опоздал</th>
                        <th className="py-2 px-2 text-right font-medium">Больничный</th>
                        <th className="py-2 px-2 text-right font-medium">Отпуск</th>
                        <th className="py-2 px-2 text-right font-medium">Отсутствовал</th>
                        <th className="py-2 px-2 text-right font-medium">Часы</th>
                        <th className="py-2 pl-2 text-right font-medium">Явка %</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredReportRows.map((row) => (
                        <tr key={row.employee.id} className="border-b border-separator last:border-0">
                          <td className="py-2 pr-3">
                            <Link
                              to={`/employees?viewId=${row.employee.id}`}
                              className="font-medium text-text-primary hover:text-accent hover:underline"
                            >
                              {row.employee.lastName} {row.employee.firstName}
                            </Link>
                            <span className="ml-2 text-[12px] text-text-tertiary">{row.employee.position}</span>
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums text-[var(--text-success)] font-medium">
                            {row.stats.present}
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums text-[var(--text-warning)]">
                            {row.stats.late}
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums text-text-secondary">
                            {row.stats.sickLeave}
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums text-text-secondary">
                            {row.stats.vacation}
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums text-[var(--text-danger)]">
                            {row.stats.absent}
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums">{row.stats.totalHours}</td>
                          <td className="py-2 pl-2 text-right font-semibold tabular-nums">
                            {row.stats.attendancePercent}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          ) : null}
        </div>
      )}

      {/* ────────────────────── МОДАЛКА РЕДАКТИРОВАНИЯ ДНЯ ────────────────────── */}
      <Modal
        isOpen={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={editTarget ? editTarget.employeeName : 'Отметка'}
        eyebrow={editTarget ? `${editTarget.position} · ${editTarget.date}` : undefined}
        icon={<Clock className="h-5 w-5" />}
        size="md"
        footer={
          <ModalActions>
            {editTarget?.hasExisting && (
              <Button variant="ghost" onClick={handleRemoveMark} disabled={editSaving} className="mr-auto text-[var(--text-danger)]">
                <Trash2 className="h-4 w-4" /> Снять отметку
              </Button>
            )}
            <Button variant="outline" onClick={() => setEditTarget(null)} disabled={editSaving}>
              Отмена
            </Button>
            <Button onClick={handleSaveEdit} isLoading={editSaving}>
              Сохранить
            </Button>
          </ModalActions>
        }
      >
        {editTarget && (
          <ModalSection title="Статус и время работы">
            <div>
              <label className="mezon-form-label">Статус</label>
              <div className="flex flex-wrap gap-1.5">
                {EMPLOYEE_ATTENDANCE_ORDER.map((st) => {
                  const meta = EMPLOYEE_ATTENDANCE_META[st];
                  const active = editTarget.status === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setEditTarget({ ...editTarget, status: st })}
                      className={clsx(
                        'rounded-lg border px-2.5 py-1.5 text-[12.5px] font-medium cursor-pointer',
                        active
                          ? meta.chipClass
                          : 'border-border-card bg-bg-inset text-text-secondary hover:bg-fill-quaternary'
                      )}
                    >
                      {meta.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="mezon-form-label">Приход</label>
                <Input
                  type="time"
                  value={editTarget.checkInTime}
                  onChange={(e) => setEditTarget({ ...editTarget, checkInTime: e.target.value })}
                />
              </div>
              <div>
                <label className="mezon-form-label">Уход</label>
                <Input
                  type="time"
                  value={editTarget.checkOutTime}
                  onChange={(e) => setEditTarget({ ...editTarget, checkOutTime: e.target.value })}
                />
              </div>
              <div>
                <label className="mezon-form-label">Часов</label>
                <Input
                  type="number"
                  step="0.5"
                  min="0"
                  max="24"
                  value={editTarget.hoursWorked}
                  onChange={(e) => setEditTarget({ ...editTarget, hoursWorked: e.target.value })}
                  placeholder="8"
                />
              </div>
            </div>

            <div>
              <label className="mezon-form-label">Примечание</label>
              <Input
                value={editTarget.notes}
                onChange={(e) => setEditTarget({ ...editTarget, notes: e.target.value })}
                placeholder="Например: задержался из-за транспорта / отпросился до обеда"
              />
            </div>
          </ModalSection>
        )}
      </Modal>
    </div>
  );
}

function DailyTrendChart({
  trend,
  totalEmployees,
}: {
  trend: EmployeeAttendanceReportResponse['dailyTrend'];
  totalEmployees: number;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const max = Math.max(1, totalEmployees, ...trend.map((d) => d.totalMarked));
  const hovered = hoverIdx !== null ? trend[hoverIdx] : null;

  if (!trend.length) return <p className="py-6 text-center text-[13px] text-text-tertiary">Нет данных</p>;

  return (
    <div>
      <p className="mb-2 h-5 text-[12.5px] text-text-secondary" aria-live="polite">
        {hovered
          ? `${hovered.date}: на месте ${hovered.present}, опоздали ${hovered.late}, б/о ${hovered.sickLeave + hovered.vacation}, нет ${hovered.absent}`
          : 'Наведите на столбец дня для подробностей'}
      </p>
      <div className="flex h-[150px] items-end gap-[2px] border-b border-separator" aria-hidden="true">
        {trend.map((day, idx) => {
          const onSite = day.present + day.late;
          return (
            <div
              key={day.date}
              className="flex h-full flex-1 cursor-default items-end"
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
            >
              <div
                className={clsx(
                  'w-full rounded-t-[3px] transition-opacity',
                  day.isWeekend ? 'bg-fill-primary' : 'bg-accent',
                  hoverIdx !== null && hoverIdx !== idx && 'opacity-40'
                )}
                style={{ height: `${(onSite / max) * 100}%`, minHeight: onSite ? 3 : 0 }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-text-tertiary">
        <span>{trend[0]?.dayNumber}</span>
        <span>{trend[Math.floor(trend.length / 2)]?.dayNumber}</span>
        <span>{trend[trend.length - 1]?.dayNumber}</span>
      </div>
    </div>
  );
}
