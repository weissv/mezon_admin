// src/components/schedule/WeekGrid.tsx
// Неделя класса или учителя: строки — звонки (с переменами между ними), колонки — Пн–Пт.

import { Fragment } from "react";
import { PlusCircle } from "lucide-react";
import { gradeRangeLabel } from "../../lib/schedulePeriods";
import { LessonCell } from "./LessonCell";
import { DAY_NAMES, WEEKDAYS, minutesBetween, type Lesson, type Period } from "./scheduleModel";

export type WeekGridData = Record<number, Record<number, Lesson[]>>;

interface WeekGridProps {
  mode: "class" | "teacher";
  /** Звонки, которые показываем; lessonNumber — номер урока у класса (null в режиме учителя) */
  periods: Array<Period & { lessonNumber: number | null }>;
  grid: WeekGridData;
  groupName?: string;
  today: number;
  nowPeriodId: number | null;
  canEdit: boolean;
  onCellClick?: (day: number, period: Period, parts: Lesson[]) => void;
}

function breakLabel(minutes: number): string {
  if (minutes >= 30) return `обед · ${minutes} мин`;
  if (minutes >= 15) return `большая перемена · ${minutes} мин`;
  return `перемена · ${minutes} мин`;
}

export function WeekGrid({ mode, periods, grid, groupName, today, nowPeriodId, canEdit, onCellClick }: WeekGridProps) {
  return (
    <table className="sch-grid min-w-[880px]">
      <thead>
        <tr>
          <th className="sch-time" style={{ textAlign: "left" }}>
            Урок
          </th>
          {WEEKDAYS.map((day) => (
            <th key={day} className={day === today ? "sch-today" : undefined}>
              {DAY_NAMES[day]}
              {day === today && <span className="sch-today-dot" aria-label="сегодня" />}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {periods.map((period, idx) => {
          const prev = idx > 0 ? periods[idx - 1] : null;
          const gap = prev ? minutesBetween(prev.endTime, period.startTime) : 0;
          return (
            <Fragment key={period.id}>
              {gap > 0 && (
                <tr className="sch-break">
                  <td>
                    {prev!.endTime}–{period.startTime}
                  </td>
                  <td colSpan={WEEKDAYS.length}>{breakLabel(gap)}</td>
                </tr>
              )}
              <tr>
                <td className="sch-time">
                  <div className="sch-time__num">
                    {period.lessonNumber ? `${period.lessonNumber} урок` : `${period.startTime}`}
                  </div>
                  <div className="sch-time__range">
                    {period.lessonNumber ? `${period.startTime}–${period.endTime}` : `до ${period.endTime}`}
                  </div>
                  {mode === "teacher" && gradeRangeLabel(period) && (
                    <div className="sch-time__note">{gradeRangeLabel(period)}</div>
                  )}
                </td>
                {WEEKDAYS.map((day) => {
                  const parts = grid[day]?.[period.number] || [];
                  const isToday = day === today;
                  const click = canEdit && onCellClick ? () => onCellClick(day, period, parts) : undefined;
                  return (
                    <td key={day} className={isToday ? "sch-today" : undefined}>
                      {parts.length > 0 ? (
                        <LessonCell
                          parts={parts}
                          mode={mode}
                          ownGroupName={groupName}
                          isNow={isToday && nowPeriodId === period.id}
                          onClick={mode === "class" ? click : undefined}
                        />
                      ) : mode === "class" && click ? (
                        <button type="button" className="sch-empty" onClick={click} aria-label="Добавить урок">
                          <PlusCircle size={16} />
                        </button>
                      ) : (
                        <div className="sch-empty sch-empty--static" />
                      )}
                    </td>
                  );
                })}
              </tr>
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}
