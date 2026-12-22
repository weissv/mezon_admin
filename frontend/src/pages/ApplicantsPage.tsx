// src/pages/ApplicantsPage.tsx
// Соискатели: календарь встреч, доска подбора, список и вакансии
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import clsx from "clsx";
import Papa from "papaparse";
import { toast } from "sonner";
import { Briefcase, CalendarDays, Columns3, List, Plus, Search, X } from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { FULL_ACCESS_ROLES } from "../lib/modules";
import { applicantError, applicantsApi, notifyApplicantsChanged } from "../lib/applicants-api";
import { PageHeader, PageStack } from "../components/ui/page";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/button";
import { EmptyState } from "../components/ui/EmptyState";
import { LoadingCard } from "../components/ui/LoadingState";
import { DataTable } from "../components/DataTable/DataTable";
import { PersonChip } from "../components/leads/LeadParts";
import { formatPhone, formatRelative, shortPersonName } from "../components/leads/leadMeta";
import { ApplicantBoard } from "../components/applicants/ApplicantBoard";
import { ApplicantCalendar } from "../components/applicants/ApplicantCalendar";
import { ApplicantCreateModal } from "../components/applicants/ApplicantCreateModal";
import { ApplicantDrawer } from "../components/applicants/ApplicantDrawer";
import { ApplicantNextStep } from "../components/applicants/ApplicantNextStep";
import { VacancyList } from "../components/applicants/VacancyList";
import { VacancyModal } from "../components/applicants/VacancyModal";
import { CLOSED_STAGES, OPEN_STAGES, STAGE_META, nextStep, stageLabel } from "../components/applicants/applicantMeta";
import type { Applicant, ApplicantFilters, ApplicantMeta, ApplicantStage, ApplicantStats, Vacancy } from "../types/applicant";
import "../styles/applicants.css";

type View = "calendar" | "board" | "list" | "vacancies";
type StageFilter = "open" | "awaiting" | "all" | ApplicantStage;
const PAGE_SIZE = 50;

const TABS = [
  { id: "calendar", label: "Календарь", icon: CalendarDays },
  { id: "board", label: "Доска", icon: Columns3 },
  { id: "list", label: "Список", icon: List },
  { id: "vacancies", label: "Вакансии", icon: Briefcase },
] as const;

export default function ApplicantsPage() {
  const { user } = useAuth();
  const currentEmployeeId = user?.employee?.id;
  const canHide = Boolean(user && FULL_ACCESS_ROLES.includes(user.role));
  const [params, setParams] = useSearchParams();
  const view = (params.get("view") as View) || "calendar";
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
    if (view === "list") {
      if (stageFilter === "open") result.stage = OPEN_STAGES;
      else if (stageFilter === "awaiting") result.awaitingResult = true;
      else if (stageFilter !== "all") result.stage = [stageFilter];
    }
    return result;
  }, [query, vacancyFilter, responsible, stageFilter, view]);

  const loadSummary = useCallback(() => {
    applicantsApi.stats().then(setStats).catch(() => undefined);
    applicantsApi.vacancies().then(setVacancies).catch(() => undefined);
  }, []);

  const loadItems = useCallback(async () => {
    if (view !== "board" && view !== "list") return;
    setLoading(true);
    try {
      const result = view === "board" ? await applicantsApi.list(filters, 1, 300) : await applicantsApi.list(filters, page, PAGE_SIZE);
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
  const open = useCallback((id: number) => patchParams({ id: String(id) }), [patchParams]);
  const close = useCallback(() => patchParams({ id: null }), [patchParams]);

  const move = async (applicant: Applicant, stage: ApplicantStage) => {
    if ((stage === "DECISION" || stage === "HIRED") && applicant.trialPending) {
      open(applicant.id);
      toast.info("По вакансии нужен пробный этап. Проведите его или укажите причину в карточке");
      return;
    }
    setItems((current) => current.map((x) => (x.id === applicant.id ? { ...x, stage } : x)));
    try {
      await applicantsApi.update(applicant.id, { stage });
      notifyApplicantsChanged();
    } catch (error) {
      toast.error("Этап не изменён", { description: applicantError(error) });
    }
    refresh();
  };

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
      const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `соискатели-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      toast.error("Не удалось выгрузить", { description: applicantError(error) });
    }
  };

  const hasFilters = Boolean(search || vacancyFilter || responsible || (view === "list" && stageFilter !== "open"));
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

  const missed = stats?.last30Days;
  const tiles = [
    { label: "Встреч сегодня", value: stats?.meetingsToday, hint: "собеседования и пробные", onClick: () => patchParams({ view: null }) },
    { label: "Ждут итога", value: stats?.awaitingResult, hint: "встреча прошла, итога нет", tone: (stats?.awaitingResult ?? 0) > 0 ? "danger" : "", onClick: () => filter({ view: "list", stage: "awaiting" }) },
    { label: "В работе", value: stats?.open, hint: "соискателей", onClick: () => filter({ view: "list", stage: null }) },
    { label: "Не состоялось", value: missed ? (missed.meetings ? `${Math.round((missed.missed / missed.meetings) * 100)}%` : "—") : undefined, hint: missed ? `${missed.missed} из ${missed.meetings} встреч за 30 дней` : "за 30 дней" },
    { label: "Открыто вакансий", value: stats?.openVacancies, hint: "ищем сейчас", onClick: () => patchParams({ view: "vacancies" }) },
  ];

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
        description="Подбор сотрудников: кто придёт, чем закончилась встреча и что дальше."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="mezon-tabs" role="tablist" aria-label="Вид">
              {TABS.map((tab) => (
                <button key={tab.id} type="button" role="tab" aria-selected={view === tab.id} className={clsx("mezon-tab", view === tab.id && "mezon-tab--active")} onClick={() => patchParams({ view: tab.id === "calendar" ? null : tab.id })}>
                  <tab.icon className="hidden sm:block" /> {tab.label}
                </button>
              ))}
            </div>
            {view === "vacancies" ? (
              <Button onClick={() => setVacancyModal("new")}><Plus className="h-4 w-4" /> Новая вакансия</Button>
            ) : (
              <Button onClick={() => setCreate({})}><Plus className="h-4 w-4" /> Новый соискатель</Button>
            )}
          </div>
        }
      />

      <dl className="mezon-stats mezon-stats--grid !grid-cols-2 md:!grid-cols-3 xl:!grid-cols-5">
        {tiles.map((tile) => (
          <div
            key={tile.label}
            role={tile.onClick ? "button" : undefined}
            tabIndex={tile.onClick ? 0 : undefined}
            className={clsx("mezon-stat", tile.tone && `mezon-stat--${tile.tone}`, tile.onClick && "mezon-stat--interactive")}
            onClick={tile.onClick}
            onKeyDown={(event) => {
              if (tile.onClick && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                tile.onClick();
              }
            }}
          >
            <dt className="mezon-stat__label">{tile.label}</dt>
            <dd className="mezon-stat__value">{tile.value ?? "—"}</dd>
            <dd className="mezon-stat__hint">{tile.hint}</dd>
          </div>
        ))}
      </dl>

      {view === "calendar" && <ApplicantCalendar meta={meta} refreshKey={refreshKey} onOpen={open} onCreateAt={(startsAt) => setCreate({ startsAt })} />}

      {view === "vacancies" && (
        <VacancyList
          vacancies={vacancies}
          onCreate={() => setVacancyModal("new")}
          onEdit={setVacancyModal}
          onShowApplicants={(vacancy) => filter({ view: "list", stage: "all", vacancy: String(vacancy.id) })}
          onChanged={refresh}
        />
      )}

      {(view === "board" || view === "list") && (
        <div className="space-y-3">
          {view === "list" && (
            <div className="mezon-filter-chips" role="group" aria-label="Этап">
              {chip("open", "В работе", stats?.open)}
              {chip("awaiting", "Ждут итога", stats?.awaitingResult, "danger")}
              <span className="mezon-filter-chips__divider" aria-hidden="true" />
              {OPEN_STAGES.map((stage) => chip(stage, STAGE_META[stage].chip, stats?.counts[stage], STAGE_META[stage].dot))}
              <span className="mezon-filter-chips__divider" aria-hidden="true" />
              {CLOSED_STAGES.map((stage) => chip(stage, STAGE_META[stage].chip, stats?.counts[stage], STAGE_META[stage].dot))}
              <span className="mezon-filter-chips__divider" aria-hidden="true" />
              {chip("all", "Все", stats?.total)}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <label className="mezon-input-shell min-w-[240px] !basis-full lg:!basis-0 lg:max-w-[440px]">
              <Search className="mezon-input-shell__icon h-4 w-4" />
              <input className="mezon-field" placeholder="Имя или телефон" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Поиск соискателей" />
            </label>
            <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
              <select className="mezon-field w-[220px]" value={vacancyFilter} onChange={(e) => filter({ vacancy: e.target.value })} aria-label="Вакансия">
                <option value="">Все вакансии</option>
                {vacancies.map((v) => <option key={v.id} value={v.id}>{v.title}{v.status === "CLOSED" ? " (закрыта)" : ""}</option>)}
              </select>
              <select className="mezon-field w-[196px]" value={responsible} onChange={(e) => filter({ responsible: e.target.value })} aria-label="Ответственный">
                <option value="">Все ответственные</option>
                <option value="me">Мои</option>
                <option value="none">Без ответственного</option>
                {meta?.responsibles.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              {hasFilters && <Button variant="ghost" onClick={reset}><X className="h-4 w-4" /> Сбросить</Button>}
            </div>
          </div>
          {view === "list" ? (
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
          ) : loading && !items.length ? (
            <LoadingCard message="Загружаем доску…" height={220} />
          ) : (
            <>
              <ApplicantBoard applicants={items} onOpen={open} onMove={move} />
              <p className="text-[12.5px] text-text-tertiary">Кто не подошёл или отказался, есть в «Списке».</p>
            </>
          )}
        </div>
      )}

      <ApplicantDrawer applicantId={openId} meta={meta} vacancies={vacancies} currentEmployeeId={currentEmployeeId} onClose={close} onChanged={refresh} onOpen={open} />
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
