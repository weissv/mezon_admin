// src/components/dashboard/widgets/AttendanceTodayWidget.tsx
import { Link } from 'react-router-dom';
import { Calendar, Users } from 'lucide-react';

interface AttendanceData {
  childrenPresent: number;
  childrenOnMeals: number;
  employeeAttendance: Record<string, number>;
  date: string;
}

const STATUS_CONFIG: Record<string, { label: string; bg: string; text: string; dot: string }> = {
  PRESENT:    { label: 'На месте',    bg: 'bg-tint-green',  text: 'text-[var(--text-success)]', dot: 'bg-macos-green' },
  LATE:       { label: 'Опоздали',    bg: 'bg-tint-orange', text: 'text-[var(--text-warning)]', dot: 'bg-macos-orange' },
  SICK_LEAVE: { label: 'Больничный',  bg: 'bg-tint-blue',   text: 'text-[var(--text-info)]',    dot: 'bg-macos-blue' },
  VACATION:   { label: 'Отпуск',      bg: 'bg-tint-purple', text: 'text-accent',                dot: 'bg-accent' },
  ABSENT:     { label: 'Отсутствует', bg: 'bg-tint-red',    text: 'text-[var(--text-danger)]',  dot: 'bg-macos-red' },
};

export default function AttendanceTodayWidget({ data }: { data: AttendanceData | undefined }) {
  if (!data) return null;

  const employeeAttendance = data.employeeAttendance ?? {};
  const totalEmployees = Object.values(employeeAttendance).reduce((sum, val) => sum + val, 0);
  const presentEmployees = (employeeAttendance.PRESENT ?? 0) + (employeeAttendance.LATE ?? 0);

  return (
    <div className="flex flex-col gap-3.5 h-full">
      {/* Top statistics pair */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="p-3.5 rounded-xl border border-separator flex flex-col justify-between">
          <div className="flex items-center justify-between gap-1 text-text-tertiary">
            <span className="text-[12px] font-medium">Дети</span>
            <Users className="h-3.5 w-3.5 text-macos-blue" />
          </div>
          <div className="mt-1.5">
            <span className="text-[28px] font-semibold text-text-primary leading-none tabular-nums">
              {data.childrenPresent ?? 0}
            </span>
            <p className="text-[11px] text-text-secondary mt-1">присутствуют сегодня</p>
          </div>
        </div>

        <div className="p-3.5 rounded-xl border border-separator flex flex-col justify-between">
          <div className="flex items-center justify-between gap-1 text-text-tertiary">
            <span className="text-[12px] font-medium">Питание</span>
            <Calendar className="h-3.5 w-3.5 text-macos-orange" />
          </div>
          <div className="mt-1.5">
            <span className="text-[28px] font-semibold text-text-primary leading-none tabular-nums">
              {data.childrenOnMeals ?? 0}
            </span>
            <p className="text-[11px] text-text-secondary mt-1">на питании в столовой</p>
          </div>
        </div>
      </div>

      {/* Staff Attendance Section */}
      <div className="p-3.5 rounded-xl border border-separator flex-1 flex flex-col">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-semibold text-text-primary">Персонал</span>
            <Link to="/attendance?tab=employees" className="text-[11px] font-medium text-accent hover:underline">
              Мониторинг →
            </Link>
          </div>
          {totalEmployees > 0 && (
            <span className="text-[11px] font-medium text-text-tertiary tabular-nums">
              {presentEmployees} из {totalEmployees} на месте
            </span>
          )}
        </div>

        {totalEmployees > 0 && (
          <div className="my-3">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[28px] font-semibold leading-none tabular-nums text-text-primary">
                {Math.round((presentEmployees / totalEmployees) * 100)}%
              </span>
              <span className="text-[12px] text-text-tertiary">сотрудников на месте</span>
            </div>
            <div className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-fill-tertiary" role="img" aria-label="Распределение сотрудников по статусам">
              {Object.entries(employeeAttendance).map(([status, count]) => (
                <span
                  key={status}
                  className={`${(STATUS_CONFIG[status]?.dot) ?? 'bg-text-tertiary'} h-full first:rounded-l-full last:rounded-r-full`}
                  style={{ width: `${(count / totalEmployees) * 100}%` }}
                />
              ))}
            </div>
          </div>
        )}

        {Object.keys(employeeAttendance).length > 0 ? (
          <div className="mt-auto flex flex-wrap gap-2">
            {Object.entries(employeeAttendance).map(([status, count]) => {
              const cfg = STATUS_CONFIG[status] || {
                label: status,
                bg: 'bg-fill-quaternary',
                text: 'text-text-secondary',
                dot: 'bg-text-tertiary',
              };
              return (
                <div
                  key={status}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold ${cfg.bg} ${cfg.text}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
                  <span>{cfg.label}:</span>
                  <span className="tabular-nums font-bold">{count}</span>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-[11px] text-text-tertiary py-1">Нет данных по сотрудникам</p>
        )}
      </div>
    </div>
  );
}
