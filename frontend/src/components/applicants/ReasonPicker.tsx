// src/components/applicants/ReasonPicker.tsx
// Причина: частые варианты кнопками или свой текст
import { useState } from "react";
import clsx from "clsx";

interface ReasonPickerProps {
  label: string;
  presets: string[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

export function ReasonPicker({ label, presets, value, onChange, placeholder }: ReasonPickerProps) {
  const [custom, setCustom] = useState(Boolean(value) && !presets.includes(value));
  return (
    <div className="space-y-2">
      <p className="mezon-form-label">{label}</p>
      <div className="mezon-filter-chips apl-chips" role="radiogroup" aria-label={label}>
        {presets.map((preset) => {
          const active = !custom && value === preset;
          return (
            <button
              key={preset}
              type="button"
              role="radio"
              aria-checked={active}
              className={clsx("mezon-filter-chip", active && "mezon-filter-chip--active")}
              onClick={() => {
                setCustom(false);
                onChange(preset);
              }}
            >
              {preset}
            </button>
          );
        })}
        <button
          type="button"
          role="radio"
          aria-checked={custom}
          className={clsx("mezon-filter-chip", custom && "mezon-filter-chip--active")}
          onClick={() => {
            setCustom(true);
            onChange("");
          }}
        >
          Другое…
        </button>
      </div>
      {custom && (
        <input
          className="mezon-field"
          value={value}
          maxLength={300}
          autoFocus
          aria-label={`${label} Свой вариант`}
          placeholder={placeholder ?? "Коротко и по делу"}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </div>
  );
}
