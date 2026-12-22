// src/pages/ApplicantsPage.tsx
// Соискатели: журнал собеседований, неделя, список людей и вакансии
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import clsx from "clsx";
import Papa from "papaparse";
import { toast } from "sonner";
import { BarChart3, Briefcase, CalendarDays, Plus, Search, Table2, Users, X } from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { FULL_ACCESS_ROLES } from "../lib/modules";
import { applicantError, applicantsApi } from "../lib/applicants-api";
import { PageHeader, PageStack } from "../components/ui/page";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/button";
import { EmptyState } from "../components/ui/EmptyState";
import { LoadingCard } from "../components/ui/LoadingState";
import { DataTable } from "../components/DataTable/DataTable";
import { PersonChip } from "../components/leads/LeadParts";
import { formatPhone, formatRelative, shortPersonName } from "../components/leads/leadMeta";
import { AnalyticsView } from "../components/applicants/AnalyticsView";
import { ApplicantCalendar } from "../components/applicants/ApplicantCalendar";
import { ApplicantCreateModal } from "../components/applicants/ApplicantCreateModal";
import { ApplicantJournal } from "../components/applicants/ApplicantJournal";
import { ApplicantDrawer } from "../components/applicants/ApplicantDrawer";
import { ApplicantNextStep } from "../components/applicants/ApplicantNextStep";
import { VacancyList } from "../components/applicants/VacancyList";
import { VacancyModal } from "../components/applicants/VacancyModal";
import { downloadCsv } from "../components/applicants/downloadCsv";
import { dayKey } from "../components/applicants/journalMeta";
import { CLOSED_STAGES, OPEN_STAGES, STAGE_META, nextStep, stageLabel } from "../components/applicants/applicantMeta";
import type { Applicant, ApplicantFilters, ApplicantMeta, ApplicantStage, ApplicantStats, Vacancy } from "../types/applicant";
import "../styles/applicants.css";

type View = "journal" | "calendar" | "list" | "vacancies" | "analytics";
type StageFilter = "open" | "awaiting" | "all" | ApplicantStage;
const PAGE_SIZE = 50;
const STAGES: ApplicantStage[] = [...OPEN_STAGES, ...CLOSED_STAGES];

const TABS = [
  { id: "journal", label: "Журнал", icon: Table2 },
  { id: "calendar", label: "Неделя", icon: CalendarDays },
  { id: "list", label: "Люди", icon: Users },
  { id: "vacancies", label: "Вакансии", icon: Briefcase },
  { id: "analytics", label: "Сводка", icon: BarChart3 },
] as const;

export default function ApplicantsPage() {
  const { user } = useAuth();
  const currentEmployeeId = user?.employee?.id;
  const canHide = Boolean(user && FULL_ACCESS_ROLES.includes(user.role));
  const [params, setParams] = useSearchParams();
  const view: View = TABS.find((tab) => tab.id === params.get("view"))?.id ?? "journal";
  const stageFilter = (params.get("stage") as StageFilter) || "open";
  const vacancyFilter = params.get("vacancy") ?? "";
  const responsible = params.get("responsible") ?? "";
  const openId = params.get("id") ? Number(params.get("id")) : null;

  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Applicant[]>([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<ApplicantStats | null>(null);
  const [meta, setMeta] = useState<ApplicantMeta | null>(null);
  const [vacancies, setVacancies] = useState<Vacancy[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [create, setCreate] = useState<{ startsAt?: string } | null>(null);
  const [newRowDay, setNewRowDay] = useState<string | null>(null);
  const [vacancyModal, setVacancyModal] = useState<Vacancy | "new" | null>(null);

  const patchParams = useCallback(
    (patch: Record<string, string | null>) =>
      setParams((current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(patch)) value ? next.set(key, value) : next.delete(key);
        return next;
      }, { replace: true }),
    [setParams]
  );
  const filter = (patch: Record<string, string | null>) => {
    patchParams(patch);
    setPage(1);
  };

  useEffect(() => {
    const id = setTimeout(() => {
      setQuery(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [search]);

  const filters = useMemo<ApplicantFilters>(() => {
    const result: ApplicantFilters = {
      q: query || undefined,
      vacancyId: vacancyFilter ? Number(vacancyFilter) : undefined,
      responsible: responsible === "me" || responsible === "none" ? responsible : responsible ? Number(responsible) : undefined,
    };
    // Ищем человека по имени или телефону — среди всех, а не только тех, кто в работе
    if (stageFilter === "open") result.stage = query ? undefined : OPEN_STAGES;
    else if (stageFilter === "awaiting") result.awaitingResult = true;
    else if (stageFilter !== "all") result.stage = [stageFilter];
    return result;
  }, [query, vacancyFilter, responsible, stageFilter]);

  const loadSummary = useCallback(() => {
    applicantsApi.stats().then(setStats).catch(() => undefined);
    applicantsApi.vacancies().then(setVacancies).catch(() => undefined);
  }, []);

  const loadItems = useCallback(async () => {
    if (view !== "list") return;
    setLoading(true);
    try {
      const result = await applicantsApi.list(filters, page, PAGE_SIZE);
      setItems(result.items);
      setTotal(result.total);
    } catch (error) {
      toast.error("Не удалось загрузить соискателей", { description: applicantError(error) });
    } finally {
      setLoading(false);
    }
  }, [filters, page, view]);

  useEffect(() => {
    applicantsApi.meta().then(setMeta).catch((error) => toast.error("Не загрузились справочники", { description: applicantError(error) }));
  }, []);
  useEffect(loadSummary, [loadSummary, refreshKey]);
  useEffect(() => void loadItems(), [loadItems, refreshKey]);

  const refresh = useCallback(() => setRefreshKey((key) => key + 1), []);
  const open = useCallback((id: number) => patchParams({ id: String(id), hire: null }), [patchParams]);
  const hire = useCallback((id: number) => patchParams({ id: String(id), hire: "1" }), [patchParams]);
  const close = useCallback(() => patchParams({ id: null, hire: null }), [patchParams]);

  /** Выгружаем всех, кто подходит под фильтры, с подписями вместо кодов */
  const exportCsv = async () => {
    try {
      const rows: Applicant[] = [];
      for (let next = 1; ; next += 1) {
        const result = await applicantsApi.list(filters, next, 300);
        rows.push(...result.items);
        if (!result.items.length || rows.length >= result.total) break;
      }
      const csv = Papa.unparse(
        rows.map((x) => {
          const step = nextStep(x);
          return {
            Соискатель: x.fullName,
            Телефон: x.phone ? formatPhone(x.phone) : "",
            Вакансия: x.vacancy?.title ?? "",
            Этап: stageLabel(x.stage, x.vacancy),
            "Что дальше": step ? [step.title, step.detail].filter(Boolean).join(", ") : "",
            Ответственный: x.responsible ? shortPersonName(x.responsible) : "",
            Источник: x.source,
          };
        }),
        { escapeFormulae: true }
      );
      downloadCsv("соискатели", csv);
    } catch (error) {
      toast.error("Не удалось выгрузить", { description: applicantError(error) });
    }
  };

  const hasFilters = Boolean(search || vacancyFilter || responsible || stageFilter !== "open");
  const reset = () => {
    setSearch("");
    filter({ stage: null, vacancy: null, responsible: null });
  };

  const chip = (id: StageFilter, label: string, count: number | undefined, dot?: string) => (
    <button key={id} type="button" aria-pressed={stageFilter === id} className={clsx("mezon-filter-chip", stageFilter === id && "mezon-filter-chip--active")} onClick={() => filter({ stage: id === "open" ? null : id })}>
      {dot ? <span className={`mezon-filter-chip__dot mezon-filter-chip__dot--${dot}`} /> : null}
      {label}
      <span className="mezon-filter-chip__count">{count ?? 0}</span>
    </button>
  );

  const columns = [
    {
      key: "fullName",
      header: "Соискатель",
      render: (x: Applicant) => (
        <div className="min-w-0 max-w-[250px]">
          <p className="truncate font-medium text-primary" title={x.fullName}>{x.fullName}</p>
          <p className="text-[12.5px] tabular-nums text-text-secondary">
            {x.phone ? formatPhone(x.phone) : "Телефон не указан"}
            {x.doNotInvite && <span className="text-[var(--text-danger)]"> · не приглашать</span>}
          </p>
        </div>
      ),
    },
    { key: "vacancy", header: "Вакансия", render: (x: Applicant) => (x.vacancy ? <span className="block w-max max-w-[170px] whitespace-normal leading-snug">{x.vacancy.title}</span> : <span className="text-text-quaternary">—</span>) },
    { key: "stage", header: "Этап", width: "150px", render: (x: Applicant) => <Badge variant={STAGE_META[x.stage].badge}>{stageLabel(x.stage, x.vacancy)}</Badge> },
    { key: "next", header: "Что дальше", render: (x: Applicant) => <ApplicantNextStep applicant={x} /> },
    { key: "responsible", header: "Ответственный", render: (x: Applicant) => <PersonChip name={x.responsible ? shortPersonName(x.responsible) : null} /> },
    { key: "updatedAt", header: "Изменён", width: "112px", align: "right" as const, render: (x: Applicant) => <span className="text-[12.5px] tabular-nums text-text-secondary">{formatRelative(x.updatedAt)}</span> },
  ];

  return (
    <PageStack>
      <PageHeader
        title="Соискатели"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="mezon-tabs apl-tabs" role="tablist" aria-label="Вид">
              {TABS.map((tab) => (
                <button key={tab.id} type="button" role="tab" aria-selected={view === tab.id} className={clsx("mezon-tab", view === tab.id && "mezon-tab--active")} onClick={() => patchParams({ view: tab.id === "journal" ? null : tab.id })}>
                  <tab.icon className="hidden sm:block" /> {tab.label}
                </button>
              ))}
            </div>
            {view === "vacancies" ? (
              <Button onClick={() => setVacancyModal("new")}><Plus className="h-4 w-4" /> Новая вакансия</Button>
            ) : view === "journal" ? (
              <Button onClick={() => setNewRowDay(dayKey(new Date()))}><Plus className="h-4 w-4" /> Новая строка</Button>
            ) : (
              <Button onClick={() => setCreate({})}><Plus className="h-4 w-4" /> Новый соискатель</Button>
            )}
          </div>
        }
      />

      {view === "journal" && (
        <ApplicantJournal vacancies={vacancies} refreshKey={refreshKey} newRowDay={newRowDay} onNewRow={setNewRowDay} onOpen={open} onHire={hire} onNewVacancy={() => setVacancyModal("new")} onChanged={loadSummary} />
      )}

      {view === "calendar" && <ApplicantCalendar meta={meta} refreshKey={refreshKey} onOpen={open} onCreateAt={(startsAt) => setCreate({ startsAt })} />}

      {view === "analytics" && <AnalyticsView vacancies={vacancies} refreshKey={refreshKey} />}

      {view === "vacancies" && (
        <VacancyList
          vacancies={vacancies}
          onCreate={() => setVacancyModal("new")}
          onEdit={setVacancyModal}
          onShowApplicants={(vacancy) => filter({ view: "list", stage: "all", vacancy: String(vacancy.id) })}
          onChanged={refresh}
        />
      )}

      {view === "list" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="mezon-filter-chips" role="group" aria-label="Кого показать">
              {chip("open", "В работе", stats?.open)}
              {chip("awaiting", "Ждут итога", stats?.awaitingResult, stats?.awaitingResult ? "danger" : undefined)}
              {chip("all", "Все", stats?.total)}
            </div>
            <select className="mezon-field !w-auto max-w-full" value={(STAGES as string[]).includes(stageFilter) ? stageFilter : ""} onChange={(e) => filter({ stage: e.target.value || null })} aria-label="Этап">
              <option value="">Любой этап</option>
              {STAGES.map((stage) => <option key={stage} value={stage}>{STAGE_META[stage].chip} ({stats?.counts[stage] ?? 0})</option>)}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="mezon-input-shell min-w-[240px] !basis-full lg:!basis-0 lg:max-w-[440px]">
              <Search className="mezon-input-shell__icon h-4 w-4" />
              <input className="mezon-field" placeholder="Имя или телефон" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Поиск соискателей" />
            </label>
            <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
              <select className="mezon-field min-w-0 flex-1 sm:w-[220px] sm:flex-none" value={vacancyFilter} onChange={(e) => filter({ vacancy: e.target.value })} aria-label="Вакансия">
                <option value="">Все вакансии</option>
                {vacancies.map((v) => <option key={v.id} value={v.id}>{v.title}{v.status === "CLOSED" ? " (закрыта)" : ""}</option>)}
              </select>
              <select className="mezon-field min-w-0 flex-1 sm:w-[196px] sm:flex-none" value={responsible} onChange={(e) => filter({ responsible: e.target.value })} aria-label="Ответственный">
                <option value="">Все ответственные</option>
                <option value="me">Мои</option>
                <option value="none">Без ответственного</option>
                {meta?.responsibles.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              {hasFilters && <Button variant="ghost" onClick={reset}><X className="h-4 w-4" /> Сбросить</Button>}
            </div>
          </div>
          <ul className="apl-people md:hidden" aria-label="Соискатели">
            {items.map((x) => (
              <li key={x.id}>
                <button type="button" onClick={() => open(x.id)}>
                  <span className="flex items-start justify-between gap-3">
                    <b>{x.fullName}</b>
                    <Badge variant={STAGE_META[x.stage].badge}>{stageLabel(x.stage, x.vacancy)}</Badge>
                  </span>
                  <span className="text-[13px] text-text-secondary">{x.vacancy?.title ?? "Вакансия не указана"}</span>
                  <ApplicantNextStep applicant={x} />
                </button>
              </li>
            ))}
            {!items.length && <li className="px-4 py-10 text-center text-text-secondary">{loading ? "Загружаем…" : "Никого не нашли"}</li>}
          </ul>
          {total > PAGE_SIZE && (
            <div className="flex items-center justify-between md:hidden">
              <Button size="sm" variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>Назад</Button>
              <span className="text-[13px] text-text-secondary">{page} из {Math.ceil(total / PAGE_SIZE)}</span>
              <Button size="sm" variant="outline" disabled={page * PAGE_SIZE >= total} onClick={() => setPage(page + 1)}>Дальше</Button>
            </div>
          )}
          <div className="hidden md:block">
          <DataTable
            columns={columns}
            data={items}
            page={page}
            pageSize={PAGE_SIZE}
            total={total}
            onPageChange={setPage}
            density="compact"
            onExport={exportCsv}
            onRowClick={(x: Applicant) => open(x.id)}
            emptyState={loading ? <LoadingCard message="Загружаем соискателей…" height={220} /> : <EmptyState title={hasFilters ? "Никого не нашли" : "Сейчас никого в работе"} description={hasFilters ? "Измените фильтры или этап." : "Добавьте соискателя или назначьте встречу в календаре."} className="py-10" />}
          />
          </div>
        </div>
      )}

      <ApplicantDrawer applicantId={openId} meta={meta} vacancies={vacancies} currentEmployeeId={currentEmployeeId} startHire={params.get("hire") === "1"} onClose={close} onChanged={refresh} onOpen={open} />
      <ApplicantCreateModal
        isOpen={create !== null}
        startsAt={create?.startsAt}
        meta={meta}
        vacancies={vacancies}
        currentEmployeeId={currentEmployeeId}
        defaultVacancyId={vacancyFilter ? Number(vacancyFilter) : undefined}
        onClose={() => setCreate(null)}
        onOpen={open}
        onCreated={(id) => {
          setCreate(null);
          refresh();
          open(id);
        }}
      />
      <VacancyModal vacancy={vacancyModal} meta={meta} canHide={canHide} currentEmployeeId={currentEmployeeId} onClose={() => setVacancyModal(null)} onSaved={() => { setVacancyModal(null); refresh(); }} />
    </PageStack>
  );
}
