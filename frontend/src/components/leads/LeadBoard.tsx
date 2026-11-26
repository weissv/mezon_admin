// src/components/leads/LeadBoard.tsx
// Доска воронки: колонки по этапам, перенос карточек мышью
import { useState } from "react";
import clsx from "clsx";
import type { Lead, LeadStatus } from "../../types/lead";
import { LEAD_STATUS_META, formatPhone, formatRelative, needsResponse, shortPersonName, sourceLabel } from "./leadMeta";
import { LeadNextStep, PersonChip } from "./LeadParts";

const BOARD_COLUMNS: LeadStatus[] = ["NEW", "CONTACTED", "MEETING_SCHEDULED", "MEETING_DONE", "ENROLLED", "LOST"];

interface LeadBoardProps {
  leads: Lead[];
  onOpen: (lead: Lead) => void;
  onMove: (lead: Lead, status: LeadStatus) => void;
}

export function LeadBoard({ leads, onOpen, onMove }: LeadBoardProps) {
  const [dragId, setDragId] = useState<number | null>(null);
  const [overColumn, setOverColumn] = useState<LeadStatus | null>(null);
  const dragged = dragId !== null ? leads.find((item) => item.id === dragId) : undefined;

  return (
    <div className="mezon-board mezon-scrollbar" role="list" aria-label="Доска заявок">
      {BOARD_COLUMNS.map((status) => {
        const items = leads.filter((lead) => lead.status === status);
        const meta = LEAD_STATUS_META[status];
        const canDrop = Boolean(dragged && dragged.status !== status);
        return (
          <section
            key={status}
            role="listitem"
            aria-label={`${meta.label}: ${items.length}`}
            className={clsx("mezon-board__column", overColumn === status && canDrop && "mezon-board__column--over")}
            onDragOver={(event) => {
              if (!canDrop) return;
              event.preventDefault();
              setOverColumn(status);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setOverColumn((current) => (current === status ? null : current));
              }
            }}
            onDrop={(event) => {
              event.preventDefault();
              setOverColumn(null);
              if (dragged && dragged.status !== status) onMove(dragged, status);
              setDragId(null);
            }}
          >
            <header className="mezon-board__head" title={meta.hint}>
              <span className="flex min-w-0 items-center gap-2">
                <span className={`mezon-filter-chip__dot mezon-filter-chip__dot--${meta.dot}`} />
                <span className="truncate">{meta.chip}</span>
              </span>
              <span className="mezon-filter-chip__count">{items.length}</span>
            </header>

            <div className="mezon-board__list">
              {items.map((lead) => (
                <button
                  key={lead.id}
                  type="button"
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "move";
                    setDragId(lead.id);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setOverColumn(null);
                  }}
                  onClick={() => onOpen(lead)}
                  className={clsx("mezon-board__card", dragId === lead.id && "mezon-board__card--dragging")}
                >
                  <p className="flex items-center gap-2">
                    {needsResponse(lead) ? <span className="mezon-unread-dot" aria-label="Ещё никто не ответил" /> : null}
                    <span className="truncate text-[13.5px] font-semibold text-primary" title={lead.parentName}>{lead.parentName}</span>
                  </p>
                  <p className="mt-0.5 text-[12.5px] tabular-nums text-text-secondary">{formatPhone(lead.phone)}</p>
                  <p className="mt-0.5 truncate text-[12px] text-text-tertiary">
                    {lead.grade ? `${lead.grade} кл. · ` : ""}
                    {sourceLabel(lead.source)}
                  </p>
                  <div className="mt-2 empty:hidden">
                    <LeadNextStep lead={lead} compact />
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-separator pt-2 text-[12px] text-text-secondary">
                    {lead.assignee ? (
                      <PersonChip size="sm" name={shortPersonName(lead.assignee)} />
                    ) : (
                      <span className="text-[12px] text-text-tertiary">Никто не взял</span>
                    )}
                    {needsResponse(lead) ? null : (
                      <span className="shrink-0 text-[11.5px] tabular-nums text-text-tertiary" title="Когда пришла">
                        {formatRelative(lead.createdAt)}
                      </span>
                    )}
                  </div>
                </button>
              ))}
              {!items.length && (
                <div className={clsx("mezon-board__drop", !canDrop && "border-transparent text-text-quaternary")}>
                  {canDrop ? "Перетащите сюда" : "Пусто"}
                </div>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
