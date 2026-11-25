// src/pages/AttendancePage.tsx
// Перекличка: выбрать класс и день, отметить, кто пришёл. Каждая отметка сохраняется сразу.
import { useState, useEffect, useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { Check, ChevronLeft, ChevronRight, CheckCheck, GraduationCap, Users, X } from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { api } from "../lib/api";
import { Button } from "../components/ui/button";
import { ErrorState, EmptyListState } from "../components/ui/EmptyState";
import { SkeletonTable } from "../components/ui/LoadingState";
import { PageHeader, PageStack } from "../components/ui/page";
import { EmployeeAttendanceMonitor } from "../components/attendance/EmployeeAttendanceMonitor";

interface Child {
  id: number;
  firstName: string;
  lastName: string;
}

interface Group {
  id: number;
  name: string;
  _count?: { children?: number };
}

type AttendanceState = Map<number, boolean>;

const toIsoDate = (d: Date) => {
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().split("T")[0];
};

const dayLabel = new Intl.DateTimeFormat("ru-RU", { weekday: "long", day: "numeric", month: "long" });

export default function AttendancePage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const canViewEmployees = Boolean(user && ["DEVELOPER", "DIRECTOR", "DEPUTY", "ADMIN"].includes(user.role));
  const activeTab: "children" | "employees" =
    canViewEmployees && searchParams.get("tab") === "employees" ? "employees" : "children";

  const setTab = (next: "children" | "employees") => {
    const nextParams = new URLSearchParams(searchParams);
    if (next === "children") nextParams.delete("tab");
    else nextParams.set("tab", next);
    setSearchParams(nextParams, { replace: true });
  };

  const today = toIsoDate(new Date());
  const [date, setDate] = useState(today);
  const [groups, setGroups] = useState<Group[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string>("");
  const [children, setChildren] = useState<Child[]>([]);
  const [attendance, setAttendance] = useState<AttendanceState>(new Map());
  const [loading, setLoading] = useState(false);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get("/api/groups")
      .then((data) => {
        setGroups(data || []);
        if (data && data.length > 0) {
          setSelectedGroupId(String(data[0].id));
        }
      })
      .catch(() => setError("Не удалось загрузить список классов."));
  }, []);

  useEffect(() => {
    if (!selectedGroupId) {
      setChildren([]);
      return;
    }
    setLoading(true);
    setError(null);
    api
      .get(`/api/children?groupId=${selectedGroupId}&status=ACTIVE&pageSize=200`)
      .then((data) => {
        setChildren(data?.items || []);
        setAttendance(new Map());
      })
      .catch(() => setError("Не удалось загрузить список учеников."))
      .finally(() => setLoading(false));
  }, [selectedGroupId]);

  // Отметки относятся к конкретному дню: при смене даты начинаем с чистого листа
  useEffect(() => {
    setAttendance(new Map());
  }, [date]);

  const save = useCallback(
    async (childId: number, isPresent: boolean) => {
      await api.post("/api/attendance", { date, childId, isPresent, clubId: null });
    },
    [date]
  );

  const handleSetPresence = useCallback(
    async (childId: number, isPresent: boolean) => {
      setAttendance((prev) => new Map(prev).set(childId, isPresent));
      try {
        await save(childId, isPresent);
      } catch {
        const child = children.find((c) => c.id === childId);
        setError(`Не удалось сохранить отметку${child ? ` для ${child.lastName} ${child.firstName}` : ""}. Попробуйте ещё раз.`);
        setAttendance((prev) => {
          const next = new Map(prev);
          next.delete(childId);
          return next;
        });
      }
    },
    [children, save]
  );

  const unmarked = useMemo(() => children.filter((c) => !attendance.has(c.id)), [children, attendance]);
  const presentCount = useMemo(() => Array.from(attendance.values()).filter(Boolean).length, [attendance]);
  const absentCount = attendance.size - presentCount;
  const progress = children.length ? Math.round((attendance.size / children.length) * 100) : 0;

  const markRestPresent = async () => {
    if (unmarked.length === 0) return;
    setBulkSaving(true);
    setAttendance((prev) => {
      const next = new Map(prev);
      unmarked.forEach((c) => next.set(c.id, true));
      return next;
    });
    const results = await Promise.allSettled(unmarked.map((c) => save(c.id, true)));
    const failed = unmarked.filter((_, i) => results[i].status === "rejected");
    if (failed.length) {
      setError(`Не удалось сохранить ${failed.length} отметок. Отметьте их вручную.`);
      setAttendance((prev) => {
        const next = new Map(prev);
        failed.forEach((c) => next.delete(c.id));
        return next;
      });
    }
    setBulkSaving(false);
  };

  const shiftDate = (days: number) => {
    const d = new Date(`${date}T12:00:00`);
    d.setDate(d.getDate() + days);
    setDate(toIsoDate(d));
  };

  const dateTitle = (() => {
    const text = dayLabel.format(new Date(`${date}T12:00:00`));
    return text.charAt(0).toUpperCase() + text.slice(1);
  })();

  return (
    <PageStack>
      <PageHeader
        title="Посещаемость"
        description={
          activeTab === "employees"
            ? "Ежедневная отметка, табель и мониторинг дисциплины сотрудников."
            : "Отметьте, кто пришёл. Каждая отметка сохраняется сразу."
        }
      />

      {canViewEmployees && (
        <nav className="mezon-tabs" aria-label="Контур посещаемости">
          <button
            type="button"
            className={clsx("mezon-tab", activeTab === "children" && "mezon-tab--active")}
            onClick={() => setTab("children")}
          >
            <GraduationCap className="h-4 w-4" />
            Ученики
          </button>
          <button
            type="button"
            className={clsx("mezon-tab", activeTab === "employees" && "mezon-tab--active")}
            onClick={() => setTab("employees")}
          >
            <Users className="h-4 w-4" />
            Сотрудники
          </button>
        </nav>
      )}

      {activeTab === "employees" ? (
        <EmployeeAttendanceMonitor />
      ) : (
        <>
          {/* Класс */}
      {groups.length > 0 && (
        <div className="mezon-filter-chips" role="group" aria-label="Класс">
          {groups.map((g) => {
            const active = String(g.id) === selectedGroupId;
            return (
              <button
                key={g.id}
                type="button"
                aria-pressed={active}
                className={clsx("mezon-filter-chip pr-3", active && "mezon-filter-chip--active")}
                onClick={() => setSelectedGroupId(String(g.id))}
              >
                {g.name}
              </button>
            );
          })}
        </div>
      )}

      {/* День + сводка */}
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
          <div className="min-w-[180px] flex-1">
            <div className="flex items-baseline justify-between text-[12.5px] text-text-secondary">
              <span>
                Отмечено <strong className="text-text-primary tabular-nums">{attendance.size}</strong> из{" "}
                <span className="tabular-nums">{children.length}</span>
              </span>
              <span className="flex gap-3 tabular-nums">
                <span className="mezon-rollcall__legend mezon-rollcall__legend--present">{presentCount} пришли</span>
                <span className="mezon-rollcall__legend mezon-rollcall__legend--absent">{absentCount} нет</span>
              </span>
            </div>
            <div className="mezon-rollcall__bar" aria-hidden="true">
              <span className="mezon-rollcall__bar-present" style={{ width: `${children.length ? (presentCount / children.length) * 100 : 0}%` }} />
              <span className="mezon-rollcall__bar-absent" style={{ width: `${children.length ? (absentCount / children.length) * 100 : 0}%` }} />
            </div>
          </div>
          <Button
            variant={progress === 100 ? "outline" : "default"}
            size="sm"
            onClick={markRestPresent}
            disabled={unmarked.length === 0 || bulkSaving || loading}
          >
            <CheckCheck className="h-4 w-4" />
            {unmarked.length === 0 && children.length > 0
              ? "Все отмечены"
              : attendance.size === 0
              ? "Все пришли"
              : `Остальные ${unmarked.length} пришли`}
          </Button>
        </div>
      </section>

      {error && <ErrorState message={error} className="py-2" />}

      {loading ? (
        <SkeletonTable rows={6} columns={3} />
      ) : children.length === 0 ? (
        <div className="mezon-card">
          <EmptyListState
            title="В классе нет учеников"
            description="Добавьте учеников в разделе «Дети» или выберите другой класс."
            className="py-10"
          />
        </div>
      ) : (
        <ol className="mezon-rollcall">
          {children.map((child, index) => {
            const state = attendance.get(child.id);
            return (
              <li
                key={child.id}
                className={clsx(
                  "mezon-rollcall__row",
                  state === true && "mezon-rollcall__row--present",
                  state === false && "mezon-rollcall__row--absent"
                )}
              >
                <span className="mezon-rollcall__index">{index + 1}</span>
                <span className="mezon-rollcall__avatar" aria-hidden="true">
                  {`${child.lastName?.[0] ?? ""}${child.firstName?.[0] ?? ""}`.toUpperCase()}
                </span>
                <span className="mezon-rollcall__name">
                  {child.lastName} {child.firstName}
                </span>
                <div className="mezon-rollcall__toggle" role="group" aria-label={`${child.lastName} ${child.firstName}`}>
                  <button
                    type="button"
                    aria-pressed={state === true}
                    className={clsx("mezon-rollcall__btn", state === true && "mezon-rollcall__btn--present")}
                    onClick={() => handleSetPresence(child.id, true)}
                  >
                    <Check className="h-4 w-4" />
                    Есть
                  </button>
                  <button
                    type="button"
                    aria-pressed={state === false}
                    className={clsx("mezon-rollcall__btn", state === false && "mezon-rollcall__btn--absent")}
                    onClick={() => handleSetPresence(child.id, false)}
                  >
                    <X className="h-4 w-4" />
                    Нет
                  </button>
                </div>
              </li>
            );
          })}
          </ol>
          )}
        </>
      )}
    </PageStack>
  );
}
