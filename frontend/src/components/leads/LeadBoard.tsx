// src/components/leads/LeadBoard.tsx
// Доска воронки: колонки по этапам, перенос карточек мышью
import { useState } from "react";
import clsx from "clsx";
import { CalendarClock, Phone } from "lucide-react";
import type { Lead, LeadStatus } from "../../types/lead";
import { LEAD_STATUS_META, formatDateTime, formatPhone, formatRelative, shortPersonName, sourceLabel } from "./leadMeta";

const BOARD_COLUMNS: LeadStatus[] = ["NEW", "CONTACTED", "MEETING_SCHEDULED", "MEETING_DONE", "ENROLLED", "LOST"];

interface LeadBoardProps {
  leads: Lead[];
  onOpen: (lead: Lead) => void;
  onMove: (lead: Lead, status: LeadStatus) => void;
}

export function LeadBoard({ leads, onOpen, onMove }: LeadBoardProps) {
  const [dragId, setDragId] = useState<number | null>(null);
  const [overColumn, setOverColumn] = useState<LeadStatus | null>(null);

  return (
    <div className="flex gap-3 overflow-x-auto pb-2 mezon-scrollbar" role="list" aria-label="Доска заявок">
      {BOARD_COLUMNS.map((status) => {
        const items = leads.filter((lead) => lead.status === status);
        const meta = LEAD_STATUS_META[status];
        return (
          <section
            key={status}
            role="listitem"
            aria-label={meta.label}
            className={clsx(
              "flex w-[260px] shrink-0 flex-col rounded-[var(--radius-xl)] border border-border-card bg-bg-inset p-2 transition-colors",
              overColumn === status && "border-accent bg-accent-tint"
            )}
            onDragOver={(event) => {
              event.preventDefault();
              setOverColumn(status);
            }}
            onDragLeave={() => setOverColumn((current) => (current === status ? null : current))}
            onDrop={(event) => {
              event.preventDefault();
              setOverColumn(null);
              const lead = leads.find((item) => item.id === dragId);
              if (lead && lead.status !== status) onMove(lead, status);
              setDragId(null);
            }}
          >
            <header className="flex items-center justify-between px-2 py-1.5">
              <span className="flex items-center gap-2 text-[13px] font-semibold text-primary">
                <span className={`mezon-filter-chip__dot mezon-filter-chip__dot--${meta.dot}`} />
                {meta.label}
              </span>
              <span className="text-[12px] text-text-tertiary">{items.length}</span>
            </header>
            <div className="flex min-h-[80px] flex-col gap-2">
              {items.map((lead) => (
                <button
                  key={lead.id}
                  type="button"
                  draggable
                  onDragStart={() => setDragId(lead.id)}
                  onDragEnd={() => setDragId(null)}
                  onClick={() => onOpen(lead)}
                  className={clsx(
                    "mezon-card cursor-grab text-left active:cursor-grabbing",
                    dragId === lead.id && "opacity-50"
                  )}
                  style={{ padding: "10px 12px" }}
                >
                  <p className="truncate text-[13.5px] font-semibold text-primary">{lead.parentName}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-text-secondary">
                    <Phone className="h-3 w-3" /> {formatPhone(lead.phone)}
                  </p>
                  <p className="mt-1 text-[12px] text-text-tertiary">
                    {lead.grade ? `${lead.grade} кл. · ` : ""}{sourceLabel(lead.source)}
                  </p>
                  {lead.meetingAt && status === "MEETING_SCHEDULED" && (
                    <p className="mt-1 flex items-center gap-1.5 text-[12px] font-medium text-accent">
                      <CalendarClock className="h-3 w-3" /> {formatDateTime(lead.meetingAt)}
                    </p>
                  )}
                  <p className="mt-1.5 flex items-center justify-between text-[11.5px] text-text-tertiary">
                    <span>{lead.assignee ? shortPersonName(lead.assignee) : "Без ответственного"}</span>
                    <span>{formatRelative(lead.createdAt)}</span>
                  </p>
                </button>
              ))}
              {!items.length && <p className="px-2 py-4 text-center text-[12px] text-text-quaternary">Пусто</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}
