import { ChangeEvent, DragEvent, useEffect, useMemo, useRef, useState} from 'react';
import { useForm} from 'react-hook-form';
import { z} from 'zod';
import { zodResolver} from '@hookform/resolvers/zod';
import { toast} from 'sonner';
import clsx from 'clsx';
import { UploadCloud} from 'lucide-react';
import { api} from '../../lib/api';
import { ModalNotice, ModalSection} from '../Modal';
import { Button} from '../ui/button';
import { Input} from '../ui/input';
import { FormError} from '../ui/FormError';
import { Document, StudentDocumentCategory, STUDENT_DOCUMENT_CATEGORY_LABELS } from '../../types/document';
import { autoDetectCategory, cleanFileName } from '../children/documentUtils';

const formSchema = z.object({
 name: z.string().min(2, 'Название обязательно'),
 fileUrl: z.string().min(1, 'Добавьте файл или укажите ссылку'),
 templateId: z.coerce.number().optional().nullable(),
 employeeId: z.coerce.number().optional().nullable(),
 childId: z.coerce.number().optional().nullable(),
 category: z.string().optional(),
 description: z.string().optional(),
 issueDate: z.string().optional(),
 fileSize: z.number().optional().nullable(),
 fileType: z.string().optional().nullable(),
});

type DocumentFormData = z.infer<typeof formSchema>;
type DocumentFormProps = { 
 initialData?: Document | null; 
 onSuccess: () => void; 
 onCancel: () => void; 
};

interface Employee { id: number; firstName: string; lastName: string; position: string;}
interface Child { id: number; firstName: string; lastName: string; group?: { id: number; name: string } | null;}
interface Template { id: number; name: string;}

const ALL_CATEGORIES: StudentDocumentCategory[] = [
 'IDENTITY',
 'CONTRACT',
 'APPLICATION',
 'MEDICAL',
 'DIPLOMA',
 'QUESTIONNAIRE',
 'EXPLANATORY',
 'OTHER',
];

export function DocumentForm({ initialData, onSuccess, onCancel}: DocumentFormProps) {
 const [employees, setEmployees] = useState<Employee[]>([]);
 const [children, setChildren] = useState<Child[]>([]);
 const [templates, setTemplates] = useState<Template[]>([]);
 const [isLoading, setIsLoading] = useState(false);

 const {
 register,
 handleSubmit,
 setValue,
 watch,
 formState: { errors, isSubmitting},
} = useForm<DocumentFormData>({
 resolver: zodResolver(formSchema),
 defaultValues: {
 name: initialData?.name || '',
 fileUrl: initialData?.fileUrl || '',
 templateId: initialData?.templateId || null,
 employeeId: initialData?.employeeId || null,
 childId: initialData?.childId || null,
 category: initialData?.category || 'OTHER',
 description: initialData?.description || '',
 issueDate: initialData?.issueDate ? new Date(initialData.issueDate).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
 fileSize: initialData?.fileSize ?? null,
 fileType: initialData?.fileType ?? null,
},
});
 const fileInputRef = useRef<HTMLInputElement | null>(null);
 const [dragActive, setDragActive] = useState(false);
 const [uploading, setUploading] = useState(false);
 const fileUrlValue = watch('fileUrl');
 const uploadedFileName = useMemo(() => {
 const current = fileUrlValue;
 if (!current) return '';
 if (current.startsWith('data:')) return 'Загружен файл (base64)';
 try {
 const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
 const url = new URL(current, base);
 return decodeURIComponent(url.pathname.split('/').pop() || url.hostname);
} catch {
 return current.length > 50 ? `${current.slice(0, 47)}...`: current;
}
}, [fileUrlValue]);

 // Загрузка данных для выпадающих списков
 useEffect(() => {
 setIsLoading(true);
 Promise.all([
 api.get('/api/employees?pageSize=200').catch(() => ({ items: []})),
 api.get('/api/children?pageSize=200').catch(() => ({ items: []})),
 api.get('/api/documents/templates').catch(() => []),
 ])
 .then(([empData, childData, templatesData]) => {
 setEmployees(empData.items || empData || []);
 setChildren(childData.items || childData || []);
 setTemplates(Array.isArray(templatesData) ? templatesData : []);
})
 .finally(() => setIsLoading(false));
}, []);

 const onSubmit = async (data: DocumentFormData) => {
 try {
 // Преобразуем пустые строки / NaN в null
 const payload = {
 ...data,
 category: data.category || 'OTHER',
 description: data.description?.trim() || null,
 issueDate: data.issueDate ? new Date(data.issueDate).toISOString() : null,
 fileSize: data.fileSize ?? null,
 fileType: data.fileType ?? null,
 templateId: data.templateId && !Number.isNaN(data.templateId) ? data.templateId : null,
 employeeId: data.employeeId && !Number.isNaN(data.employeeId) ? data.employeeId : null,
 childId: data.childId && !Number.isNaN(data.childId) ? data.childId : null,
};
 if (initialData) {
 await api.put(`/api/documents/${initialData.id}`, payload);
} else {
 await api.post('/api/documents', payload);
}
 onSuccess();
} catch (error: any) {
 const msg = error?.message || 'Ошибка сохранения';
 toast.error('Ошибка', { description: msg});
}
};

 const convertFileToBase64 = (file: File) => {
 return new Promise<string>((resolve, reject) => {
 const reader = new FileReader();
 reader.onload = () => {
 const result = reader.result;
 if (typeof result === 'string') {
 resolve(result);
} else {
 reject(new Error('Не удалось прочитать файл'));
}
};
 reader.onerror = () => reject(new Error('Ошибка чтения файла'));
 reader.readAsDataURL(file);
});
};

 const handleFileSelected = async (file: File | null | undefined) => {
 if (!file) return;
 setUploading(true);
 try {
 const base64 = await convertFileToBase64(file);
 setValue('fileUrl', base64, { shouldValidate: true, shouldDirty: true});
 setValue('fileSize', file.size);
 setValue('fileType', file.type || null);
 if (!watch('name')) {
 setValue('name', cleanFileName(file.name), { shouldValidate: true, shouldDirty: true});
 }
 if (!initialData) {
 const detected = autoDetectCategory(file.name);
 if (detected !== 'OTHER') {
 setValue('category', detected);
 }
 }
 toast.success('Файл добавлен к документу');
} catch (error: any) {
 toast.error('Загрузка не удалась', { description: error?.message});
} finally {
 setUploading(false);
}
};

 const handleFileInputChange = async (event: ChangeEvent<HTMLInputElement>) => {
 const file = event.target.files?.[0];
 event.target.value = '';
 await handleFileSelected(file);
};

 const handleManualUpload = () => {
 fileInputRef.current?.click();
};

 const handleDrag = (event: DragEvent<HTMLDivElement>) => {
 event.preventDefault();
 event.stopPropagation();
 if (event.type === 'dragenter' || event.type === 'dragover') {
 setDragActive(true);
} else if (event.type === 'dragleave') {
 const related = event.relatedTarget as Node | null;
 if (!related || !event.currentTarget.contains(related)) {
 setDragActive(false);
}
}
};

 const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
 event.preventDefault();
 event.stopPropagation();
 setDragActive(false);
 const file = event.dataTransfer?.files?.[0];
 await handleFileSelected(file);
};

 return (
 <form onSubmit={handleSubmit(onSubmit)} className="mezon-modal-form">
 <ModalSection title="Карточка документа" description="Заполните название и файл, чтобы документ было легко найти в каталоге и открыть без лишних уточнений.">
 <div>
 <label className="mezon-form-label">Название документа</label>
 <Input {...register('name')} placeholder="Договор №123"/>
 <FormError message={errors.name?.message} />
 </div>

 <div>
 <label className="mezon-form-label">Ссылка на файл</label>
 <Input {...register('fileUrl')} placeholder="/uploads/document.pdf"/>
 <FormError message={errors.fileUrl?.message} />

 <div className="mt-3 space-y-3">
 <div
 className={clsx(
 'cursor-pointer rounded-[20px] border-2 border-dashed p-5 text-center macos-transition',
 dragActive
 ? 'border-[var(--color-blue)] bg-[rgba(0,122,255,0.06)]'
 : 'border-[rgba(15,23,42,0.12)] bg-[rgba(255,255,255,0.68)] hover:border-[rgba(0,122,255,0.42)]',
 uploading && 'pointer-events-none opacity-60'
 )}
 onClick={handleManualUpload}
 onDragEnter={handleDrag}
 onDragOver={handleDrag}
 onDragLeave={handleDrag}
 onDrop={handleDrop}
 >
 <div className="flex flex-col items-center gap-2">
 <UploadCloud className="h-6 w-6 text-secondary"/>
 <p className="font-medium text-primary">Перетащите файл или нажмите для выбора</p>
 <p className="text-sm text-secondary">Поддерживаются PDF, DOCX, изображения и другие форматы</p>
 {uploadedFileName ? (
 <p className="text-xs text-secondary">{uploading ? 'Обработка...' : uploadedFileName}</p>
 ) : null}
 </div>
 </div>

 <div className="flex justify-center">
 <Button type="button"variant="secondary"size="sm"onClick={handleManualUpload} disabled={uploading}>
 {uploading ? 'Загружаем...' : 'Загрузить файл'}
 </Button>
 </div>

 <input
 ref={fileInputRef}
 type="file"
 accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.txt"
 className="hidden"
 onChange={handleFileInputChange}
 />
 </div>
 </div>

 <ModalNotice title="Подсказка" tone="info">
 Если загружаете файл прямо из модалки, поле ссылки заполнится автоматически. Ссылку можно и вставить вручную, если файл уже хранится в системе.
 </ModalNotice>
 </ModalSection>

 <ModalSection title="Привязка и классификация" description="Связи автоматически синхронизируются с личным делом ученика или карточкой сотрудника.">
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
 <div>
 <label className="mezon-form-label">Категория документа</label>
 <select className="mezon-field" {...register('category')}>
 {ALL_CATEGORIES.map((cat) => (
 <option key={cat} value={cat}>
 {STUDENT_DOCUMENT_CATEGORY_LABELS[cat]}
 </option>
 ))}
 </select>
 </div>
 <div>
 <label className="mezon-form-label">Дата документа</label>
 <Input type="date" {...register('issueDate')} />
 </div>
 </div>

 <div>
 <label className="mezon-form-label">Примечание / Описание</label>
 <Input {...register('description')} placeholder="Краткий комментарий или реквизиты..." />
 </div>

 <div>
 <label className="mezon-form-label">Шаблон</label>
 <select
 className="mezon-field"
 {...register('templateId', { setValueAs: (v) => (v === '' || v == null ? null : Number(v)) })}
 disabled={isLoading}
 >
 <option value="">Без шаблона</option>
 {templates.map((t) => (
 <option key={t.id} value={t.id}>{t.name}</option>
 ))}
 </select>
 <FormError message={errors.templateId?.message} />
 </div>

 <div>
 <label className="mezon-form-label">Сотрудник (Кадры)</label>
 <select
 className="mezon-field"
 {...register('employeeId', { setValueAs: (v) => (v === '' || v == null ? null : Number(v)) })}
 disabled={isLoading}
 >
 <option value="">Не привязан к сотруднику</option>
 {employees.map((e) => (
 <option key={e.id} value={e.id}>{e.lastName} {e.firstName} — {e.position}</option>
 ))}
 </select>
 <FormError message={errors.employeeId?.message} />
 </div>

 <div>
 <label className="mezon-form-label">Ученик (Дети)</label>
 <select
 className="mezon-field"
 {...register('childId', { setValueAs: (v) => (v === '' || v == null ? null : Number(v)) })}
 disabled={isLoading}
 >
 <option value="">Не привязан к ученику</option>
 {children.map((c) => (
 <option key={c.id} value={c.id}>
 {c.lastName} {c.firstName}{c.group?.name ? ` (${c.group.name})` : ''}
 </option>
 ))}
 </select>
 <FormError message={errors.childId?.message} />
 </div>
 </ModalSection>

 <div className="mezon-modal-inline-actions">
 <Button type="button"variant="ghost"onClick={onCancel}>Отмена</Button>
 <Button type="submit"disabled={isSubmitting}>
 {isSubmitting ? 'Сохранение...' : 'Сохранить'}
 </Button>
 </div>
 </form>
 );
}
