// src/components/applicants/MeetingResultForm.tsx
// Итог встречи: пришёл ли, вывод, оценка по критериям и что дальше — одним сохранением
import { useState } from "react";
import clsx from "clsx";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { applicantError, applicantsApi } from "../../lib/applicants-api";
import type { ApplicantDetail, ApplicantMeta, ApplicantStage, Meeting, MeetingResultPayload, Verdict } from "../../types/applicant";
import { TRIAL_LABELS, VERDICT_META, stageLabel } from "./applicantMeta";
import { ReasonPicker } from "./ReasonPicker";

type Outcome = MeetingResultPayload["outcome"];

const OUTCOMES: Array<[Outcome, string]> = [
  ["ATTENDED", "Пришёл"],
  ["NO_SHOW", "Не пришёл"],
  ["CANCELLED", "Предупредил, что не придёт"],
  ["RESCHEDULED", "Перенести"],
];

interface Props {
  applicant: ApplicantDetail;
  meeting: Meeting;
  meta: ApplicantMeta | null;
  initialOutcome?: Outcome;
  onCancel: () => void;
  onSaved: (applicant: ApplicantDetail) => void;
}

export function MeetingResultForm({ applicant, meeting, meta, initialOutcome, onCancel, onSaved }: Props) {
  const future = new Date(meeting.startsAt).getTime() > Date.now();
  const initial = initialOutcome ?? (meeting.outcome !== "PLANNED" ? meeting.outcome : future ? "RESCHEDULED" : "ATTENDED");
  const [outcome, setOutcome] = useState<Outcome>(initial);
  const [verdict, setVerdict] = useState<Verdict | null>(meeting.verdict);
  const [scores, setScores] = useState<Record<string, number>>(meeting.scores ?? {});
  const [summary, setSummary] = useState(meeting.summary ?? "");
  const [newStartsAt, setNewStartsAt] = useState("");
  const [next, setNext] = useState<ApplicantStage | "">("");
  const [reason, setReason] = useState("");
  const [skipReason, setSkipReason] = useState("");
  const [saving, setSaving] = useState(false);

  const category = applicant.vacancy?.category ?? "TEACHING";
  const trialFormat = applicant.vacancy?.trialFormat ?? "NONE";
  // Состоявшийся пробный этап закрывает требование вакансии
  const trialLeft = applicant.trialPending && !(meeting.kind !== "INTERVIEW" && outcome === "ATTENDED");
  const criteria = meta?.criteria[category][meeting.kind] ?? [];

  const nextOptions: ApplicantStage[] =
    outcome === "ATTENDED"
      ? [...(trialLeft && meeting.kind === "INTERVIEW" ? (["TRIAL"] as const) : []), "DECISION", "RESERVE", "REJECTED", "DECLINED"]
      : outcome === "RESCHEDULED"
      ? []
      : ["REJECTED", "DECLINED", "RESERVE"];

  const chooseVerdict = (value: Verdict) => {
    setVerdict(value);
    setReason("");
    setNext(value === "FIT" ? (trialLeft && meeting.kind === "INTERVIEW" ? "TRIAL" : "DECISION") : value === "NOT_FIT" ? "REJECTED" : "");
  };

  const chooseOutcome = (value: Outcome) => {
    setOutcome(value);
    setNext("");
    setReason("");
  };

  const chooseNext = (value: ApplicantStage | "") => {
    setNext(value);
    setReason(value === "REJECTED" && outcome === "NO_SHOW" ? "Не пришёл на встречу" : "");
  };

  const needsSkip = next === "DECISION" && trialLeft;

  const save = async () => {
    if (outcome === "ATTENDED" && !verdict) return toast.error("Отметьте, подходит ли человек");
    if ((next === "REJECTED" || next === "DECLINED") && !reason.trim()) return toast.error("Укажите причину");
    if (needsSkip && !skipReason.trim()) return toast.error("Укажите, почему решаете без пробного этапа");
    setSaving(true);
    try {
      const saved = await applicantsApi.setResult(meeting.id, {
        outcome,
        verdict: outcome === "ATTENDED" ? verdict : null,
        scores: outcome === "ATTENDED" ? scores : null,
        summary: summary.trim() || null,
        newStartsAt: outcome === "RESCHEDULED" && newStartsAt ? new Date(newStartsAt).toISOString() : undefined,
        nextStage: next || undefined,
        closeReason: next === "REJECTED" || next === "DECLINED" || next === "RESERVE" ? reason.trim() || null : undefined,
        trialSkipReason: needsSkip ? skipReason.trim() : undefined,
      });
      toast.success("Итог сохранён");
      onSaved(saved);
    } catch (error) {
      toast.error("Итог не сохранён", { description: applicantError(error) });
    } finally {
      setSaving(false);
    }
  };

  const chip = (active: boolean) => clsx("mezon-filter-chip", active && "mezon-filter-chip--active");

  return (
    <div className="space-y-4 border-t border-separator pt-4">
      <div className="mezon-filter-chips apl-chips" role="radiogroup" aria-label="Состоялась ли встреча">
        {OUTCOMES.filter(([value]) => !(future && (value === "ATTENDED" || value === "NO_SHOW"))).map(([value, label]) => (
          <button key={value} type="button" role="radio" aria-checked={outcome === value} className={chip(outcome === value)} onClick={() => chooseOutcome(value)}>
            {label}
          </button>
        ))}
      </div>

      {outcome === "ATTENDED" && (
        <>
          <div className="space-y-2">
            <p className="mezon-form-label">Вывод</p>
            <div className="mezon-filter-chips apl-chips" role="radiogroup" aria-label="Вывод">
              {(Object.keys(VERDICT_META) as Verdict[]).map((value) => (
                <button key={value} type="button" role="radio" aria-checked={verdict === value} className={chip(verdict === value)} onClick={() => chooseVerdict(value)}>
                  {VERDICT_META[value].label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <p className="mezon-form-label">Оценка, если есть что отметить</p>
            {criteria.map((name) => (
              <div key={name} className="flex items-center justify-between gap-3">
                <span className="text-[13px] text-text-secondary">{name}</span>
                <span className="flex gap-1" role="radiogroup" aria-label={name}>
                  {[1, 2, 3, 4, 5].map((value) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={scores[name] === value}
                      className={clsx("apl-score", (scores[name] ?? 0) >= value && "apl-score--on")}
                      onClick={() =>
                        setScores((current) => {
                          const { [name]: previous, ...rest } = current;
                          return previous === value ? rest : { ...rest, [name]: value };
                        })
                      }
                    >
                      {value}
                    </button>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      {outcome === "RESCHEDULED" && (
        <label className="block space-y-1.5">
          <span className="mezon-form-label">Новое время</span>
          <input type="datetime-local" className="mezon-field sm:w-auto" value={newStartsAt} onChange={(e) => setNewStartsAt(e.target.value)} />
          <span className="block text-[12px] text-text-tertiary">Можно оставить пустым, если пока не договорились</span>
        </label>
      )}

      <label className="block space-y-1.5">
        <span className="mezon-form-label">Коротко о встрече</span>
        <textarea
          className="mezon-field min-h-[64px] resize-y"
          value={summary}
          maxLength={2000}
          placeholder="Что получилось, что нет, о чём договорились. Только о работе: внешность, религию и здоровье не записываем"
          onChange={(e) => setSummary(e.target.value)}
        />
      </label>

      {nextOptions.length > 0 && (
        <div className="space-y-2">
          <p className="mezon-form-label">Что дальше</p>
          <div className="mezon-filter-chips apl-chips" role="radiogroup" aria-label="Что дальше">
            <button type="button" role="radio" aria-checked={next === ""} className={chip(next === "")} onClick={() => chooseNext("")}>
              Пока не решили
            </button>
            {nextOptions.map((stage) => (
              <button key={stage} type="button" role="radio" aria-checked={next === stage} className={chip(next === stage)} onClick={() => chooseNext(stage)}>
                {stageLabel(stage, applicant.vacancy)}
              </button>
            ))}
          </div>
        </div>
      )}
      {(next === "REJECTED" || next === "DECLINED") && (
        <ReasonPicker
          key={next}
          label={next === "REJECTED" ? "Почему не подошёл?" : "Почему отказался?"}
          presets={next === "REJECTED" ? meta?.rejectReasons[category] ?? [] : meta?.declineReasons ?? []}
          value={reason}
          onChange={setReason}
        />
      )}
      {needsSkip && (
        <label className="block space-y-1.5">
          <span className="mezon-form-label">По вакансии нужен {TRIAL_LABELS[trialFormat].toLowerCase()}. Почему решаете без него?</span>
          <input className="mezon-field" value={skipReason} maxLength={300} onChange={(e) => setSkipReason(e.target.value)} />
        </label>
      )}

      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>Отмена</Button>
        <Button size="sm" isLoading={saving} onClick={save}>Сохранить итог</Button>
      </div>
    </div>
  );
}
