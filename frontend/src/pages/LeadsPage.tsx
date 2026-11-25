// src/pages/LeadsPage.tsx
// Заявки с сайта: воронка приёма учеников
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { toast } from "sonner";
import { BarChart3, Columns3, List, Plus, Search } from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { leadsApi, notifyLeadsChanged } from "../lib/leads-api";
import { PageHeader, PageStack } from "../components/ui/page";
import { Button } from "../components/ui/button";
import { Badge } from "../components/ui/Badge";
import { DataTable } from "../components/DataTable/DataTable";
import { LoadingCard } from "../components/ui/LoadingState";
import { EmptyState } from "../components/ui/EmptyState";
import { LeadDrawer } from "../components/leads/LeadDrawer";
import { LeadBoard } from "../components/leads/LeadBoard";
import { LeadCreateModal } from "../components/leads/LeadCreateModal";
import { LeadAnalytics } from "../components/leads/LeadAnalytics";
import {
  LEAD_STATUS_META,
  LEAD_STATUS_ORDER,
  OPEN_STATUSES,
  formatDateTime,
  formatMinutes,
  formatWaiting,
  isOverdue,
  waitingMinutes,
  formatPhone,
  formatRelative,
  shortPersonName,
  sourceLabel,
} from "../components/leads/leadMeta";
import type { Lead, LeadAssignee, LeadFilters, LeadMeta, LeadStats, LeadStatus } from "../types/lead";

type StatusFilter = "all" | "open" | "overdue" | LeadStatus;
type View = "table" | "board" | "analytics";

/** Заявка без ответа дольше этого — подсвечивается */
const SLA_MINUTES = 15;

const PAGE_SIZE = 50;

const PERIODS = [
  { id: "", label: "За всё время" },
  { id: "today", label: "Сегодня" },
  { id: "7", label: "7 дней" },
  { id: "30", label: "30 дней" },
];

function periodStart(period: string): string | undefined {
  if (!period) return undefined;
  const date = new Date();
  if (period === "today") date.setHours(0, 0, 0, 0);
  else date.setDate(date.getDate() - Number(period));
  return date.toISOString();
}

export default function LeadsPage() {
  const { user } = useAuth();
  const currentEmployeeId = user?.employee?.id;
  const [params, setParams] = useSearchParams();

  const view = (params.get("view") as View) || "table";
  const statusFilter = (params.get("status") as StatusFilter) || "open";
  const openId = params.get("id") ? Number(params.get("id")) : null;

  const [search, setSearch] = useState(params.get("q") ?? "");
  const [grade, setGrade] = useState(params.get("grade") ?? "");
  const [assignee, setAssignee] = useState(params.get("assignee") ?? "");
  const [period, setPeriod] = useState(params.get("period") ?? "");
  const [page, setPage] = useState(1);

  const [leads, setLeads] = useState<Lead[]>([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<LeadStats | null>(null);
  const [assignees, setAssignees] = useState<LeadAssignee[]>([]);
  const [meta, setMeta] = useState<LeadMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);

  const updateParams = useCallback(
    (patch: Record<string, string | null>) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          for (const [key, value] of Object.entries(patch)) {
            if (value === null || value === "") next.delete(key);
            else next.set(key, value);
          }
          return next;
        },
        { replace: true }
      );
    },
    [setParams]
  );

  // Поиск с задержкой, остальные фильтры — сразу
  const [debouncedSearch, setDebouncedSearch] = useState(search);
  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(id);
  }, [search]);

  useEffect(() => {
    updateParams({ q: debouncedSearch, grade, assignee, period });
    setPage(1);
  }, [debouncedSearch, grade, assignee, period, updateParams]);

  const filters = useMemo<LeadFilters>(() => {
    const result: LeadFilters = {
      q: debouncedSearch || undefined,
      grade: grade ? Number(grade) : undefined,
      assignee: assignee === "me" || assignee === "none" ? assignee : assignee ? Number(assignee) : undefined,
      from: periodStart(period),
    };
    // На доске видны все этапы, фильтр по этапу — только в таблице
    if (view === "table") {
      if (statusFilter === "open") result.status = OPEN_STATUSES;
      else if (statusFilter === "overdue") result.overdue = true;
      else if (statusFilter !== "all") result.status = [statusFilter];
    }
    return result;
  }, [debouncedSearch, grade, assignee, period, statusFilter, view]);

  const load = useCallback(async () => {
    if (view === "analytics") {
      leadsApi.stats().then(setStats).catch(() => undefined);
      return;
    }
    setLoading(true);
    try {
      const [list, statsData] = await Promise.all([
        view === "board" ? leadsApi.list(filters, 1, 200) : leadsApi.list(filters, page, PAGE_SIZE),
        leadsApi.stats(),
      ]);
      setLeads(list.items);
      setTotal(list.total);
      setStats(statsData);
    } catch (error: any) {
      toast.error("Не удалось загрузить заявки", { description: error?.message });
    } finally {
      setLoading(false);
    }
  }, [filters, page, view]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    leadsApi.assignees().then(setAssignees).catch(() => setAssignees([]));
    leadsApi.meta().then(setMeta).catch(() => setMeta(null));
  }, []);

  // Тихое обновление раз в минуту, пока вкладка открыта
  useEffect(() => {
    const id = setInterval(() => {
      if (!document.hidden && !openId) void load();
    }, 60_000);
    return () => clearInterval(id);
  }, [load, openId]);

  const openLead = (id: number) => updateParams({ id: String(id) });
  const showOverdue = () => {
    updateParams({ view: null, status: "overdue" });
    setPage(1);
  };
  const closeLead = useCallback(() => updateParams({ id: null }), [updateParams]);

  const moveLead = async (lead: Lead, status: LeadStatus) => {
    if (status === "LOST" || (status === "MEETING_SCHEDULED" && !lead.meetingAt)) {
      // Нужна причина или дата — открываем карточку
      openLead(lead.id);
      toast.info(status === "LOST" ? "Укажите причину отказа в карточке" : "Укажите дату встречи в карточке");
      return;
    }
    setLeads((current) => current.map((item) => (item.id === lead.id ? { ...item, status } : item)));
    try {
      await leadsApi.update(lead.id, { status });
      notifyLeadsChanged();
      void load();
    } catch (error: any) {
      toast.error("Статус не изменён", { description: error?.message });
      void load();
    }
  };

  const exportCsv = async () => {
    try {
      await leadsApi.exportCsv(filters);
    } catch (error: any) {
      toast.error("Не удалось выгрузить", { description: error?.message });
    }
  };

  const counts = stats?.counts;
  const hasFilters = Boolean(debouncedSearch || grade || assignee || period);

  const columns = [
    {
      key: "parent",
      header: "Родитель",
      render: (lead: Lead) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-primary">
            {lead.parentName}
            {lead.repeatCount > 0 && (
              <span className="ml-1.5 text-[11.5px] font-normal text-[var(--text-warning)]" title="Оставлял(а) заявку повторно">
                ×{lead.repeatCount + 1}
              </span>
            )}
          </p>
          <p className="text-[12.5px] text-text-secondary">
            {formatPhone(lead.phone)}
            {lead.samePhoneCount ? (
              <span className="ml-2 text-[var(--text-warning)]" title="С этого номера уже были заявки">
                повторная
              </span>
            ) : null}
          </p>
        </div>
      ),
    },
    {
      key: "grade",
      header: "Класс",
      width: "80px",
      render: (lead: Lead) => (lead.grade ? `${lead.grade} кл.` : "—"),
    },
    {
      key: "status",
      header: "Этап",
      render: (lead: Lead) => (
        <div className="space-y-1">
          <Badge variant={LEAD_STATUS_META[lead.status].badge}>{LEAD_STATUS_META[lead.status].label}</Badge>
          {lead.status === "MEETING_SCHEDULED" && lead.meetingAt && (
            <p className="text-[12px] text-text-secondary">{formatDateTime(lead.meetingAt)}</p>
          )}
        </div>
      ),
    },
    {
      key: "next",
      header: "Следующий шаг",
      render: (lead: Lead) => {
        if (lead.status === "NEW" && !lead.assigneeId) {
          const minutes = waitingMinutes(lead.createdAt);
          return (
            <span className={clsx("text-[12.5px]", minutes > SLA_MINUTES ? "font-medium text-[var(--text-danger)]" : "text-text-secondary")}>
              Ждёт ответа {formatWaiting(minutes)}
            </span>
          );
        }
        if (!OPEN_STATUSES.includes(lead.status)) return <span className="text-text-quaternary">—</span>;
        if (!lead.nextActionAt) return <span className="text-[12.5px] text-[var(--text-warning)]">Не запланирован</span>;
        return (
          <div className={clsx("text-[12.5px]", isOverdue(lead.nextActionAt) ? "text-[var(--text-danger)]" : "text-text-secondary")}>
            <p className="truncate">{lead.nextActionNote || "Связаться"}</p>
            <p className={clsx(isOverdue(lead.nextActionAt) && "font-medium")}>
              {isOverdue(lead.nextActionAt) ? "просрочено · " : ""}{formatDateTime(lead.nextActionAt)}
            </p>
          </div>
        );
      },
    },
    {
      key: "assignee",
      header: "Ответственный",
      render: (lead: Lead) =>
        lead.assignee ? (
          <span>{shortPersonName(lead.assignee)}</span>
        ) : (
          <span className="text-text-tertiary">Не назначен</span>
        ),
    },
    {
      key: "source",
      header: "Источник",
      render: (lead: Lead) => (
        <div className="text-[12.5px]">
          <p className="text-primary">{sourceLabel(lead.source)}</p>
          {lead.utmSource && <p className="text-text-tertiary">{lead.utmSource}</p>}
          {lead.quizScore !== null && lead.quizMax ? (
            <p className="text-text-tertiary">квиз {lead.quizScore}/{lead.quizMax}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: "createdAt",
      header: "Пришла",
      align: "right" as const,
      render: (lead: Lead) => (
        <span className="text-[12.5px] text-text-secondary" title={formatDateTime(lead.createdAt)}>
          {formatRelative(lead.createdAt)}
        </span>
      ),
    },
  ];

  const toolbar = (
    <div className="flex flex-wrap items-center gap-2">
      <label className="mezon-input-shell min-w-[220px] flex-1">
        <Search className="mezon-input-shell__icon" />
        <input
          className="mezon-field"
          placeholder="Имя, телефон или номер заявки"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label="Поиск заявок"
        />
      </label>
      <select className="mezon-field w-auto" value={grade} onChange={(event) => setGrade(event.target.value)} aria-label="Класс">
        <option value="">Все классы</option>
        {Array.from({ length: 11 }, (_, index) => index + 1).map((value) => (
          <option key={value} value={value}>{value} класс</option>
        ))}
      </select>
      <select className="mezon-field w-auto" value={assignee} onChange={(event) => setAssignee(event.target.value)} aria-label="Ответственный">
        <option value="">Все ответственные</option>
        <option value="me">Мои</option>
        <option value="none">Без ответственного</option>
        {assignees.map((item) => (
          <option key={item.id} value={item.id}>{item.name}</option>
        ))}
      </select>
      <select className="mezon-field w-auto" value={period} onChange={(event) => setPeriod(event.target.value)} aria-label="Период">
        {PERIODS.map((item) => (
          <option key={item.id} value={item.id}>{item.label}</option>
        ))}
      </select>
    </div>
  );

  return (
    <PageStack>
      <PageHeader
        title="Заявки с сайта"
        description="Каждая заявка с сайта, звонок и визит — в одной воронке: кто ответственный, когда встреча, чем закончилось."
        meta={
          stats ? (
            <span className="mezon-badge macos-badge-neutral">
              {stats.open} в работе
            </span>
          ) : null
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="mezon-tabs" role="tablist" aria-label="Вид">
              <button
                type="button"
                role="tab"
                aria-selected={view === "table"}
                className={clsx("mezon-tab", view === "table" && "mezon-tab--active")}
                onClick={() => updateParams({ view: null })}
              >
                <List /> Таблица
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === "board"}
                className={clsx("mezon-tab", view === "board" && "mezon-tab--active")}
                onClick={() => updateParams({ view: "board" })}
              >
                <Columns3 /> Доска
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === "analytics"}
                className={clsx("mezon-tab", view === "analytics" && "mezon-tab--active")}
                onClick={() => updateParams({ view: "analytics" })}
              >
                <BarChart3 /> Аналитика
              </button>
            </div>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> Новая заявка
            </Button>
          </div>
        }
      />

      {/* Ключевые метрики */}
      {view !== "analytics" && (
      <dl className="mezon-stats">
        <div className={clsx("mezon-stat", (stats?.unassignedNew ?? 0) > 0 && "mezon-stat--accent")}>
          <dt className="mezon-stat__label">Ждут ответственного</dt>
          <dd className="mezon-stat__value">{stats?.unassignedNew ?? "—"}</dd>
        </div>
        <div
          role="button"
          tabIndex={0}
          className={clsx("mezon-stat cursor-pointer", (stats?.overdue ?? 0) > 0 && "mezon-stat--accent")}
          onClick={showOverdue}
          onKeyDown={(event) => (event.key === "Enter" || event.key === " ") && showOverdue()}
          title="Открытые заявки, где срок следующего шага прошёл — показать"
        >
          <dt className="mezon-stat__label">Просрочено шагов</dt>
          <dd className="mezon-stat__value">{stats?.overdue ?? "—"}</dd>
        </div>
        <div className="mezon-stat">
          <dt className="mezon-stat__label">Новых сегодня</dt>
          <dd className="mezon-stat__value">{stats?.newToday ?? "—"}</dd>
        </div>
        <div className="mezon-stat">
          <dt className="mezon-stat__label">Встреч сегодня</dt>
          <dd className="mezon-stat__value">{stats?.meetingsToday ?? "—"}</dd>
        </div>
        <div className="mezon-stat">
          <dt className="mezon-stat__label" title="Доля заявок за 30 дней (без спама), которые дошли до поступления">Конверсия за 30 дней</dt>
          <dd className="mezon-stat__value">{stats ? `${stats.last30Days.conversionPercent}%` : "—"}</dd>
        </div>
        <div className="mezon-stat">
          <dt className="mezon-stat__label" title="Медиана времени от заявки с сайта до первого действия сотрудника">Время до ответа</dt>
          <dd className="mezon-stat__value">{stats ? formatMinutes(stats.last30Days.medianResponseMinutes) : "—"}</dd>
        </div>
      </dl>
      )}

      {/* Этапы — фильтр со счётчиками (только для таблицы) */}
      {view === "table" && (
        <div className="mezon-filter-chips" role="group" aria-label="Этап">
          {([
            { id: "open", label: "В работе", count: stats?.open },
            { id: "overdue", label: "Просрочено", count: stats?.overdue },
            ...LEAD_STATUS_ORDER.map((status) => ({ id: status, label: LEAD_STATUS_META[status].label, count: counts?.[status] })),
            { id: "all", label: "Все", count: stats?.total },
          ] as Array<{ id: StatusFilter; label: string; count?: number }>).map((chip) => (
            <button
              key={chip.id}
              type="button"
              aria-pressed={statusFilter === chip.id}
              className={clsx("mezon-filter-chip", statusFilter === chip.id && "mezon-filter-chip--active")}
              onClick={() => {
                updateParams({ status: chip.id === "open" ? null : chip.id });
                setPage(1);
              }}
            >
              {chip.id !== "open" && chip.id !== "all" && chip.id !== "overdue" && (
                <span className={`mezon-filter-chip__dot mezon-filter-chip__dot--${LEAD_STATUS_META[chip.id as LeadStatus].dot}`} />
              )}
              {chip.label}
              <span className="mezon-filter-chip__count">{chip.count ?? 0}</span>
            </button>
          ))}
        </div>
      )}

      {view === "analytics" ? (
        <LeadAnalytics />
      ) : view === "table" ? (
        <DataTable
          columns={columns}
          data={leads}
          page={page}
          pageSize={PAGE_SIZE}
          total={total}
          onPageChange={setPage}
          onExport={exportCsv}
          toolbar={toolbar}
          density="compact"
          onRowClick={(lead: Lead) => openLead(lead.id)}
          getRowClassName={(lead: Lead) => (lead.status === "NEW" && !lead.assigneeId ? "font-medium" : undefined)}
          emptyState={
            loading ? (
              <LoadingCard message="Загружаем заявки…" height={220} />
            ) : (
              <EmptyState
                title={hasFilters || statusFilter !== "open" ? "Ничего не найдено" : "Все заявки разобраны"}
                description={
                  hasFilters || statusFilter !== "open"
                    ? "Измените фильтры или этап."
                    : "Новые заявки с сайта появятся здесь автоматически и придут в Telegram."
                }
                className="py-10"
              />
            )
          }
        />
      ) : (
        <div className="space-y-3">
          {toolbar}
          {loading && !leads.length ? (
            <LoadingCard message="Загружаем доску…" height={220} />
          ) : (
            <LeadBoard leads={leads} onOpen={(lead) => openLead(lead.id)} onMove={moveLead} />
          )}
          {total > leads.length && (
            <p className="text-[12.5px] text-text-tertiary">
              Показаны последние {leads.length} из {total}. Уточните фильтры, чтобы увидеть остальные.
            </p>
          )}
        </div>
      )}

      <LeadDrawer
        leadId={openId}
        assignees={assignees}
        meta={meta}
        currentEmployeeId={currentEmployeeId}
        onClose={closeLead}
        onChanged={load}
        onOpenLead={openLead}
      />

      <LeadCreateModal
        isOpen={createOpen}
        assignees={assignees}
        currentEmployeeId={currentEmployeeId}
        onClose={() => setCreateOpen(false)}
        onCreated={(id) => {
          setCreateOpen(false);
          void load();
          openLead(id);
        }}
      />
    </PageStack>
  );
}
