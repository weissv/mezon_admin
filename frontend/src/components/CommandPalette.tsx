// src/components/CommandPalette.tsx
// Быстрый переход к любому разделу: ⌘K / Ctrl+K
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import clsx from "clsx";
import { CornerDownLeft, Search } from "lucide-react";
import { MODULE_SECTION_LABELS } from "../lib/modules";
import { getModuleIcon } from "../lib/moduleIcons";
import { useNavLinks } from "../hooks/useNavLinks";

// Синонимы, чтобы раздел находился по привычным словам
const KEYWORDS: Record<string, string> = {
  "/dashboard": "главная сводка обзор",
  "/children": "ученики учащиеся контингент дети",
  "/groups": "классы группы",
  "/employees": "сотрудники кадры персонал учителя педагоги",
  "/schedule": "расписание уроки звонки",
  "/exams": "контрольные тесты экзамены",
  "/attendance": "посещаемость табель отметки",
  "/finance": "финансы деньги оплата касса банк должники дебиторы зарплата транзакции накладные",
  "/staffing": "штатное расписание ставки вакансии нагрузка зарплата",
  "/clubs": "кружки секции дополнительное образование",
  "/security": "безопасность охрана посетители происшествия",
  "/calendar": "календарь события мероприятия",
  "/notifications": "уведомления объявления рассылки напоминания",
  "/action-log": "журнал аудит история действия логи",
  "/knowledge-base": "база знаний статьи инструкции",
  "/ai-assistant": "ии ai ассистент методист чат",
  "/inventory": "склад остатки тмц",
  "/menu": "меню питание столовая",
  "/recipes": "блюда рецепты ингредиенты",
  "/procurement": "закупки заказы поставщики",
  "/maintenance": "заявки ремонт уборка",
  "/documents": "документы приказы договоры",
  "/users": "пользователи учётные записи роли права доступ",
  "/feedback": "баг ошибка обратная связь",
  "/onec-data": "1с одинэс",
  "/integration": "импорт экспорт excel",
};

const normalize = (value: string) => value.toLowerCase().replace(/ё/g, "е");

export function openCommandPalette() {
  window.dispatchEvent(new CustomEvent("mezon:open-command-palette"));
}

export default function CommandPalette() {
  const navigate = useNavigate();
  const { links } = useNavLinks();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsOpen((prev) => !prev);
      }
    };
    const onOpen = () => setIsOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("mezon:open-command-palette", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mezon:open-command-palette", onOpen);
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      setQuery("");
      setActiveIndex(0);
    }
  }, [isOpen]);

  const results = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return links;
    return links.filter((link) => {
      const haystack = normalize(
        [link.label, link.section ? MODULE_SECTION_LABELS[link.section] : "", KEYWORDS[link.path] ?? ""].join(" ")
      );
      return q.split(/\s+/).every((word) => haystack.includes(word));
    });
  }, [links, query]);

  useEffect(() => setActiveIndex(0), [query]);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const go = (path: string, isExternal?: boolean) => {
    setIsOpen(false);
    if (isExternal) window.location.href = path;
    else navigate(path);
  };

  const onInputKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      const target = results[activeIndex];
      if (target) go(target.path, target.isExternal);
    } else if (e.key === "Escape") {
      setIsOpen(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="mezon-palette" role="dialog" aria-modal="true" aria-label="Быстрый переход">
      <div className="mezon-palette__overlay" onClick={() => setIsOpen(false)} />
      <div className="mezon-palette__panel macos-animate-scale-in">
        <div className="mezon-palette__search">
          <Search className="h-[18px] w-[18px] shrink-0 text-text-tertiary" />
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder="Перейти к разделу…"
            className="mezon-palette__input"
            aria-controls="mezon-palette-list"
            aria-activedescendant={results[activeIndex] ? `palette-${activeIndex}` : undefined}
          />
          <kbd className="mezon-kbd">Esc</kbd>
        </div>

        <ul ref={listRef} id="mezon-palette-list" className="mezon-palette__list" role="listbox">
          {results.length === 0 ? (
            <li className="mezon-palette__empty">Ничего не найдено по запросу «{query}»</li>
          ) : (
            results.map((link, index) => {
              const Icon = getModuleIcon(link.path);
              return (
                <li
                  key={link.path}
                  id={`palette-${index}`}
                  data-index={index}
                  role="option"
                  aria-selected={index === activeIndex}
                  className={clsx("mezon-palette__item", index === activeIndex && "mezon-palette__item--active")}
                  onMouseMove={() => setActiveIndex(index)}
                  onClick={() => go(link.path, link.isExternal)}
                >
                  <span className="mezon-palette__icon">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="flex-1 min-w-0 truncate">{link.label}</span>
                  <span className="mezon-palette__section">
                    {link.section ? MODULE_SECTION_LABELS[link.section] : ""}
                  </span>
                  {index === activeIndex && <CornerDownLeft className="h-3.5 w-3.5 text-text-tertiary" />}
                </li>
              );
            })
          )}
        </ul>

        <div className="mezon-palette__footer">
          <span><kbd className="mezon-kbd">↑</kbd><kbd className="mezon-kbd">↓</kbd> выбор</span>
          <span><kbd className="mezon-kbd">Enter</kbd> открыть</span>
        </div>
      </div>
    </div>
  );
}
