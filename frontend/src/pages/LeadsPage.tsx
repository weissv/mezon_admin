// src/pages/LeadsPage.tsx
// Заявки с сайта: воронка приёма учеников
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { toast } from "sonner";
import { BarChart3, Columns3, List, Plus, Search, X } from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { leadsApi, notifyLeadsChanged } from "../lib/leads-api";
import { PageHeader, PageStack } from "../components/ui/page";
import { Button } from "../components/ui/button";
import { Badge } from "../components/ui/Badge";
import { LeadNextStep, PersonChip } from "../components/leads/LeadParts";
import { DataTable } from "../components/DataTable/DataTable";
import { LoadingCard } from "../components/ui/LoadingState";
import { EmptyState } from "../components/ui/EmptyState";
import { LeadDrawer } from "../components/leads/LeadDrawer";
import { LeadBoard } from "../components/leads/LeadBoard";
import { LeadCreateModal } from "../components/leads/LeadCreateModal";
import { LeadAnalytics } from "../components/leads/LeadAnalytics";
import {
  LEAD_STATUS_META,
  OPEN_STATUSES,
  formatDateTime,
  formatMinutes,
  formatPhone,
  formatRelative,
  needsResponse,
  shortPersonName,
  sourceLabel,
} from "../components/leads/leadMeta";
import type { Lead, LeadAssignee, LeadFilters, LeadMeta, LeadStats, LeadStatus } from "../types/lead";

type StatusFilter = "all" | "open" | "overdue" | LeadStatus;
type View = "table" | "board" | "analytics";

const PAGE_SIZE = 50;

/** Лента этапов над таблицей: сначала открытые, потом исходы */
const OPEN_CHIPS: LeadStatus[] = ["NEW", "CONTACTED", "MEETING_SCHEDULED", "MEETING_DONE"];
const CLOSED_CHIPS: LeadStatus[] = ["ENROLLED", "LOST", "SPAM"];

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
  const closeLead = useCallback(() => updateParams({ id: null }), [updateParams]);

  /** Быстрые фильтры из плиток показателей; повторный клик — снять */
  const isUnansweredFilter = statusFilter === "NEW" && assignee === "none";
  const isTodayFilter = statusFilter === "all" && period === "today";
  const quickFilter = (kind: "unanswered" | "overdue" | "today") => {
    const active =
      (kind === "unanswered" && isUnansweredFilter) ||
      (kind === "overdue" && statusFilter === "overdue") ||
      (kind === "today" && isTodayFilter);
    if (active) {
      updateParams({ view: null, status: null });
      if (kind === "unanswered") setAssignee("");
      if (kind === "today") setPeriod("");
    } else {
      updateParams({ view: null, status: kind === "unanswered" ? "NEW" : kind === "overdue" ? "overdue" : "all" });
      setAssignee(kind === "unanswered" ? "none" : "");
      setPeriod(kind === "today" ? "today" : "");
    }
    setPage(1);
  };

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
  const hasFilters = Boolean(search || grade || assignee || period);
  const resetFilters = () => {
    setSearch("");
    setGrade("");
    setAssignee("");
    setPeriod("");
    updateParams({ status: null });
    setPage(1);
  };

  const columns = [
    {
      key: "parent",
      header: "Родитель",
      render: (lead: Lead) => (
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex w-[7px] shrink-0 justify-center">
            {needsResponse(lead) ? <span className="mezon-unread-dot" title="Ещё никто не ответил" /> : null}
          </span>
          <div className="min-w-0">
            <p className={clsx("truncate text-primary", needsResponse(lead) ? "font-semibold" : "font-medium")}>
              {lead.parentName}
              {lead.repeatCount > 0 && (
                <span className="ml-1.5 text-[11.5px] font-medium text-[var(--text-warning)]" title="Оставлял(а) заявку повторно">
                  ×{lead.repeatCount + 1}
                </span>
              )}
            </p>
            <p className="text-[12.5px] tabular-nums text-text-secondary">
              {formatPhone(lead.phone)}
              {lead.samePhoneCount ? (
                <span className="ml-2 text-[var(--text-warning)]" title="С этого номера уже были заявки">
                  уже обращались
                </span>
              ) : null}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "grade",
      header: "Класс",
      width: "76px",
      render: (lead: Lead) => (lead.grade ? <span className="tabular-nums">{lead.grade} кл.</span> : <span className="text-text-quaternary">—</span>),
    },
    {
      key: "status",
      header: "Этап",
      width: "168px",
      render: (lead: Lead) => <Badge variant={LEAD_STATUS_META[lead.status].badge}>{LEAD_STATUS_META[lead.status].label}</Badge>,
    },
    {
      key: "next",
      header: "Что дальше",
      render: (lead: Lead) => <LeadNextStep lead={lead} />,
    },
    {
      key: "assignee",
      header: "Ответственный",
      render: (lead: Lead) => <PersonChip name={lead.assignee ? shortPersonName(lead.assignee) : null} />,
    },
    {
      key: "source",
      header: "Источник",
      render: (lead: Lead) => {
        const extra = [
          lead.utmSource,
          lead.quizScore !== null && lead.quizMax ? `квиз ${lead.quizScore}/${lead.quizMax}` : null,
        ].filter(Boolean);
        return (
          <div className="min-w-0 text-[12.5px]">
            <p className="truncate text-primary">{sourceLabel(lead.source)}</p>
            {extra.length ? <p className="truncate text-text-tertiary">{extra.join(" · ")}</p> : null}
            {lead.formAnswers ? <p className="truncate text-text-tertiary" title={lead.formAnswers}>{lead.formAnswers}</p> : null}
          </div>
        );
      },
    },
    {
      key: "createdAt",
      header: "Пришла",
      width: "112px",
      align: "right" as const,
      render: (lead: Lead) => (
        <span className="text-[12.5px] tabular-nums text-text-secondary" title={formatDateTime(lead.createdAt)}>
          {formatRelative(lead.createdAt)}
        </span>
      ),
    },
  ];

  const filterBar = (
    <div className="flex flex-wrap items-center gap-2">
      <label className="mezon-input-shell min-w-[240px] !basis-full lg:!basis-0 lg:max-w-[440px]">
        <Search className="mezon-input-shell__icon h-4 w-4" />
        <input
          className="mezon-field pr-8"
          placeholder="Имя, телефон или номер заявки"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label="Поиск заявок"
        />
        {search && (
          <button
            type="button"
            onClick={() => setSearch("")}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-text-tertiary hover:text-text-primary"
            aria-label="Очистить поиск"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </label>
      <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
        <select className="mezon-field w-[128px]" value={grade} onChange={(event) => setGrade(event.target.value)} aria-label="Класс">
          <option value="">Все классы</option>
          {Array.from({ length: 11 }, (_, index) => index + 1).map((value) => (
            <option key={value} value={value}>{value} класс</option>
          ))}
        </select>
        <select className="mezon-field w-[196px]" value={assignee} onChange={(event) => setAssignee(event.target.value)} aria-label="Ответственный">
          <option value="">Все ответственные</option>
          <option value="me">Мои заявки</option>
          <option value="none">Без ответственного</option>
          {assignees.length > 0 && (
            <optgroup label="Сотрудники">
              {assignees.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </optgroup>
          )}
        </select>
        <select className="mezon-field w-[140px]" value={period} onChange={(event) => setPeriod(event.target.value)} aria-label="Период">
          {PERIODS.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
        {(hasFilters || (view === "table" && statusFilter !== "open")) && (
          <Button variant="ghost" onClick={resetFilters}>
            <X className="h-4 w-4" /> Сбросить
          </Button>
        )}
      </div>
    </div>
  );

  const stageChip = (id: StatusFilter, label: string, count: number | undefined, dot?: string) => (
    <button
      key={id}
      type="button"
      aria-pressed={statusFilter === id}
      className={clsx("mezon-filter-chip", statusFilter === id && "mezon-filter-chip--active")}
      onClick={() => {
        updateParams({ status: id === "open" ? null : id });
        setPage(1);
      }}
    >
      {dot ? <span className={`mezon-filter-chip__dot mezon-filter-chip__dot--${dot}`} /> : null}
      {label}
      <span className="mezon-filter-chip__count">{count ?? 0}</span>
    </button>
  );

  return (
    <PageStack>
      <PageHeader
        title="Заявки с сайта"
        description="Каждая заявка с сайта и из рекламы, звонок и визит — в одной воронке: кто ответственный, когда встреча, чем закончилось."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="mezon-tabs" role="tablist" aria-label="Вид">
              {([
                { id: "table", label: "Таблица", icon: List },
                { id: "board", label: "Доска", icon: Columns3 },
                { id: "analytics", label: "Аналитика", icon: BarChart3 },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={view === tab.id}
                  className={clsx("mezon-tab", view === tab.id && "mezon-tab--active")}
                  onClick={() => updateParams({ view: tab.id === "table" ? null : tab.id })}
                >
                  <tab.icon /> {tab.label}
                </button>
              ))}
            </div>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> Новая заявка
            </Button>
          </div>
        }
      />

      {/* Что требует внимания — плитки работают как быстрые фильтры */}
      {view !== "analytics" && (
        <dl className="mezon-stats mezon-stats--grid !grid-cols-2 md:!grid-cols-3 xl:!grid-cols-6">
          <StatTile
            label="Ждут ответа"
            value={stats?.unassignedNew}
            hint="никто не взял"
            tone={(stats?.unassignedNew ?? 0) > 0 ? "accent" : undefined}
            selected={isUnansweredFilter}
            onClick={() => quickFilter("unanswered")}
          />
          <StatTile
            label="Просрочено"
            value={stats?.overdue}
            hint="срок шага прошёл"
            tone={(stats?.overdue ?? 0) > 0 ? "danger" : undefined}
            selected={statusFilter === "overdue"}
            onClick={() => quickFilter("overdue")}
          />
          <StatTile
            label="Новых сегодня"
            value={stats?.newToday}
            hint="сайт, реклама и вручную"
            selected={isTodayFilter}
            onClick={() => quickFilter("today")}
          />
          <StatTile label="Встреч сегодня" value={stats?.meetingsToday} hint="семьи в школе" />
          <StatTile
            label="Конверсия"
            value={stats ? `${stats.last30Days.conversionPercent}%` : undefined}
            hint={stats ? `${stats.last30Days.enrolled} из ${stats.last30Days.total} за 30 дней` : "за 30 дней"}
            onClick={() => updateParams({ view: "analytics" })}
          />
          <StatTile
            label="Первый ответ"
            value={stats ? formatMinutes(stats.last30Days.medianResponseMinutes) : undefined}
            hint="медиана за 30 дней"
            onClick={() => updateParams({ view: "analytics" })}
          />
        </dl>
      )}

      {/* Этапы — фильтр со счётчиками (на доске этапы и так видны колонками) */}
      {view === "table" && (
        <div className="mezon-filter-chips" role="group" aria-label="Этап">
          {statusFilter === "overdue" && (
            <button
              type="button"
              aria-pressed="true"
              className="mezon-filter-chip mezon-filter-chip--active"
              onClick={() => updateParams({ status: null })}
              title="Снять фильтр"
            >
              Просрочено
              <span className="mezon-filter-chip__count">{stats?.overdue ?? 0}</span>
              <X className="-ml-1 mr-0.5 h-3.5 w-3.5" />
            </button>
          )}
          {stageChip("open", "В работе", stats?.open)}
          {OPEN_CHIPS.map((status) => stageChip(status, LEAD_STATUS_META[status].chip, counts?.[status], LEAD_STATUS_META[status].dot))}
          <span className="mezon-filter-chips__divider" aria-hidden="true" />
          {CLOSED_CHIPS.map((status) => stageChip(status, LEAD_STATUS_META[status].chip, counts?.[status], LEAD_STATUS_META[status].dot))}
          <span className="mezon-filter-chips__divider" aria-hidden="true" />
          {stageChip("all", "Все", stats?.total)}
        </div>
      )}

      {view === "analytics" ? (
        <LeadAnalytics />
      ) : (
        <div className="space-y-3">
          {filterBar}
          {view === "table" ? (
            <DataTable
              columns={columns}
              data={leads}
              page={page}
              pageSize={PAGE_SIZE}
              total={total}
              onPageChange={setPage}
              onExport={exportCsv}
              density="compact"
              onRowClick={(lead: Lead) => openLead(lead.id)}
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
                    action={hasFilters || statusFilter !== "open" ? { label: "Сбросить фильтры", icon: X, onClick: resetFilters } : undefined}
                    className="py-10"
                  />
                )
              }
            />
          ) : loading && !leads.length ? (
            <LoadingCard message="Загружаем доску…" height={220} />
          ) : (
            <>
              <LeadBoard leads={leads} onOpen={(lead) => openLead(lead.id)} onMove={moveLead} />
              {total > leads.length && (
                <p className="text-[12.5px] text-text-tertiary">
                  Показаны последние {leads.length} из {total}. Уточните фильтры, чтобы увидеть остальные.
                </p>
              )}
            </>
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

/** Плитка показателя; с onClick — быстрый фильтр */
function StatTile({
  label,
  value,
  hint,
  tone,
  selected = false,
  onClick,
}: {
  label: string;
  value: number | string | undefined;
  hint?: string;
  tone?: "accent" | "danger";
  selected?: boolean;
  onClick?: () => void;
}) {
  return (
    <div
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-pressed={onClick ? selected : undefined}
      className={clsx(
        "mezon-stat",
        tone && `mezon-stat--${tone}`,
        onClick && "mezon-stat--interactive",
        selected && "mezon-stat--selected"
      )}
      onClick={onClick}
      onKeyDown={(event) => {
        if (onClick && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          onClick();
        }
      }}
    >
      <dt className="mezon-stat__label">{label}</dt>
      <dd className="mezon-stat__value">{value ?? "—"}</dd>
      {hint ? <dd className="mezon-stat__hint">{hint}</dd> : null}
    </div>
  );
}
