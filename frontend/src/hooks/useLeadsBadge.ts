// src/hooks/useLeadsBadge.ts
// Счётчики для бейджей в меню: новые заявки с сайта и встречи с соискателями без итога.
// Опрос раз в минуту, на скрытой вкладке — пауза.
import { useCallback, useEffect, useState } from "react";
import { leadsApi, LEADS_CHANGED_EVENT } from "../lib/leads-api";
import { tasksApi, TASKS_CHANGED_EVENT } from "../lib/tasks-api";
import { applicantsApi, APPLICANTS_CHANGED_EVENT } from "../lib/applicants-api";

const REFRESH_MS = 60_000;

export const useLeadsBadge = (enabled: boolean) => useCountBadge(enabled, leadsApi.newCount, LEADS_CHANGED_EVENT);
export const useApplicantsBadge = (enabled: boolean) =>
  useCountBadge(enabled, applicantsApi.awaitingCount, APPLICANTS_CHANGED_EVENT);
export const useTasksBadge = (enabled: boolean) => useCountBadge(enabled, tasksApi.attention, TASKS_CHANGED_EVENT);

function useCountBadge(enabled: boolean, fetchCount: () => Promise<{ count: number }>, changedEvent: string) {
  const [count, setCount] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const result = await fetchCount();
      setCount(result?.count ?? 0);
    } catch {
      // бейдж — второстепенная информация, ошибки не показываем
    }
  }, [fetchCount]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();

    const tick = () => {
      if (!document.hidden) void refresh();
    };
    const id = setInterval(tick, REFRESH_MS);
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(changedEvent, refresh);

    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(changedEvent, refresh);
    };
  }, [enabled, refresh, changedEvent]);

  return enabled ? count : 0;
}
