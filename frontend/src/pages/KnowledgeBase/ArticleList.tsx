// src/pages/KnowledgeBase/ArticleList.tsx
// Список статей базы знаний с семантическим поиском и фильтрацией по тегам

import { useState, useEffect, useCallback, useRef} from"react";
import { useNavigate, useSearchParams} from"react-router-dom";
import { toast} from"sonner";
import { Search, BookOpen, Tag, Plus, Trash2, Edit, Clock, Sparkles} from"lucide-react";
import { knowledgeBaseApi} from"../../lib/api";
import { useAuth} from"../../hooks/useAuth";
import type { KnowledgeBaseArticle, CreateArticleInput} from"../../types/knowledge-base";
import { Modal} from"../../components/Modal";
import { Button} from"../../components/ui/button";
import { EmptyListState } from "../../components/ui/EmptyState";
import { LoadingCard } from "../../components/ui/LoadingState";
import { Input } from "../../components/ui/input";
import { PageHeader, PageStack } from "../../components/ui/page";

// Debounce hook
function useDebounce<T>(value: T, delay: number): T {
 const [debouncedValue, setDebouncedValue] = useState(value);
 useEffect(() => {
 const timer = setTimeout(() => setDebouncedValue(value), delay);
 return () => clearTimeout(timer);
}, [value, delay]);
 return debouncedValue;
}

export default function ArticleList() {
 const navigate = useNavigate();
 const { user} = useAuth();
 const [searchParams, setSearchParams] = useSearchParams();

 // Состояние
 const [articles, setArticles] = useState<KnowledgeBaseArticle[]>([]);
 const [total, setTotal] = useState(0);
 const [loading, setLoading] = useState(true);
 const [query, setQuery] = useState(searchParams.get("q") ||"");
 const [tagFilter, setTagFilter] = useState(searchParams.get("tags") ||"");
 const debouncedQuery = useDebounce(query, 400);
 // Теги, которые встречались в выдаче без фильтров — показываем их как быстрые фильтры
 const [knownTags, setKnownTags] = useState<string[]>([]);

 // Модалка создания
 const [isCreateOpen, setIsCreateOpen] = useState(false);
 const [createForm, setCreateForm] = useState<CreateArticleInput>({
 title:"",
 content:"",
 tags: [],
 roles: [],
});
 const [creating, setCreating] = useState(false);
 const [tagInput, setTagInput] = useState("");

 // Права на создание (ADMIN, DEPUTY, DIRECTOR, DEVELOPER)
 const canCreate = user && ["ADMIN","DEPUTY","DIRECTOR","DEVELOPER"].includes(user.role);

 // ========== Загрузка данных ==========
 const fetchArticles = useCallback(async () => {
 setLoading(true);
 try {
 const result = await knowledgeBaseApi.search({
 q: debouncedQuery || undefined,
 tags: tagFilter || undefined,
 limit: 50,
});
 const items = Array.isArray(result?.items) ? result.items : [];
 setArticles(items);
 if (!debouncedQuery && !tagFilter) {
 setKnownTags(Array.from(new Set(items.flatMap((a) => a.tags ?? []))).slice(0, 12));
 }
 setTotal(result?.total ?? 0);
} catch (err) {
 console.error("Ошибка загрузки статей:", err);
 toast.error("Не удалось загрузить статьи");
} finally {
 setLoading(false);
}
}, [debouncedQuery, tagFilter]);

 useEffect(() => {
 fetchArticles();
}, [fetchArticles]);

 // Синхронизируем URL с поисковыми параметрами
 useEffect(() => {
 const params = new URLSearchParams();
 if (debouncedQuery) params.set("q", debouncedQuery);
 if (tagFilter) params.set("tags", tagFilter);
 setSearchParams(params, { replace: true});
}, [debouncedQuery, tagFilter, setSearchParams]);

 // ========== Создание статьи ==========
 const handleCreate = async () => {
 if (!createForm.title.trim() || !createForm.content.trim()) {
 toast.error("Заполните заголовок и содержимое");
 return;
}
 setCreating(true);
 try {
 const article = await knowledgeBaseApi.create(createForm);
 toast.success("Статья создана");
 setIsCreateOpen(false);
 setCreateForm({ title:"", content:"", tags: [], roles: []});
 setTagInput("");
 navigate(`/knowledge-base/${article.slug}`);
} catch (err) {
 console.error("Ошибка создания:", err);
 toast.error("Не удалось создать статью");
} finally {
 setCreating(false);
}
};

 // Добавить тег
 const addTag = () => {
 const tag = tagInput.trim().toLowerCase();
 if (tag && !createForm.tags?.includes(tag)) {
 setCreateForm((prev) => ({ ...prev, tags: [...(prev.tags || []), tag]}));
 setTagInput("");
}
};

 const removeTag = (tag: string) => {
 setCreateForm((prev) => ({
 ...prev,
 tags: (prev.tags || []).filter((t) => t !== tag),
}));
};

 // ========== Удаление ==========
 const handleDelete = async (id: number, e: React.MouseEvent) => {
 e.stopPropagation();
 if (!confirm("Вы уверены, что хотите удалить эту статью?")) return;
 try {
 await knowledgeBaseApi.delete(id);
 toast.success("Статья удалена");
 fetchArticles();
} catch (err) {
 toast.error("Не удалось удалить статью");
}
};

 // ========== Рендер ==========
  return (
  <PageStack>
  <PageHeader
  title="База знаний"
  description="Инструкции и правила школы. Поиск понимает смысл вопроса, а не только точные слова."
  meta={<span className="mezon-badge macos-badge-neutral">{total} статей</span>}
  actions={canCreate ? <Button onClick={() => setIsCreateOpen(true)}><Plus className="h-4 w-4"/> Новая статья</Button> : undefined}
  />

  <div className="space-y-3">
  <div className="mezon-input-shell mezon-input-shell--lg">
  <Search className="mezon-input-shell__icon h-[18px] w-[18px]"/>
  <Input
  type="search"
  placeholder="Спросите, например: как оформить приём ученика"
  value={query}
  onChange={(e) => setQuery(e.target.value)}
  aria-label="Поиск по базе знаний"
  />
  </div>
  {knownTags.length > 0 && (
  <div className="mezon-filter-chips" role="group" aria-label="Темы">
  <button
  type="button"
  aria-pressed={!tagFilter}
  className={`mezon-filter-chip pr-3${!tagFilter ? " mezon-filter-chip--active" : ""}`}
  onClick={() => setTagFilter("")}
  >
  Все темы
  </button>
  {knownTags.map((tag) => {
  const active = tagFilter === tag;
  return (
  <button
  key={tag}
  type="button"
  aria-pressed={active}
  className={`mezon-filter-chip pr-3${active ? " mezon-filter-chip--active" : ""}`}
  onClick={() => setTagFilter(active ? "" : tag)}
  >
  {tag.charAt(0).toUpperCase() + tag.slice(1)}
  </button>
  );
  })}
  </div>
  )}
  </div>

  <div>
  {loading ? (
  <LoadingCard message="Ищем статьи…" height={220} className="bg-transparent" />
  ) : articles.length === 0 ? (
  <EmptyListState
  title={query || tagFilter ? "Ничего не нашлось" : "Здесь появятся инструкции"}
  description={query || tagFilter ? "Сформулируйте вопрос иначе или выберите другую тему." : "Соберите в одном месте правила, регламенты и ответы на частые вопросы."}
  onAction={canCreate ? () => setIsCreateOpen(true) : undefined}
  actionLabel="Новая статья"
  className="py-10"
  />
  ) : (
 <>
 {(query || tagFilter) && (
 <p className="text-[13px] text-tertiary mb-3">
 Найдено {total} {total % 10 === 1 && total % 100 !== 11 ?"статья": [2,3,4].includes(total % 10) && ![12,13,14].includes(total % 100) ?"статьи":"статей"}
 </p>
 )}

 <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
 {articles.map((article) => (
 <div
 key={article.id}
 onClick={() => navigate(`/knowledge-base/${article.slug}`)}
 className="mezon-article-card group"
 >
 {/* Скор сходства (при семантическом поиске) */}
 {article.similarity !== undefined && article.similarity !== null && (
 <div className="flex items-center gap-1 text-xs text-macos-blue mb-2">
 <Sparkles className="h-3 w-3"/>
 <span>{(article.similarity * 100).toFixed(0)}% совпадение</span>
 </div>
 )}

 <h3 className="mezon-article-card__title">
 {article.title}
 </h3>

 <p className="text-secondary text-[13px] leading-relaxed mb-4 line-clamp-3">
 {article.summary}
 </p>

 {/* Теги */}
 {article.tags.length > 0 && (
 <div className="flex flex-wrap gap-1 mb-3">
 {article.tags.slice(0, 4).map((tag) => (
 <span
 key={tag}
 className="px-2 py-0.5 bg-fill-quaternary text-secondary text-[11.5px] rounded-md"
 >
 {tag}
 </span>
 ))}
 {article.tags.length > 4 && (
 <span className="text-xs text-tertiary">
 +{article.tags.length - 4}
 </span>
 )}
 </div>
 )}

 {/* Мета */}
 <div className="flex items-center gap-3 text-[12px] text-tertiary mt-auto pt-3 border-t border-separator">
 <div className="flex items-center gap-1">
 <Clock className="h-3 w-3"/>
 {new Date(article.updatedAt).toLocaleDateString("ru-RU")}
 </div>

 {article.author && (
 <span className="ml-auto truncate">
 {article.author.employee
 ? `${article.author.employee.firstName} ${article.author.employee.lastName?.[0] ?? ''}.`
 : article.author.email}
 </span>
 )}

 {canCreate && (
 <button
 onClick={(e) => handleDelete(article.id, e)}
 className="mezon-row-action mezon-row-action--danger opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
 title="Удалить статью"
 aria-label="Удалить статью"
 >
 <Trash2 className="h-3.5 w-3.5"/>
 </button>
 )}
 </div>
 </div>
 ))}
 </div>
  </>
  )}
  </div>

 {/* ===== Модалка создания ===== */}
 <Modal
 isOpen={isCreateOpen}
 onClose={() => setIsCreateOpen(false)}
 title="Новая статья"
 >
 <div className="space-y-4">
 <div>
 <label className="block text-[11px] font-medium uppercase tracking-widest mb-1">Заголовок *</label>
 <input
 type="text"
 value={createForm.title}
 onChange={(e) => setCreateForm((p) => ({ ...p, title: e.target.value}))}
 className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
 placeholder="Название статьи"
 />
 </div>

 <div>
 <label className="block text-[11px] font-medium uppercase tracking-widest mb-1">Содержимое (Markdown) *</label>
 <textarea
 value={createForm.content}
 onChange={(e) => setCreateForm((p) => ({ ...p, content: e.target.value}))}
 rows={10}
 className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none font-mono text-sm"
 placeholder="# Заголовок&#10;&#10;Текст статьи в формате Markdown..."
 />
 </div>

 <div>
 <label className="block text-[11px] font-medium uppercase tracking-widest mb-1">Теги</label>
 <div className="flex gap-2">
 <input
 type="text"
 value={tagInput}
 onChange={(e) => setTagInput(e.target.value)}
 onKeyDown={(e) => e.key ==="Enter"&& (e.preventDefault(), addTag())}
 className="flex-1 px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
 placeholder="Введите тег и нажмите Enter"
 />
 <Button variant="outline"onClick={addTag} type="button">
 Добавить
 </Button>
 </div>
 {(createForm.tags?.length ?? 0) > 0 && (
 <div className="flex flex-wrap gap-1 mt-2">
 {createForm.tags!.map((tag) => (
 <span
 key={tag}
 className="px-2 py-1 bg-tint-blue text-macos-blue text-xs rounded-full flex items-center gap-1"
 >
 {tag}
 <button
 onClick={() => removeTag(tag)}
 className="hover:text-macos-red"
 >
 ×
 </button>
 </span>
 ))}
 </div>
 )}
 </div>

 <div className="flex justify-end gap-2 pt-2">
 <Button variant="outline"onClick={() => setIsCreateOpen(false)}>
 Отмена
 </Button>
 <Button onClick={handleCreate} disabled={creating}>
 {creating ?"Создание...":"Создать статью"}
 </Button>
 </div>
 </div>
 </Modal>
  </PageStack>
  );
}
