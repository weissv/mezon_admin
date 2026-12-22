// src/components/applicants/ApplicantNextStep.tsx
import clsx from "clsx";
import type { Applicant } from "../../types/applicant";
import { TONE_CLASS, nextStep } from "./applicantMeta";

/** «Что дальше» по соискателю: внести итог, ближайшая встреча или что назначить */
export function ApplicantNextStep({ applicant, compact = false }: { applicant: Applicant; compact?: boolean }) {
  const step = nextStep(applicant);
  if (!step) return compact ? null : <span className="text-text-quaternary">—</span>;
  return (
    <div className={clsx("min-w-0", compact ? "text-[12px]" : "max-w-[190px] text-[12.5px]", TONE_CLASS[step.tone])}>
      <p className="truncate" title={step.title}>{step.title}</p>
      {step.detail ? <p className="truncate font-normal tabular-nums opacity-80">{step.detail}</p> : null}
    </div>
  );
}
