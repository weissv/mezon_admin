// src/components/applicants/ApplicantBoard.tsx
// Доска подбора: этапы колонками, перенос карточек мышью
import { useState } from "react";
import clsx from "clsx";
import type { Applicant, ApplicantStage } from "../../types/applicant";
import { shortPersonName } from "../leads/leadMeta";
import { PersonChip } from "../leads/LeadParts";
import { STAGE_META } from "./applicantMeta";
import { ApplicantNextStep } from "./ApplicantNextStep";

const COLUMNS: ApplicantStage[] = ["NEW", "CONTACTED", "INTERVIEW", "TRIAL", "DECISION", "HIRED", "RESERVE"];

interface Props {
  applicants: Applicant[];
  onOpen: (id: number) => void;
  onMove: (applicant: Applicant, stage: ApplicantStage) => void;
}

export function ApplicantBoard({ applicants, onOpen, onMove }: Props) {
  const [dragId, setDragId] = useState<number | null>(null);
  const [over, setOver] = useState<ApplicantStage | null>(null);
  const dragged = applicants.find((x) => x.id === dragId);
  // На вакансию без пробного этапа в колонку «Пробный этап» не бросают
  const canDrop = (stage: ApplicantStage) =>
    Boolean(dragged && dragged.stage !== stage && !(stage === "TRIAL" && dragged.vacancy?.trialFormat === "NONE"));

  return (
    <div className="mezon-board mezon-scrollbar" role="list" aria-label="Доска соискателей">
      {COLUMNS.map((stage) => {
        const items = applicants.filter((x) => x.stage === stage);
        const meta = STAGE_META[stage];
        return (
          <section
            key={stage}
            role="listitem"
            aria-label={`${meta.label}: ${items.length}`}
            className={clsx("mezon-board__column", over === stage && canDrop(stage) && "mezon-board__column--over")}
            onDragOver={(event) => {
              if (!canDrop(stage)) return;
              event.preventDefault();
              setOver(stage);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver((x) => (x === stage ? null : x));
            }}
            onDrop={(event) => {
              event.preventDefault();
              if (dragged && canDrop(stage)) onMove(dragged, stage);
              setOver(null);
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
              {items.map((applicant) => (
                <button
                  key={applicant.id}
                  type="button"
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "move";
                    setDragId(applicant.id);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setOver(null);
                  }}
                  onClick={() => onOpen(applicant.id)}
                  className={clsx("mezon-board__card", dragId === applicant.id && "mezon-board__card--dragging")}
                >
                  <p className="truncate text-[13.5px] font-semibold text-primary" title={applicant.fullName}>{applicant.fullName}</p>
                  <p className="mt-0.5 truncate text-[12.5px] text-text-secondary">{applicant.vacancy?.title ?? "Вакансия не указана"}</p>
                  <div className="mt-2 empty:hidden"><ApplicantNextStep applicant={applicant} compact /></div>
                  <div className="mt-2.5 border-t border-separator pt-2">
                    <PersonChip size="sm" name={applicant.responsible ? shortPersonName(applicant.responsible) : null} />
                  </div>
                </button>
              ))}
              {!items.length && (
                <div className={clsx("mezon-board__drop", !canDrop(stage) && "border-transparent text-text-quaternary")}>
                  {canDrop(stage) ? "Перетащите сюда" : "Пусто"}
                </div>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
