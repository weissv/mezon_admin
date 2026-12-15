// src/components/schedule/LessonCell.tsx
// Ячейка сетки: урок всего класса, две подгруппы или совместный урок нескольких классов.

import type { CSSProperties } from "react";
import { Users } from "lucide-react";
import { lessonCaption } from "../../lib/schedulePeriods";
import { groupTag, jointPartners, subjectColor, type Lesson } from "./scheduleModel";

type Mode = "class" | "teacher" | "day";

interface LessonCardProps {
  lesson: Lesson;
  mode: Mode;
  /** Класс, в сетке которого показан урок (чтобы показать «с 1-Б») */
  ownGroupName?: string;
  /** Для режима учителя: все классы этого занятия */
  classes?: string[];
  compact?: boolean;
  /** Не показывать «с 1-Б» на карточке (в ячейке подгрупп это одна общая метка) */
  hideJoint?: boolean;
}

function LessonCard({ lesson, mode, ownGroupName, classes, compact, hideJoint }: LessonCardProps) {
  // У подгрупп заметка — текст всей ячейки («Английский язык 7/3»), он уже виден из карточек
  const caption = lesson.subgroup > 0 ? "" : lessonCaption(lesson);
  const partners = mode === "teacher" || hideJoint ? [] : jointPartners(lesson, ownGroupName);
  const style = { "--lesson-color": subjectColor(lesson.subject) } as CSSProperties;

  return (
    <div className="sch-lesson" style={style} title={lesson.notes || undefined}>
      <div className="sch-lesson__head">
        {lesson.subgroup > 0 && <span className="sch-group-tag">{groupTag(lesson.subgroup)}</span>}
        <div className="sch-lesson__subject">{lesson.subject.name}</div>
      </div>
      {caption && !compact && <div className="sch-lesson__caption">{caption}</div>}
      <div className="sch-lesson__meta">
        {mode === "teacher" && classes && classes.length > 0 && <span>{classes.join(" + ")}</span>}
        {mode !== "teacher" && lesson.teacherName && <span>{lesson.teacherName}</span>}
        {lesson.room?.name && <span className="sch-lesson__room">{lesson.room.name}</span>}
      </div>
      {partners.length > 0 && !compact && (
        <span className="sch-joint" title={`Совместный урок: ${lesson.jointKey?.split("+").join(", ")}`}>
          <Users size={10} /> с {partners.join(", ")}
        </span>
      )}
    </div>
  );
}

interface LessonCellProps {
  parts: Lesson[];
  mode: Mode;
  ownGroupName?: string;
  isNow?: boolean;
  onClick?: () => void;
}

/**
 * Режим класса и дня: части одной ячейки (0 — весь класс, 1 и 2 — подгруппы).
 * Режим учителя: уроки учителя в этот звонок; совместный урок нескольких классов — одна карточка.
 */
export function LessonCell({ parts, mode, ownGroupName, isNow, onClick }: LessonCellProps) {
  const className = `sch-cell${onClick ? " sch-cell--clickable" : ""}${isNow ? " sch-cell--now" : ""}`;

  if (mode === "teacher") {
    const lessons = new Map<string, { lesson: Lesson; classes: string[] }>();
    for (const lesson of parts) {
      const key = lesson.jointKey
        ? `${lesson.jointKey}|${lesson.subgroup}`
        : `${lesson.subjectId}|${lesson.roomId ?? ""}|${lesson.subgroup}|${lesson.groupId}`;
      const label = lesson.groupName || "";
      const entry = lessons.get(key);
      if (entry) entry.classes.push(label);
      else lessons.set(key, { lesson, classes: [label] });
    }
    return (
      <div className={className} onClick={onClick}>
        {[...lessons.values()].map(({ lesson, classes }) => (
          <LessonCard key={lesson.id} lesson={lesson} mode="teacher" classes={classes} />
        ))}
      </div>
    );
  }

  const sorted = [...parts].sort((a, b) => a.subgroup - b.subgroup);
  const split = sorted.length > 1 || (sorted.length === 1 && sorted[0].subgroup > 0);

  return (
    <div
      className={className}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onClick()) : undefined}
    >
      {split ? (
        <div className="sch-split">
          {[1, 2].map((sg) => {
            const lesson = sorted.find((p) => p.subgroup === sg);
            return lesson ? (
              <LessonCard
                key={lesson.id}
                lesson={lesson}
                mode={mode}
                ownGroupName={ownGroupName}
                compact={mode === "day"}
                hideJoint
              />
            ) : (
              <div key={sg} className="sch-empty sch-empty--static" style={{ minHeight: 0 }}>
                <span className="text-[10px]">{sg} гр. — нет урока</span>
              </div>
            );
          })}
        </div>
      ) : (
        <LessonCard lesson={sorted[0]} mode={mode} ownGroupName={ownGroupName} compact={mode === "day"} />
      )}
      {split && mode !== "day" && sorted[0] && jointPartners(sorted[0], ownGroupName).length > 0 && (
        <span className="sch-joint">
          <Users size={10} /> смешанные группы с {jointPartners(sorted[0], ownGroupName).join(", ")}
        </span>
      )}
    </div>
  );
}
