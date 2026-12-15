// src/components/schedule/ScheduleDiffModal.tsx
import React, { useState, useMemo } from "react";
import { Modal } from "../Modal";
import { Button } from "../ui/button";
import { toast } from "sonner";
import { api } from "../../lib/api";
import {
  CheckCircle2,
  AlertTriangle,
  PlusCircle,
  MinusCircle,
  RotateCcw,
  Calendar,
  Filter,
  ArrowRight,
  Layers,
  Sparkles,
  ChevronDown,
  Clock,
  UserCheck,
} from "lucide-react";

export interface DiffItem {
  id: string;
  dayOfWeek: number;
  dayName: string;
  timeSlotNumber: number;
  timeRange: string;
  groupName: string;
  status: "ADDED" | "MODIFIED" | "REMOVED" | "UNCHANGED";
  /** 0 — весь класс, 1/2 — подгруппа */
  subgroup?: number;
  existingSlotId?: number;
  oldValue?: {
    subjectName: string;
    teacherName?: string;
    teacherId?: number | null;
    roomName?: string;
    notes?: string;
  };
  newValue?: {
    subjectName: string;
    teacherName?: string;
    teacherId?: number | null;
    teacherSource?: "file" | "current" | "none";
    teacherHint?: string;
    roomName?: string;
    notes?: string;
  };
}

export interface BellPeriodChange {
  number: number;
  startTime: string;
  endTime: string;
  minGrade: number | null;
  maxGrade: number | null;
  status: "NEW" | "CHANGED" | "SAME" | "KEPT";
  old?: { startTime: string; endTime: string; minGrade: number | null; maxGrade: number | null };
}

const gradeRange = (p: { minGrade: number | null; maxGrade: number | null }) =>
  p.minGrade == null && p.maxGrade == null ? "все классы" : `${p.minGrade ?? 1}–${p.maxGrade ?? 11} кл.`;

export interface ScheduleDiffResult {
  stats: {
    totalIncoming: number;
    addedCount: number;
    modifiedCount: number;
    removedCount: number;
    unchangedCount: number;
    affectedDays: number[];
    isSingleDay: boolean;
    bellChangedCount?: number;
    teachers?: {
      fromFile: number;
      fromCurrent: number;
      missing: number;
      unmatchedHints: string[];
    };
  };
  daySummaries: Array<{
    dayOfWeek: number;
    dayName: string;
    changedCount: number;
    totalCount: number;
  }>;
  diffItems: DiffItem[];
  bellSchedule?: {
    coversAllGrades: boolean;
    periods: BellPeriodChange[];
  };
  availableSheets?: string[];
  hiddenSheets?: string[];
  selectedSheet?: string;
}

interface ScheduleDiffModalProps {
  isOpen: boolean;
  onClose: () => void;
  diffResult: ScheduleDiffResult | null;
  onSuccess: () => void;
  onSheetChange?: (sheetName: string) => Promise<void>;
  isChangingSheet?: boolean;
}

export const ScheduleDiffModal: React.FC<ScheduleDiffModalProps> = ({
  isOpen,
  onClose,
  diffResult,
  onSuccess,
  onSheetChange,
  isChangingSheet,
}) => {
  const [onlyChanges, setOnlyChanges] = useState<boolean>(true);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<string>("ALL");
  const [applyScope, setApplyScope] = useState<"AFFECTED_ONLY" | "ALL">(
    diffResult?.stats.isSingleDay ? "AFFECTED_ONLY" : "AFFECTED_ONLY"
  );
  const [isApplying, setIsApplying] = useState<boolean>(false);

  // Список уникальных классов для фильтра
  const groupsList = useMemo(() => {
    if (!diffResult) return [];
    const set = new Set<string>();
    for (const item of diffResult.diffItems) {
      if (item.groupName) set.add(item.groupName);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [diffResult]);

  // Фильтрация элементов diff
  const filteredItems = useMemo(() => {
    if (!diffResult) return [];
    return diffResult.diffItems.filter((item) => {
      if (onlyChanges && item.status === "UNCHANGED") return false;
      if (selectedDay !== null && item.dayOfWeek !== selectedDay) return false;
      if (selectedGroup !== "ALL" && item.groupName !== selectedGroup) return false;
      return true;
    });
  }, [diffResult, onlyChanges, selectedDay, selectedGroup]);

  if (!diffResult) return null;

  const { stats, daySummaries } = diffResult;
  const lessonChanges = stats.addedCount + stats.modifiedCount + stats.removedCount;
  const bellChanges = stats.bellChangedCount ?? 0;
  const totalChanged = lessonChanges + bellChanges;
  const hiddenSheets = new Set(diffResult.hiddenSheets || []);

  // Названия затронутых дней
  const affectedDayNames = stats.affectedDays
    .map((d) => daySummaries.find((s) => s.dayOfWeek === d)?.dayName || `День ${d}`)
    .join(", ");

  const handleApply = async () => {
    try {
      setIsApplying(true);

      const payload = {
        diffItems: diffResult.diffItems,
        applyDays: applyScope === "AFFECTED_ONLY" ? stats.affectedDays : undefined,
      };

      const res = await api.post<{ success: boolean; appliedCount: number; message: string }>(
        "/api/schedule/import/apply",
        payload
      );

      toast.success("Расписание обновлено", {
        description: res.message || `Применено ${res.appliedCount} изменений`,
      });

      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error("Ошибка при сохранении расписания", {
        description: err?.message || "Проверьте соединение или обратитесь к администратору",
      });
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Сравнение расписания (Diff превью)"
      size="2xl"
    >
      <div className="space-y-4 max-h-[80vh] flex flex-col">
        {/* Выбор листа книги Excel (если в файле несколько листов) */}
        {diffResult?.availableSheets && diffResult.availableSheets.length > 1 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-tint-blue/10 border border-macos-blue/25">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-macos-blue/15 text-macos-blue shrink-0">
                <Layers className="w-4 h-4" />
              </div>
              <div>
                <span className="text-xs font-semibold text-text-primary block">
                  Лист книги Excel
                </span>
                <span className="text-[11px] text-text-tertiary">
                  Книга содержит {diffResult.availableSheets.length} листов. Выберите нужный для импорта:
                </span>
              </div>
            </div>

            <div className="relative shrink-0">
              <select
                value={diffResult.selectedSheet || ""}
                onChange={(e) => onSheetChange?.(e.target.value)}
                disabled={isChangingSheet}
                className="appearance-none bg-surface-primary text-text-primary font-semibold text-xs rounded-xl pl-3 pr-8 py-2 border border-macos-blue/30 focus:outline-none focus:ring-2 focus:ring-macos-blue cursor-pointer shadow-sm disabled:opacity-50"
              >
                {diffResult.availableSheets.map((sh) => (
                  <option key={sh} value={sh}>
                    {hiddenSheets.has(sh) ? `${sh} (скрытый лист)` : sh}
                  </option>
                ))}
              </select>
              <ChevronDown className="h-3.5 w-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 text-macos-blue pointer-events-none" />
            </div>
          </div>
        )}

        {/* 1. Bento карточки статистики */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="p-3 rounded-xl bg-fill-quaternary border border-[var(--separator)] flex flex-col">
            <span className="text-[11px] font-medium text-text-tertiary flex items-center gap-1.5">
              <PlusCircle className="w-3.5 h-3.5 text-macos-green" /> Новые уроки
            </span>
            <span className="text-xl font-semibold text-macos-green mt-1">
              +{stats.addedCount}
            </span>
          </div>

          <div className="p-3 rounded-xl bg-fill-quaternary border border-[var(--separator)] flex flex-col">
            <span className="text-[11px] font-medium text-text-tertiary flex items-center gap-1.5">
              <RotateCcw className="w-3.5 h-3.5 text-macos-orange" /> Изменено
            </span>
            <span className="text-xl font-semibold text-macos-orange mt-1">
              ~{stats.modifiedCount}
            </span>
          </div>

          <div className="p-3 rounded-xl bg-fill-quaternary border border-[var(--separator)] flex flex-col">
            <span className="text-[11px] font-medium text-text-tertiary flex items-center gap-1.5">
              <MinusCircle className="w-3.5 h-3.5 text-macos-red" /> Удалено
            </span>
            <span className="text-xl font-semibold text-macos-red mt-1">
              -{stats.removedCount}
            </span>
          </div>

          <div className="p-3 rounded-xl bg-fill-quaternary border border-[var(--separator)] flex flex-col">
            <span className="text-[11px] font-medium text-text-tertiary flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-text-tertiary" /> Без изменений
            </span>
            <span className="text-xl font-semibold text-text-secondary mt-1">
              {stats.unchangedCount}
            </span>
          </div>
        </div>

        {diffResult.selectedSheet && hiddenSheets.has(diffResult.selectedSheet) && (
          <div className="p-3 rounded-xl bg-macos-orange/10 border border-macos-orange/30 text-[12px] text-text-primary flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-macos-orange shrink-0 mt-0.5" />
            Выбран скрытый лист — обычно это старый черновик. Действующее расписание — видимый лист книги.
          </div>
        )}

        {/* 1.1 Звонки после импорта */}
        {diffResult.bellSchedule && diffResult.bellSchedule.periods.length > 0 && (
          <details className="rounded-xl border border-[var(--separator)] bg-fill-quaternary" open={bellChanges > 0}>
            <summary className="px-3 py-2 cursor-pointer text-[12px] font-semibold text-text-primary flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-macos-blue" />
              Звонки после импорта: {diffResult.bellSchedule.periods.length}
              {bellChanges > 0 ? (
                <span className="text-macos-orange font-medium">· изменится {bellChanges}</span>
              ) : (
                <span className="text-text-tertiary font-normal">· без изменений</span>
              )}
            </summary>
            <div className="px-3 pb-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5 text-[11px]">
              {diffResult.bellSchedule.periods.map((p) => (
                <div
                  key={p.startTime}
                  className={`px-2 py-1.5 rounded-lg border ${
                    p.status === "NEW"
                      ? "border-macos-green/40 bg-macos-green/10"
                      : p.status === "CHANGED"
                      ? "border-macos-orange/40 bg-macos-orange/10"
                      : "border-[var(--separator)] bg-surface-primary"
                  }`}
                >
                  <div className="font-semibold text-text-primary">
                    {p.number}. {p.startTime}–{p.endTime}
                  </div>
                  <div className="text-text-tertiary">
                    {gradeRange(p)}
                    {p.status === "NEW" && " · новый"}
                    {p.status === "KEPT" && " · не в файле"}
                  </div>
                </div>
              ))}
            </div>
            {!diffResult.bellSchedule.coversAllGrades && (
              <p className="px-3 pb-3 text-[11px] text-text-tertiary">
                В файле не все классы школы, поэтому ограничения звонков по классам не меняются.
              </p>
            )}
          </details>
        )}

        {/* 1.2 Учителя */}
        {stats.teachers && (
          <div className="p-3 rounded-xl border border-[var(--separator)] bg-fill-quaternary text-[12px] flex flex-col gap-1">
            <div className="flex items-center gap-2 font-semibold text-text-primary">
              <UserCheck className="w-3.5 h-3.5 text-macos-blue" /> Учителя
            </div>
            <div className="text-text-secondary">
              Из файла: <strong>{stats.teachers.fromFile}</strong> · сохранены из текущего расписания:{" "}
              <strong>{stats.teachers.fromCurrent}</strong> · без учителя: <strong>{stats.teachers.missing}</strong>
            </div>
            {stats.teachers.unmatchedHints.length > 0 && (
              <div className="text-macos-orange">
                Не нашли сотрудников по пометкам в файле: {stats.teachers.unmatchedHints.join(", ")}. Эти уроки будут
                без учителя — назначьте их вручную или заполните отчество в карточке сотрудника.
              </div>
            )}
          </div>
        )}

        {/* 2. Умное уведомление о затронутых днях (Single day / Selective update) */}
        {lessonChanges > 0 && stats.affectedDays.length > 0 && (
          <div className="p-3.5 rounded-xl bg-tint-blue/10 border border-macos-blue/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="p-1.5 rounded-lg bg-macos-blue/15 text-macos-blue mt-0.5">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <p className="text-[13px] font-semibold text-text-primary">
                  {stats.isSingleDay
                    ? `Изменения обнаружены только в 1 дне: ${affectedDayNames}`
                    : `Затронуты дни: ${affectedDayNames}`}
                </p>
                <p className="text-[12px] text-text-secondary mt-0.5">
                  Вы можете применить обновления точечно, не затрагивая остальные дни недели.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 bg-surface-primary p-1 rounded-lg border border-[var(--separator)] shadow-subtle">
              <button
                type="button"
                onClick={() => setApplyScope("AFFECTED_ONLY")}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                  applyScope === "AFFECTED_ONLY"
                    ? "bg-macos-blue text-white shadow-sm"
                    : "text-text-secondary hover:text-text-primary"
                }`}
              >
                Только {stats.isSingleDay ? affectedDayNames : "измененные"}
              </button>
              <button
                type="button"
                onClick={() => setApplyScope("ALL")}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                  applyScope === "ALL"
                    ? "bg-macos-blue text-white shadow-sm"
                    : "text-text-secondary hover:text-text-primary"
                }`}
              >
                Вся неделя
              </button>
            </div>
          </div>
        )}

        {totalChanged === 0 && (
          <div className="p-3 rounded-xl bg-fill-quaternary border border-[var(--separator)] text-center text-text-secondary text-[13px]">
            Расписание и звонки в файле полностью совпадают с текущими. Изменений не требуется.
          </div>
        )}

        {/* 3. Фильтры и тумблеры */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedDay(null)}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-lg transition-colors border ${
                selectedDay === null
                  ? "bg-macos-blue text-white border-macos-blue"
                  : "bg-surface-primary text-text-secondary border-[var(--separator)] hover:bg-fill-quaternary"
              }`}
            >
              Все дни
            </button>
            {daySummaries.map((ds) => (
              <button
                key={ds.dayOfWeek}
                type="button"
                onClick={() => setSelectedDay(ds.dayOfWeek)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-lg transition-colors border flex items-center gap-1.5 ${
                  selectedDay === ds.dayOfWeek
                    ? "bg-macos-blue text-white border-macos-blue"
                    : "bg-surface-primary text-text-secondary border-[var(--separator)] hover:bg-fill-quaternary"
                }`}
              >
                {ds.dayName}
                {ds.changedCount > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[11px] font-bold ${
                      selectedDay === ds.dayOfWeek
                        ? "bg-white/20 text-white"
                        : "bg-macos-orange/15 text-macos-orange"
                    }`}
                  >
                    {ds.changedCount}
                  </span>
                )}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            {/* Выбор класса */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-text-tertiary">Класс:</span>
              <select
                value={selectedGroup}
                onChange={(e) => setSelectedGroup(e.target.value)}
                className="px-2 py-1 text-[11px] font-medium rounded-lg border border-[var(--separator)] bg-surface-primary text-text-primary outline-none"
              >
                <option value="ALL">Все классы</option>
                {groupsList.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            {/* Тумблер Только изменения */}
            <label className="flex items-center gap-1.5 text-[11px] font-medium text-text-secondary cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyChanges}
                onChange={(e) => setOnlyChanges(e.target.checked)}
                className="rounded text-macos-blue focus:ring-0 w-3.5 h-3.5"
              />
              Только изменения
            </label>
          </div>
        </div>

        {/* 4. Таблица сравнения Diff */}
        <div className="border border-[var(--separator)] rounded-xl overflow-hidden flex-1 min-h-[220px] max-h-[380px] overflow-y-auto bg-surface-primary">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead className="sticky top-0 bg-fill-quaternary border-b border-[var(--separator)] z-10">
              <tr>
                <th className="py-2 px-3 font-semibold text-text-tertiary text-[11px] uppercase tracking-wider w-36">
                  День и время
                </th>
                <th className="py-2 px-3 font-semibold text-text-tertiary text-[11px] uppercase tracking-wider w-20">
                  Класс
                </th>
                <th className="py-2 px-3 font-semibold text-text-tertiary text-[11px] uppercase tracking-wider w-28">
                  Статус
                </th>
                <th className="py-2 px-3 font-semibold text-text-tertiary text-[11px] uppercase tracking-wider">
                  Изменение (Было ➔ Станет)
                </th>
                <th className="py-2 px-3 font-semibold text-text-tertiary text-[11px] uppercase tracking-wider w-32">
                  Кабинет / Заметки
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--separator)]">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-text-tertiary text-[12px]">
                    {onlyChanges
                      ? "В выбранных фильтрах нет измененных уроков."
                      : "Нет записей для отображения."}
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  let statusBadge = null;
                  if (item.status === "ADDED") {
                    statusBadge = (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-macos-green/15 text-macos-green">
                        <PlusCircle className="w-3 h-3" /> Новый
                      </span>
                    );
                  } else if (item.status === "MODIFIED") {
                    statusBadge = (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-macos-orange/15 text-macos-orange">
                        <RotateCcw className="w-3 h-3" /> Изменен
                      </span>
                    );
                  } else if (item.status === "REMOVED") {
                    statusBadge = (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-macos-red/15 text-macos-red">
                        <MinusCircle className="w-3 h-3" /> Удален
                      </span>
                    );
                  } else {
                    statusBadge = (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-fill-quaternary text-text-tertiary">
                        Без изм.
                      </span>
                    );
                  }

                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-fill-quaternary/40 transition-colors ${
                        item.status === "MODIFIED"
                          ? "bg-macos-orange/5"
                          : item.status === "ADDED"
                          ? "bg-macos-green/5"
                          : item.status === "REMOVED"
                          ? "bg-macos-red/5"
                          : ""
                      }`}
                    >
                      <td className="py-2.5 px-3">
                        <span className="font-medium text-text-primary">{item.dayName}</span>
                        <div className="text-[11px] text-text-tertiary">{item.timeRange}</div>
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-text-primary">
                        {item.groupName}
                        {item.subgroup ? (
                          <div className="text-[10px] font-medium text-text-tertiary">{item.subgroup} гр.</div>
                        ) : null}
                      </td>
                      <td className="py-2.5 px-3">{statusBadge}</td>
                      <td className="py-2.5 px-3">
                        {item.status === "MODIFIED" && (
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="line-through text-text-tertiary">
                              {item.oldValue?.subjectName}
                            </span>
                            <ArrowRight className="w-3.5 h-3.5 text-macos-orange shrink-0" />
                            <span className="font-semibold text-text-primary">
                              {item.newValue?.subjectName}
                            </span>
                          </div>
                        )}
                        {item.status === "ADDED" && (
                          <span className="font-semibold text-macos-green">
                            +{item.newValue?.subjectName}
                          </span>
                        )}
                        {item.status === "REMOVED" && (
                          <span className="line-through text-macos-red">
                            -{item.oldValue?.subjectName}
                          </span>
                        )}
                        {item.status === "UNCHANGED" && (
                          <span className="text-text-secondary">{item.newValue?.subjectName}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-[11px] text-text-tertiary">
                        {item.newValue?.teacherName ? (
                          <div
                            className="text-text-secondary font-medium"
                            title={item.newValue.teacherSource === "file" ? "Учитель указан в файле" : "Учитель сохранён из текущего расписания"}
                          >
                            {item.newValue.teacherName}
                            {item.newValue.teacherSource === "file" && " · файл"}
                          </div>
                        ) : item.newValue?.teacherHint ? (
                          <div className="text-macos-orange">«{item.newValue.teacherHint}» не найден</div>
                        ) : null}
                        <div>{item.newValue?.roomName || item.oldValue?.roomName || "—"}</div>
                        {item.newValue?.notes && <div className="truncate max-w-[180px]" title={item.newValue.notes}>{item.newValue.notes}</div>}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* 5. Кнопки действий */}
        <div className="flex items-center justify-between pt-2 border-t border-[var(--separator)]">
          <span className="text-[12px] text-text-tertiary">
            Будет применено:{" "}
            <strong className="text-text-primary font-semibold">{lessonChanges} уроков</strong>
            {bellChanges > 0 && (
              <>
                {" "}и <strong className="text-text-primary font-semibold">{bellChanges} звонков</strong>
              </>
            )}
            {lessonChanges > 0 && <> для {applyScope === "AFFECTED_ONLY" ? affectedDayNames : "всей недели"}</>}
          </span>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose} disabled={isApplying}>
              Отмена
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={handleApply}
              disabled={isApplying || totalChanged === 0}
            >
              {isApplying ? "Применение…" : `Применить изменения (${totalChanged})`}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
