// src/pages/TasksPage.tsx
// Поручения: журнал, карточка, список из чата, регулярные
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { toast } from "sonner";
import { ClipboardPaste, Lock, PanelRightOpen, Plus, Repeat, Search, Table2 } from "lucide-react";
import { PageHeader, PageStack } from "../components/ui/page";
import { Button } from "../components/ui/button";
import { LoadingCard } from "../components/ui/LoadingState";
import { ErrorState } from "../components/ui/EmptyState";
import { SelectCell, TextCell } from "../components/applicants/JournalCells";
import { TaskActions } from "../components/tasks/TaskActions";
import { TaskAskModal, type TaskAsk } from "../components/tasks/TaskAskModal";
import { TaskCreateModal, type CreateMode } from "../components/tasks/TaskCreateModal";
import { TaskDrawer } from "../components/tasks/TaskDrawer";
import { TaskStatusLabel } from "../components/tasks/TaskStatusLabel";
import { TemplateList } from "../components/tasks/TemplateList";
import { formatDay, groupTasks } from "../components/tasks/taskMeta";
import { notifyTasksChanged, taskError, tasksApi } from "../lib/tasks-api";
import type { Task, TaskMeta, TaskPatch } from "../types/task";
import "../styles/applicants.css";
import "../styles/tasks.css";

const FILTERS = [
  { id: "open", label: "Открытые" },
  { id: "mine", label: "Мои" },
  { id: "late", label: "Просрочено" },
  { id: "new", label: "Не подтвердили" },
  { id: "check", label: "Ждут приёмки" },
  { id: "closed", label: "Закрытые" },
] as const;
type Filter = (typeof FILTERS)[number]["id"];
const REFRESH_MS = 60_000;

export default function TasksPage() {
  const [params, setParams] = useSearchParams();
  const regular = params.get("view") === "regular";
  const filter: Filter = FILTERS.find((f) => f.id === params.get("filter"))?.id ?? "open";
  const openId = Number(params.get("id")) || null;
  const [meta, setMeta] = useState<TaskMeta>({ people: [], me: 0 });
  const [open, setOpen] = useState<Task[] | null>(null);
  const [closed, setClosed] = useState<Task[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [ask, setAsk] = useState<TaskAsk | null>(null);
  const [create, setCreate] = useState<CreateMode | null>(null);
  const [newTemplate, setNewTemplate] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const showClosed = filter === "closed";

  const patchParams = useCallback(
    (patch: Record<string, string | null>) =>
      setParams((current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(patch)) value ? next.set(key, value) : next.delete(key);
        return next;
      }, { replace: true }),
    [setParams]
  );

  const load = useCallback(async () => {
    try {
      const [active, done] = await Promise.all([tasksApi.list(), showClosed ? tasksApi.list(true) : null]);
      setOpen(active);
      if (done) setClosed(done);
      setError(null);
    } catch (e) {
      setError(taskError(e));
    }
  }, [showClosed]);

  useEffect(() => void load(), [load]);
  useEffect(() => {
    tasksApi.meta().then(setMeta, (e) => toast.error(taskError(e)));
  }, []);
  // Исполнители отвечают в Telegram: журнал сам подтягивает изменения
  useEffect(() => {
    const id = setInterval(() => !document.hidden && void load(), REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);

  const changed = useCallback(() => {
    void load();
    setRefreshKey((key) => key + 1);
    notifyTasksChanged();
  }, [load]);
  const closeCard = useCallback(() => patchParams({ id: null }), [patchParams]);

  const save = async (id: number, patch: TaskPatch) => {
    try {
      await tasksApi.update(id, patch);
    } catch (e) {
      toast.error(taskError(e));
      throw e;
    } finally {
      changed();
    }
  };

  const source = showClosed ? closed : open;
  const pick = useMemo<Record<Filter, (t: Task) => boolean>>(
    () => ({
      open: () => true,
      mine: (t) => t.owner?.id === meta.me,
      late: (t) => t.isLate,
      new: (t) => t.status === "NEW",
      check: (t) => t.status === "CHECK",
      closed: () => true,
    }),
    [meta.me]
  );
  const groups = useMemo(() => {
    const query = search.trim().toLowerCase();
    const rows = (source ?? []).filter((t) => pick[filter](t) && (!query || `п-${t.id} ${t.title} ${t.result ?? ""} ${t.owner?.name ?? ""} ${t.author?.name ?? ""}`.toLowerCase().includes(query)));
    return showClosed ? (rows.length ? [{ id: "closed", title: "Закрытые", rows }] : []) : groupTasks(rows);
  }, [source, pick, filter, search, showClosed]);

  const row = (task: Task) => (
    <div key={task.id} className={clsx("apj-row", task.isLate ? "apj-row--bad" : task.status === "CHECK" && "apj-row--maybe")} role="row">
      <div className="tsk-id" role="cell">П-{task.id}</div>
      <div className="tsk-title" role="cell">
        {task.can.edit ? (
          <TextCell col="title" label={`Поручение П-${task.id}`} multiline className="apj-input--name" value={task.title} onSave={async (title) => { if (title) await save(task.id, { title }); }} />
        ) : (
          <p className="tsk-text">{task.title}</p>
        )}
        <p className="tsk-hint">
          {task.isPrivate && <Lock className="mr-1 inline h-3 w-3" aria-label="Закрытое" />}
          {task.isRegular && <Repeat className="mr-1 inline h-3 w-3" aria-label="По расписанию" />}
          Готово, когда: {task.result || "не указано"}
          {task.maintenanceRequest && <> · <Link className="font-medium text-accent hover:underline" to="/maintenance">Заявка № {task.maintenanceRequest.id}</Link></>}
        </p>
      </div>
      <div className="tsk-owner" role="cell">
        {task.can.edit ? (
          <SelectCell col="owner" label={`Ответственный: ${task.title}`} value={String(task.owner?.id ?? "")} onChange={(value) => void save(task.id, { ownerId: Number(value) }).catch(() => undefined)} display={task.owner?.name ?? "Не выбран"}>
            {!meta.people.some((p) => p.id === task.owner?.id) && <option value={String(task.owner?.id ?? "")} disabled>{task.owner?.name ?? "Не выбран"}</option>}
            {meta.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </SelectCell>
        ) : (
          <p className="tsk-text !font-normal">{task.owner?.name ?? "Не выбран"}</p>
        )}
      </div>
      <div className={clsx("tsk-due", task.isLate && "tsk-due--late")} role="cell">
        {formatDay(task.dueOn)}
        {task.moves > 0 && <small>был {formatDay(task.firstDueOn)}</small>}
      </div>
      <div className="tsk-status" role="cell"><TaskStatusLabel task={task} /></div>
      <div className="tsk-actions" role="cell">
        <TaskActions task={task} onAsk={(kind) => setAsk({ task, kind })} onChanged={changed} />
        <button type="button" className="mezon-icon-btn" aria-label={`Открыть карточку: ${task.title}`} title="Карточка и история" onClick={() => patchParams({ id: String(task.id) })}><PanelRightOpen className="h-4 w-4" /></button>
      </div>
    </div>
  );

  return (
    <PageStack>
      <PageHeader
        title="Поручения"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="mezon-tabs" role="tablist" aria-label="Вид">
              {[{ id: "journal", label: "Журнал", icon: Table2 }, { id: "regular", label: "Регулярные", icon: Repeat }].map((tab) => {
                const active = (tab.id === "regular") === regular;
                return (
                  <button key={tab.id} type="button" role="tab" aria-selected={active} className={clsx("mezon-tab", active && "mezon-tab--active")} onClick={() => patchParams({ view: tab.id === "regular" ? "regular" : null })}>
                    <tab.icon className="hidden sm:block" /> {tab.label}
                  </button>
                );
              })}
            </div>
            {regular ? (
              <Button onClick={() => setNewTemplate(true)}><Plus className="h-4 w-4" /> Добавить</Button>
            ) : (
              <>
                <Button variant="outline" onClick={() => setCreate("list")}><ClipboardPaste className="h-4 w-4" /> Вставить список</Button>
                <Button onClick={() => setCreate("single")}><Plus className="h-4 w-4" /> Новое</Button>
              </>
            )}
          </div>
        }
      />

      {regular ? (
        <TemplateList people={meta.people} creating={newTemplate} onCloseCreate={() => setNewTemplate(false)} onChanged={changed} />
      ) : error && !source ? (
        <ErrorState message={error} onRetry={load} />
      ) : !source ? (
        <LoadingCard message="Загружаем поручения…" height={260} />
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="mezon-filter-chips" role="group" aria-label="Что показать">
              {FILTERS.map(({ id, label }) => {
                const count = id === "closed" ? null : (open ?? []).filter(pick[id]).length;
                return (
                  <button key={id} type="button" aria-pressed={filter === id} className={clsx("mezon-filter-chip", filter === id && "mezon-filter-chip--active", count === null && "!px-3")} onClick={() => patchParams({ filter: id === "open" ? null : id })}>
                    {id === "late" && Boolean(count) && <span className="mezon-filter-chip__dot mezon-filter-chip__dot--danger" />}
                    {label}
                    {count !== null && <span className="mezon-filter-chip__count">{count}</span>}
                  </button>
                );
              })}
            </div>
            <label className="mezon-input-shell min-w-0 flex-1 lg:ml-auto lg:w-[250px] lg:flex-none">
              <Search className="mezon-input-shell__icon h-4 w-4" />
              <input className="mezon-field" placeholder="Слово, человек или П-12" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Поиск поручений" />
            </label>
          </div>
          <div className="apj-wrap">
            <div className="apj tsk" role="table" aria-label="Поручения">
              <div className="apj-head" role="row">
                {["№", "Поручение", "Ответственный", "Срок", "Статус", ""].map((h, i) => <span key={i} role="columnheader">{h}</span>)}
              </div>
              {groups.map((group) => (
                <section key={group.id} className={clsx("apj-day", group.id === "late" && "apj-day--late", group.id === "today" && "apj-day--today")} role="rowgroup">
                  <div className="apj-day__title"><span>{group.title}</span><span className="apj-day__count">{group.rows.length}</span></div>
                  {group.rows.map(row)}
                </section>
              ))}
              {!groups.length && <p className="apj-empty">{search ? "Ничего не нашли" : filter === "open" ? "Открытых поручений нет. Поставьте первое или вставьте список из чата." : "Здесь пусто"}</p>}
            </div>
          </div>
        </div>
      )}

      <TaskDrawer taskId={openId} people={meta.people} refreshKey={refreshKey} covered={ask !== null} onAsk={(task, kind) => setAsk({ task, kind })} onChanged={changed} onClose={closeCard} />
      <TaskCreateModal mode={create} people={meta.people} onClose={() => setCreate(null)} onCreated={changed} />
      <TaskAskModal ask={ask} onClose={() => setAsk(null)} onDone={changed} />
    </PageStack>
  );
}
