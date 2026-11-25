// src/components/telegram/TelegramConnectCard.tsx
// Привязка Telegram: одноразовая ссылка, статус доставки, отвязка, категории уведомлений
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Copy, ExternalLink, Link2Off, Send, TriangleAlert } from "lucide-react";
import { api } from "../../lib/api";
import { Button } from "../ui/button";
import { Spinner } from "../ui/LoadingState";

interface TelegramStatus {
  userId: number;
  botReady: boolean;
  botUsername: string | null;
  linked: boolean;
  username: string | null;
  linkedAt: string | null;
  deliveryBlocked: boolean;
  categories: Array<{ key: string; label: string; description: string; enabled: boolean }>;
}

interface TelegramConnectCardProps {
  /** Чужой пользователь (для админа в карточке пользователя). Без него — текущий пользователь. */
  userId?: number;
  /** Показывать настройки категорий (только для себя) */
  showPreferences?: boolean;
}

export function TelegramConnectCard({ userId, showPreferences = false }: TelegramConnectCardProps) {
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const isSelf = userId === undefined;
  const query = isSelf ? "" : `?userId=${userId}`;

  const load = useCallback(async () => {
    try {
      setStatus(await api.get<TelegramStatus>(`/api/telegram/status${query}`));
    } catch (error: any) {
      toast.error("Не удалось получить статус Telegram", { description: error?.message });
    }
  }, [query]);

  useEffect(() => {
    void load();
  }, [load]);

  // Пока ссылка открыта, проверяем, не привязался ли пользователь
  useEffect(() => {
    if (!link || status?.linked) return;
    const id = setInterval(() => void load(), 4000);
    return () => clearInterval(id);
  }, [link, status?.linked, load]);

  useEffect(() => {
    if (status?.linked) setLink(null);
  }, [status?.linked]);

  const createLink = async () => {
    setBusy(true);
    try {
      const result = await api.post<{ url: string; expiresAt: string }>("/api/telegram/link", isSelf ? {} : { userId });
      setLink(result);
      if (isSelf) window.open(result.url, "_blank", "noopener,noreferrer");
    } catch (error: any) {
      toast.error("Ссылка не создана", { description: error?.message });
    } finally {
      setBusy(false);
    }
  };

  const unlink = async () => {
    setBusy(true);
    try {
      setStatus(await api.delete<TelegramStatus>(`/api/telegram/link${query}`));
      toast.success("Telegram отвязан");
    } catch (error: any) {
      toast.error("Не удалось отвязать", { description: error?.message });
    } finally {
      setBusy(false);
    }
  };

  const sendTest = async () => {
    setBusy(true);
    try {
      await api.post("/api/telegram/test");
      toast.success("Проверочное сообщение отправлено");
      void load();
    } catch (error: any) {
      toast.error("Не доставлено", { description: error?.message });
      void load();
    } finally {
      setBusy(false);
    }
  };

  const togglePref = async (key: string, enabled: boolean) => {
    if (!status) return;
    setStatus({ ...status, categories: status.categories.map((c) => (c.key === key ? { ...c, enabled } : c)) });
    try {
      setStatus(await api.put<TelegramStatus>("/api/telegram/prefs", { prefs: { [key]: enabled } }));
    } catch (error: any) {
      toast.error("Настройка не сохранена", { description: error?.message });
      void load();
    }
  };

  if (!status) {
    return (
      <div className="flex justify-center py-6">
        <Spinner />
      </div>
    );
  }

  const botName = status.botUsername ? `@${status.botUsername}` : "бот школы";

  return (
    <div className="space-y-4">
      {!status.botReady && (
        <p className="flex items-start gap-2 rounded-md bg-tint-orange px-3 py-2 text-[13px] text-[var(--text-warning)]">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          Бот сейчас не запущен на сервере — уведомления временно не отправляются.
        </p>
      )}

      {status.linked ? (
        <div className="space-y-3">
          <p className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--text-success)]">
            <CheckCircle2 className="h-4 w-4" />
            Подключён{status.username ? ` · @${status.username}` : ""}
          </p>
          {status.deliveryBlocked && (
            <p className="flex items-start gap-2 rounded-md bg-tint-orange px-3 py-2 text-[13px] text-[var(--text-warning)]">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
              Бот не может написать: {isSelf ? "откройте" : "сотруднику нужно открыть"} {botName} и нажать «Старт».
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {isSelf && (
              <Button size="sm" variant="outline" isLoading={busy} onClick={sendTest}>
                <Send className="h-4 w-4" /> Проверить связь
              </Button>
            )}
            <Button size="sm" variant="ghost" disabled={busy} onClick={unlink}>
              <Link2Off className="h-4 w-4" /> Отвязать
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-[13px] text-text-secondary">
            {isSelf
              ? `Подключите ${botName}: сюда будут приходить заявки, согласования и сводка дня. Ссылка одноразовая и действует 15 минут.`
              : `Создайте одноразовую ссылку и отправьте её сотруднику. Ссылка действует 15 минут.`}
          </p>
          {link ? (
            <div className="space-y-2">
              <div className="flex gap-2">
                <input className="mezon-field" readOnly value={link.url} onFocus={(event) => event.target.select()} />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => navigator.clipboard?.writeText(link.url).then(() => toast.success("Ссылка скопирована"))}
                  aria-label="Скопировать ссылку"
                >
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
              <p className="text-[12px] text-text-tertiary">Ждём подтверждения в Telegram…</p>
            </div>
          ) : (
            <Button size="sm" isLoading={busy} disabled={!status.botReady} onClick={createLink}>
              <ExternalLink className="h-4 w-4" /> {isSelf ? "Подключить Telegram" : "Создать ссылку"}
            </Button>
          )}
        </div>
      )}

      {showPreferences && status.linked && status.categories.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="mezon-form-label mb-1">Что присылать</legend>
          {status.categories.map((category) => (
            <label key={category.key} className="flex cursor-pointer items-start gap-3 rounded-md px-1 py-1.5 hover:bg-fill-quaternary">
              <input
                type="checkbox"
                className="mt-1"
                checked={category.enabled}
                onChange={(event) => togglePref(category.key, event.target.checked)}
              />
              <span>
                <span className="block text-[13.5px] font-medium text-primary">{category.label}</span>
                <span className="block text-[12.5px] text-text-tertiary">{category.description}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
