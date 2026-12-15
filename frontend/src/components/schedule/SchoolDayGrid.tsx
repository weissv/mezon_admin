// src/components/schedule/SchoolDayGrid.tsx
// День школы: все классы на один день, как в бумажном расписании.
// Совместный урок нескольких соседних классов — одна объединённая ячейка, обед ступени — штриховка.

import { Fragment, type ReactNode } from "react";
import { PlusCircle } from "lucide-react";
import { LessonCell } from "./LessonCell";
import {
  gradeOfGroup,
  minutesBetween,
  periodAppliesToGrade,
  type Group,
  type Lesson,
  type Period,
} from "./scheduleModel";

interface SchoolDayGridProps {
  periods: Period[];
  groups: Group[];
  lessons: Lesson[];
  isToday: boolean;
  nowPeriodId: number | null;
  canEdit: boolean;
  onCellClick?: (group: Group, period: Period, parts: Lesson[]) => void;
}

export function SchoolDayGrid({ periods, groups, lessons, isToday, nowPeriodId, canEdit, onCellClick }: SchoolDayGridProps) {
  const byCell = new Map<string, Lesson[]>();
  for (const lesson of lessons) {
    const key = `${lesson.timeSlotId}_${lesson.groupId}`;
    byCell.set(key, [...(byCell.get(key) || []), lesson]);
  }
  for (const list of byCell.values()) list.sort((a, b) => a.subgroup - b.subgroup);

  // Граница ступеней: между последним 4-м и первым 5-м классом
  const stageStart = groups.findIndex((g) => (gradeOfGroup(g) ?? 0) >= 5);

  return (
    <table className="sch-grid sch-day" style={{ minWidth: Math.max(960, 92 + groups.length * 112) }}>
      <thead>
        <tr>
          <th className="sch-time" style={{ textAlign: "left" }}>
            Время
          </th>
          {groups.map((g, i) => (
            <th key={g.id} className={i === stageStart ? "sch-day__stage-gap" : undefined}>
              {g.name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {periods.map((period, pIdx) => {
          const prev = pIdx > 0 ? periods[pIdx - 1] : null;
          const gap = prev ? minutesBetween(prev.endTime, period.startTime) : 0;

          const cells: ReactNode[] = [];
          let i = 0;
          while (i < groups.length) {
            const group = groups[i];
            const applies = periodAppliesToGrade(period, gradeOfGroup(group));
            const parts = byCell.get(`${period.id}_${group.id}`) || [];
            const stageGap = i === stageStart ? " sch-day__stage-gap" : "";

            // Соседние классы с тем же совместным уроком или общим обедом — одна ячейка
            let span = 1;
            if (!applies) {
              while (
                i + span < groups.length &&
                i + span !== stageStart &&
                !periodAppliesToGrade(period, gradeOfGroup(groups[i + span]))
              ) {
                span++;
              }
            } else if (parts.length > 0 && parts.every((p) => p.jointKey)) {
              const same = (g: Group) => {
                const other = byCell.get(`${period.id}_${g.id}`) || [];
                return (
                  other.length === parts.length &&
                  other.every(
                    (o, k) =>
                      o.jointKey === parts[k].jointKey &&
                      o.subgroup === parts[k].subgroup &&
                      o.subjectId === parts[k].subjectId &&
                      (o.roomId ?? null) === (parts[k].roomId ?? null)
                  )
                );
              };
              while (i + span < groups.length && i + span !== stageStart && same(groups[i + span])) span++;
            }

            const click = canEdit && onCellClick && applies ? () => onCellClick(group, period, parts) : undefined;
            cells.push(
              <td key={group.id} colSpan={span} className={stageGap.trim() || undefined}>
                {!applies ? (
                  <div className="sch-lunch">Обед</div>
                ) : parts.length > 0 ? (
                  <LessonCell
                    parts={parts}
                    mode="day"
                    ownGroupName={group.name}
                    isNow={isToday && nowPeriodId === period.id}
                    onClick={click}
                  />
                ) : click ? (
                  <button type="button" className="sch-empty" onClick={click} aria-label={`Добавить урок ${group.name}`}>
                    <PlusCircle size={14} />
                  </button>
                ) : (
                  <div className="sch-empty sch-empty--static" />
                )}
              </td>
            );
            i += span;
          }

          return (
            <Fragment key={period.id}>
              {gap > 0 && (
                <tr className="sch-break">
                  <td>
                    {prev!.endTime}–{period.startTime}
                  </td>
                  <td colSpan={groups.length}>{gap >= 30 ? `перерыв · ${gap} мин` : `перемена · ${gap} мин`}</td>
                </tr>
              )}
              <tr>
                <td className="sch-time">
                  <div className="sch-time__num">{period.startTime}</div>
                  <div className="sch-time__range">до {period.endTime}</div>
                </td>
                {cells}
              </tr>
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}
