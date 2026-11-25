// src/hooks/useLeadsBadge.ts
// Число новых заявок с сайта для бейджа в меню. Опрос раз в минуту, на скрытой вкладке — пауза.
import { useCallback, useEffect, useState } from "react";
import { leadsApi, LEADS_CHANGED_EVENT } from "../lib/leads-api";

const REFRESH_MS = 60_000;

export function useLeadsBadge(enabled: boolean) {
  const [count, setCount] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const result = await leadsApi.newCount();
      setCount(result?.count ?? 0);
    } catch {
      // бейдж — второстепенная информация, ошибки не показываем
    }
  }, []);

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
    window.addEventListener(LEADS_CHANGED_EVENT, refresh);

    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(LEADS_CHANGED_EVENT, refresh);
    };
  }, [enabled, refresh]);

  return enabled ? count : 0;
}
