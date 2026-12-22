// src/components/applicants/JournalCells.tsx
// Ячейки журнала: правка на месте, Enter сохраняет и переводит на строку ниже, Esc возвращает как было
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import clsx from "clsx";
import { Check, ChevronDown } from "lucide-react";

/** Та же колонка в соседней строке */
export function focusBelow(element: HTMLElement, step: 1 | -1 = 1) {
  const column = element.dataset.col;
  const cells = [...(element.closest(".apj")?.querySelectorAll<HTMLElement>(`[data-col="${column}"]:not(:disabled)`) ?? [])];
  const next = cells[cells.indexOf(element) + step];
  if (next) next.focus();
  else element.blur();
}

interface TextCellProps {
  col: string;
  label: string;
  value: string;
  onSave: (value: string) => Promise<unknown>;
  multiline?: boolean;
  placeholder?: string;
  disabled?: boolean;
  title?: string;
  className?: string;
  inputMode?: "tel" | "numeric" | "text";
}

export function TextCell({ col, label, value, onSave, multiline, placeholder, disabled, title, className, inputMode }: TextCellProps) {
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const focused = useRef(false);
  const cancelled = useRef(false);

  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value]);

  const commit = async () => {
    focused.current = false;
    if (cancelled.current || draft.trim() === value.trim()) {
      cancelled.current = false;
      setDraft(value);
      return;
    }
    setSaving(true);
    try {
      await onSave(draft.trim());
    } catch {
      setDraft(value); // Сообщение об ошибке показывает журнал
    } finally {
      setSaving(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && !(multiline && event.shiftKey)) {
      event.preventDefault();
      focusBelow(event.currentTarget);
    } else if (event.key === "Escape") {
      event.stopPropagation();
      cancelled.current = true;
      event.currentTarget.blur();
    }
  };

  const shared = {
    "data-col": col,
    "aria-label": label,
    className: clsx("apj-input", saving && "apj-input--saving", className),
    value: draft,
    placeholder,
    disabled,
    title,
    inputMode,
    onFocus: () => {
      focused.current = true;
    },
    onBlur: () => void commit(),
    onKeyDown,
  };
  return multiline ? (
    <Grow value={draft || placeholder || ""}>
      <textarea {...shared} rows={1} maxLength={2000} onChange={(e) => setDraft(e.target.value)} />
    </Grow>
  ) : (
    <input {...shared} onChange={(e) => setDraft(e.target.value)} />
  );
}

/** Поле растёт вместе с текстом: комментарий всегда виден целиком */
export function Grow({ value, children }: { value: string; children: ReactNode }) {
  return <div className="apj-grow" data-value={`${value} `}>{children}</div>;
}

export function ConfirmCell({ checked, label, disabled, onChange }: { checked: boolean; label: string; disabled?: boolean; onChange: (value: boolean) => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      title={checked ? "Подтвердил, что придёт" : "Ещё не подтвердил"}
      disabled={disabled}
      className={clsx("apj-check", checked && "apj-check--on")}
      onClick={() => onChange(!checked)}
    >
      <Check className="h-3.5 w-3.5" strokeWidth={3} />
    </button>
  );
}

/** Подпись видна целиком, а поверх неё лежит обычный список: удобно и мышью, и с клавиатуры, и на телефоне */
export function SelectCell({ col, label, value, onChange, display, className, children }: { col: string; label: string; value: string; onChange: (value: string) => void; display: ReactNode; className?: string; children: ReactNode }) {
  return (
    <span className={clsx("apj-select", className)}>
      {display}
      <ChevronDown className="apj-select__caret" aria-hidden="true" />
      <select data-col={col} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
    </span>
  );
}
