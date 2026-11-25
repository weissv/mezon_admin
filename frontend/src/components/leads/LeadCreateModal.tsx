// src/components/leads/LeadCreateModal.tsx
// Ручное создание заявки: звонок, визит, мессенджер
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Modal } from "../Modal";
import { Button } from "../ui/button";
import { leadsApi, notifyLeadsChanged } from "../../lib/leads-api";
import type { ContactMethod, LeadAssignee } from "../../types/lead";
import { CONTACT_METHOD_LABELS, MANUAL_SOURCES } from "./leadMeta";

interface LeadCreateModalProps {
  isOpen: boolean;
  assignees: LeadAssignee[];
  currentEmployeeId?: number;
  onClose: () => void;
  onCreated: (id: number) => void;
}

const empty = { parentName: "", phone: "+998 ", childName: "", grade: "", source: MANUAL_SOURCES[0], comment: "", assigneeId: "", contactMethod: "call" };

export function LeadCreateModal({ isOpen, assignees, currentEmployeeId, onClose, onCreated }: LeadCreateModalProps) {
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setForm({
        ...empty,
        assigneeId: currentEmployeeId && assignees.some((a) => a.id === currentEmployeeId) ? String(currentEmployeeId) : "",
      });
    }
  }, [isOpen, currentEmployeeId, assignees]);

  const set = (key: keyof typeof empty) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((prev) => ({ ...prev, [key]: event.target.value }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (form.parentName.trim().length < 2) return toast.error("Укажите имя родителя");
    if (form.phone.replace(/\D/g, "").length < 9) return toast.error("Укажите телефон");
    setSaving(true);
    try {
      const lead = await leadsApi.create({
        parentName: form.parentName.trim(),
        phone: form.phone,
        childName: form.childName.trim() || null,
        grade: form.grade ? Number(form.grade) : null,
        source: form.source,
        comment: form.comment.trim() || null,
        assigneeId: form.assigneeId ? Number(form.assigneeId) : null,
        contactMethod: (form.contactMethod || null) as ContactMethod | null,
      });
      toast.success(`Заявка #${lead.id} создана`);
      notifyLeadsChanged();
      onCreated(lead.id);
    } catch (error: any) {
      toast.error("Заявка не создана", { description: error?.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Новая заявка"
      eyebrow="Приём"
      description="Для звонков, визитов и сообщений в мессенджерах — чтобы все обращения были в одной воронке."
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5">
            <span className="mezon-form-label">Родитель *</span>
            <input className="mezon-field" value={form.parentName} onChange={set("parentName")} maxLength={100} autoFocus />
          </label>
          <label className="space-y-1.5">
            <span className="mezon-form-label">Телефон *</span>
            <input className="mezon-field" type="tel" value={form.phone} onChange={set("phone")} maxLength={32} />
          </label>
          <label className="space-y-1.5">
            <span className="mezon-form-label">Ребёнок</span>
            <input className="mezon-field" value={form.childName} onChange={set("childName")} maxLength={100} />
          </label>
          <label className="space-y-1.5">
            <span className="mezon-form-label">Класс</span>
            <select className="mezon-field" value={form.grade} onChange={set("grade")}>
              <option value="">Не указан</option>
              {Array.from({ length: 11 }, (_, index) => index + 1).map((grade) => (
                <option key={grade} value={grade}>{grade} класс</option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5">
            <span className="mezon-form-label">Откуда</span>
            <select className="mezon-field" value={form.source} onChange={set("source")}>
              {MANUAL_SOURCES.map((source) => (
                <option key={source} value={source}>{source}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5">
            <span className="mezon-form-label">Удобнее связаться</span>
            <select className="mezon-field" value={form.contactMethod} onChange={set("contactMethod")}>
              {Object.entries(CONTACT_METHOD_LABELS).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5">
            <span className="mezon-form-label">Ответственный</span>
            <select className="mezon-field" value={form.assigneeId} onChange={set("assigneeId")}>
              <option value="">Не назначен</option>
              {assignees.map((assignee) => (
                <option key={assignee.id} value={assignee.id}>{assignee.name}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="block space-y-1.5">
          <span className="mezon-form-label">Комментарий</span>
          <textarea className="mezon-field min-h-[80px] resize-y" value={form.comment} onChange={set("comment")} maxLength={2000} />
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Отмена</Button>
          <Button type="submit" isLoading={saving}>Создать</Button>
        </div>
      </form>
    </Modal>
  );
}
