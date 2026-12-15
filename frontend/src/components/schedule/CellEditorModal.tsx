// src/components/schedule/CellEditorModal.tsx
// Редактор ячейки класса: урок всего класса или две подгруппы (у каждой свой предмет, учитель, кабинет).

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { AlertTriangle, Trash2, Users } from "lucide-react";
import { Modal } from "../Modal";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { api, ApiRequestError } from "../../lib/api";
import {
  DAY_NAMES,
  subjectColor,
  type Group,
  type Lesson,
  type Period,
  type Room,
  type Subject,
  type Teacher,
} from "./scheduleModel";

export interface CellTarget {
  group: Group;
  dayOfWeek: number;
  period: Period & { lessonNumber?: number | null };
  parts: Lesson[];
}

interface PartForm {
  subjectId: number;
  teacherId: number;
  roomId: number;
  notes: string;
}

interface Conflict {
  type: string;
  message: string;
}

interface CellEditorModalProps {
  target: CellTarget | null;
  subjects: Subject[];
  teachers: Teacher[];
  rooms: Room[];
  onClose: () => void;
  onSaved: () => void;
}

const emptyPart = (subjects: Subject[]): PartForm => ({
  subjectId: subjects[0]?.id ?? 0,
  teacherId: 0,
  roomId: 0,
  notes: "",
});

const fromLesson = (l: Lesson): PartForm => ({
  subjectId: l.subjectId,
  teacherId: l.teacherId ?? 0,
  roomId: l.roomId ?? 0,
  notes: l.notes ?? "",
});

export function CellEditorModal({ target, subjects, teachers, rooms, onClose, onSaved }: CellEditorModalProps) {
  const [split, setSplit] = useState(false);
  const [parts, setParts] = useState<PartForm[]>([]);
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!target) return;
    const sorted = [...target.parts].sort((a, b) => a.subgroup - b.subgroup);
    const isSplit = sorted.some((p) => p.subgroup > 0);
    setSplit(isSplit);
    if (isSplit) {
      setParts([1, 2].map((sg) => {
        const l = sorted.find((p) => p.subgroup === sg);
        return l ? fromLesson(l) : emptyPart(subjects);
      }));
    } else {
      setParts([sorted[0] ? fromLesson(sorted[0]) : emptyPart(subjects)]);
    }
    setConflicts([]);
  }, [target, subjects]);

  const jointKey = target?.parts.find((p) => p.jointKey)?.jointKey;
  const subjectById = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  if (!target) return null;

  const isNew = target.parts.length === 0;
  const title = `${target.group.name} · ${DAY_NAMES[target.dayOfWeek]}`;
  const when = `${target.period.lessonNumber ? `${target.period.lessonNumber} урок, ` : ""}${target.period.startTime}–${target.period.endTime}`;

  const toggleSplit = (next: boolean) => {
    setConflicts([]);
    setSplit(next);
    setParts((cur) => (next ? [cur[0] ?? emptyPart(subjects), { ...(cur[0] ?? emptyPart(subjects)), teacherId: 0, roomId: 0 }] : [cur[0]]));
  };

  const update = (idx: number, patch: Partial<PartForm>) =>
    setParts((cur) => cur.map((p, i) => (i === idx ? { ...p, ...patch } : p)));

  const save = async () => {
    setSaving(true);
    setConflicts([]);
    try {
      await api.put("/api/schedule/cell", {
        groupId: target.group.id,
        dayOfWeek: target.dayOfWeek,
        timeSlotId: target.period.id,
        parts: parts.map((p) => ({
          subjectId: p.subjectId,
          teacherId: p.teacherId || null,
          roomId: p.roomId || null,
          notes: p.notes.trim() || null,
        })),
      });
      toast.success(isNew ? "Урок добавлен" : "Урок сохранён");
      onSaved();
      onClose();
    } catch (error) {
      const details = error instanceof ApiRequestError ? error.details : undefined;
      if (Array.isArray(details)) {
        setConflicts(details as Conflict[]);
      } else {
        toast.error("Не удалось сохранить", { description: (error as Error)?.message });
      }
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!confirm(`Убрать урок у ${target.group.name} (${DAY_NAMES[target.dayOfWeek]}, ${target.period.startTime})?`)) return;
    setDeleting(true);
    try {
      await api.delete(
        `/api/schedule/cell?groupId=${target.group.id}&dayOfWeek=${target.dayOfWeek}&timeSlotId=${target.period.id}`
      );
      toast.success("Урок убран");
      onSaved();
      onClose();
    } catch (error) {
      toast.error("Не удалось убрать урок", { description: (error as Error)?.message });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal isOpen={Boolean(target)} onClose={onClose} eyebrow="Урок" title={title} description={when} size="lg">
      <div className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="sch-segmented" role="group" aria-label="Состав урока">
            <button type="button" aria-pressed={!split} onClick={() => toggleSplit(false)}>
              Весь класс
            </button>
            <button type="button" aria-pressed={split} onClick={() => toggleSplit(true)}>
              Две подгруппы
            </button>
          </div>
          {jointKey && (
            <span className="sch-joint" title="Совместный урок из школьного расписания">
              <Users size={11} /> Совместно: {jointKey.split("+").join(", ")}
            </span>
          )}
        </div>

        {split && (
          <p className="text-xs text-tertiary">
            Класс делится на две подгруппы: у каждой свой предмет, учитель и кабинет. Например «Английский язык 7/3» —
            группы в каб. 7 и каб. 3, «Плавание/СР» — половина класса плавает, половина на СР.
          </p>
        )}

        {conflicts.length > 0 && (
          <div className="p-3 rounded-[var(--radius-md)] bg-[rgba(204,58,47,0.06)] border border-[rgba(204,58,47,0.15)]">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-macos-red mb-1.5">
              <AlertTriangle size={13} /> Конфликты
            </p>
            <ul className="text-sm text-macos-red space-y-1">
              {conflicts.map((c, i) => (
                <li key={i}>• {c.message}</li>
              ))}
            </ul>
          </div>
        )}

        <div className={split ? "grid grid-cols-1 md:grid-cols-2 gap-3" : ""}>
          {parts.map((part, idx) => (
            <div
              key={idx}
              className="sch-editor-part space-y-3"
              style={{ "--lesson-color": subjectColor(subjectById.get(part.subjectId)) } as CSSProperties}
            >
              <div className="sch-editor-part__title">{split ? `${idx + 1}-я подгруппа` : "Урок"}</div>
              <label className="block">
                <span className="block mb-1 text-sm font-medium">Предмет</span>
                <select
                  className="mezon-field w-full"
                  value={part.subjectId}
                  onChange={(e) => update(idx, { subjectId: Number(e.target.value) })}
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="block mb-1 text-sm font-medium">Учитель</span>
                <select
                  className="mezon-field w-full"
                  value={part.teacherId}
                  onChange={(e) => update(idx, { teacherId: Number(e.target.value) })}
                >
                  <option value={0}>— Не назначен —</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.lastName} {t.firstName}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="block mb-1 text-sm font-medium">Кабинет</span>
                <select
                  className="mezon-field w-full"
                  value={part.roomId}
                  onChange={(e) => update(idx, { roomId: Number(e.target.value) })}
                >
                  <option value={0}>— Не указан —</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="block mb-1 text-sm font-medium">Пояснение</span>
                <Input
                  value={part.notes}
                  onChange={(e) => update(idx, { notes: e.target.value })}
                  placeholder="Например: Дебаты, Всемирная история"
                />
              </label>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between gap-3 pt-2">
          {!isNew ? (
            <Button
              type="button"
              variant="ghost"
              onClick={remove}
              disabled={deleting || saving}
              className="text-macos-red hover:text-macos-red hover:bg-[rgba(204,58,47,0.06)]"
            >
              <Trash2 className="h-4 w-4" />
              {deleting ? "Убираем…" : "Убрать урок"}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Отмена
            </Button>
            <Button type="button" onClick={save} disabled={saving || parts.some((p) => !p.subjectId)}>
              {saving ? "Сохраняем…" : "Сохранить"}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
