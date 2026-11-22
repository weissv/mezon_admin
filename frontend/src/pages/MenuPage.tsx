// src/pages/MenuPage.tsx
import { useState, useEffect} from 'react';
import { useForm, useFieldArray, useWatch } from 'react-hook-form';
import { zodResolver} from '@hookform/resolvers/zod';
import { z} from 'zod';
import { toast} from 'sonner';
import { api} from '../lib/api';
import { Card} from '../components/Card';
import { MEAL_TIMES, DISHES_BY_MEAL_TIME, ALL_DISHES } from '../constants/dishes';
import {
 Modal,
 ModalActions,
 ModalGrid,
 ModalNotice,
 ModalSection,
 ModalStat,
} from '../components/Modal';
import { Button} from '../components/ui/button';
import { Input} from '../components/ui/input';
import { FormError} from '../components/ui/FormError';
import { PageHeader, PageSection, PageStack, PageToolbar } from '../components/ui/page';
import { Calculator, ShoppingCart, Trash2, AlertTriangle, ChevronLeft, ChevronRight } from 'lucide-react';
import { RowAction } from '../components/ui/RowActions';

const mealSchema = z.object({
 name: z.string().min(1, 'Название приема пищи обязательно'),
 dish: z.string().min(1, 'Название блюда обязательно'),
 calories: z.coerce.number().optional(),
});

const menuFormSchema = z.object({
 date: z.string(),
 ageGroup: z.string().min(1, 'Возрастная группа обязательна'),
 meals: z.array(mealSchema).min(1, 'Добавьте хотя бы один прием пищи'),
});

type MenuFormData = z.infer<typeof menuFormSchema>;

const getStartOfWeek = (date: Date) => {
 const d = new Date(date);
 const day = d.getDay();
 const diff = d.getDate() - day + (day === 0 ? -6 : 1);
 return new Date(d.setDate(diff));
};

export default function MenuPage() {
 const [apiDishes, setApiDishes] = useState<any[]>([]);
 const [menus, setMenus] = useState<any[]>([]);
 const [isModalOpen, setIsModalOpen] = useState(false);
 const [selectedDate, setSelectedDate] = useState<Date | null>(null);
 const [weekStart, setWeekStart] = useState(getStartOfWeek(new Date()));
 const [kbzhuData, setKbzhuData] = useState<any>(null);
 const [shoppingList, setShoppingList] = useState<any>(null);
 const [selectedMenuId, setSelectedMenuId] = useState<number | null>(null);
 const [deleteConfirm, setDeleteConfirm] = useState<any>(null);
 const [isDeleting, setIsDeleting] = useState(false);
 const menuFormId = 'menu-editor-form';

 const {
 register,
 handleSubmit,
 control,
 reset,
 formState: { errors},
} = useForm<MenuFormData>({
 resolver: zodResolver(menuFormSchema),
 defaultValues: {
 date: '',
 ageGroup: '7-10 лет',
 meals: [{ name: 'Завтрак', dish: '', calories: 0}],
 },
});

 const { fields, append, remove} = useFieldArray({
 control,
 name: 'meals',
});

 const mealsWatch = useWatch({
 control,
 name: 'meals'
});

 const fetchMenu = async (start: Date) => {
 const end = new Date(start);
 end.setDate(end.getDate() + 6);
 try {
 const startDate = start.toISOString();
 const endDate = end.toISOString();
 const response = await api.get(`/api/menu?startDate=${startDate}&endDate=${endDate}`);
 setMenus(response.data.items || []);
 } catch (error) {
 console.error('Failed to fetch menu:', error);
 }
 };

  useEffect(() => {
  fetchMenu(weekStart);
  api.get('/api/recipes/dishes').then(res => {
    const data = res.data;
    setApiDishes(Array.isArray(data) ? data : data?.items || []);
  }).catch(console.error);
  }, [weekStart]);

 const handleOpenModal = (date: Date) => {
 const existingMenu = menus.find((menu) => new Date(menu.date).toDateString() === date.toDateString());

 if (existingMenu) {
 reset({
 date: date.toISOString().split('T')[0],
 ageGroup: existingMenu.ageGroup,
 meals: existingMenu.meals.map((meal: any) => ({
 name: meal.name,
 dish: meal.dish,
 calories: meal.calories,
 })),
 });
 } else {
 reset({
 date: date.toISOString().split('T')[0],
 ageGroup: '7-10 лет',
 meals: [{ name: 'Завтрак', dish: '', calories: 0}],
 });
 }

 setSelectedDate(date);
 setIsModalOpen(true);
 };

  const onSubmit = async (data: MenuFormData) => {
  try {
 const payload = {
 ...data,
 date: new Date(data.date).toISOString(),
 };
  await api.post('/menu', payload);
  setIsModalOpen(false);
  fetchMenu(weekStart);
  } catch (error) {
  console.error('Failed to save menu:', error);
  toast.error('Не удалось сохранить меню');
  }
  };

 const changeWeek = (offset: number) => {
 const newWeekStart = new Date(weekStart);
 newWeekStart.setDate(newWeekStart.getDate() + offset);
 setWeekStart(newWeekStart);
 };

 const handleCalculateKBZHU = async (menuId: number) => {
 try {
 const result = await api.post(`/api/menu/${menuId}/calculate-kbju`, {});
 setKbzhuData(result);
 setSelectedMenuId(menuId);
 toast.success('КБЖУ рассчитано успешно');
 } catch (error: any) {
 toast.error('Ошибка расчета КБЖУ', { description: error?.message});
 }
 };

 const handleGenerateShoppingList = async (menuId: number, portions: number = 25) => {
 try {
 const result = await api.get(`/api/menu/${menuId}/shopping-list?portions=${portions}`);
 setShoppingList(result);
 setSelectedMenuId(menuId);
 toast.success('Список покупок сформирован');
 } catch (error: any) {
 toast.error('Ошибка генерации списка', { description: error?.message});
 }
 };

 const handleDeleteMenu = async () => {
 if (!deleteConfirm) return;

 setIsDeleting(true);
 try {
 await api.delete(`/api/menu/${deleteConfirm.id}`);
 toast.success('Меню удалено');
 setDeleteConfirm(null);
 fetchMenu(weekStart);
 } catch (error: any) {
 toast.error('Ошибка удаления меню', { description: error?.message});
 } finally {
 setIsDeleting(false);
 }
 };

 const renderDay = (date: Date) => {
 const menuForDay = menus.find((menu) => new Date(menu.date).toDateString() === date.toDateString());
 const isToday = date.toDateString() === new Date().toDateString();
 const weekday = date.toLocaleDateString('ru-RU', { weekday: 'long'});

 return (
 <div key={date.toISOString()} className={`mezon-day${isToday ? ' mezon-day--today' : ''}${menuForDay ? '' : ' mezon-day--empty'}`}>
 <div className="mezon-day__head">
 <span className="mezon-day__weekday">{weekday.charAt(0).toUpperCase() + weekday.slice(1)}</span>
 <span className="mezon-day__date">{date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long'})}</span>
 {isToday && <span className="mezon-day__today">Сегодня</span>}
 </div>
 {menuForDay ? (
 <div className="mezon-day__body">
 <p className="text-[12px] text-tertiary">{menuForDay.ageGroup}</p>
 <ul className="mezon-day__meals">
 {menuForDay.meals.map((meal: any, index: number) => (
 <li key={index}>
 <span className="text-tertiary">{meal.name}</span>
 <span className="font-medium text-primary">{meal.dish}</span>
 <span className="text-tertiary tabular-nums">{meal.calories} ккал</span>
 </li>
 ))}
 </ul>
 <div className="flex items-center gap-1 mt-3">
 <Button size="sm" variant="ghost" onClick={() => handleCalculateKBZHU(menuForDay.id)}>
 <Calculator className="h-3.5 w-3.5"/> КБЖУ
 </Button>
 <Button size="sm" variant="ghost" onClick={() => handleGenerateShoppingList(menuForDay.id)}>
 <ShoppingCart className="h-3.5 w-3.5"/> Закупка
 </Button>
 <RowAction label="Удалить меню" tone="danger" icon={<Trash2 />} onClick={() => setDeleteConfirm(menuForDay)} className="ml-auto" />
 </div>
 </div>
 ) : (
 <p className="mezon-day__placeholder">Меню ещё не составлено</p>
 )}
 <Button
 onClick={() => handleOpenModal(date)}
 variant={menuForDay ? 'outline' : 'secondary'}
 size="sm"
 className="mt-auto w-full"
 >
 {menuForDay ? 'Изменить меню' : 'Составить меню'}
 </Button>
 </div>
 );
 };

 const weekDates = Array.from({ length: 5}).map((_, index) => {
 const date = new Date(weekStart);
 date.setDate(date.getDate() + index);
 return date;
 });

  return (
  <PageStack>
  <PageHeader
  title="Меню на неделю"
  description="Рацион по дням, КБЖУ и список закупки на выбранную дату."
  icon={<ShoppingCart className="h-5 w-5" />}
  meta={<span className="mezon-badge macos-badge-neutral">{menus.length} дней с меню</span>}
  />
  <div className="mezon-week-nav">
  <Button variant="outline" size="icon" onClick={() => changeWeek(-7)} aria-label="Предыдущая неделя" title="Предыдущая неделя">
  <ChevronLeft className="h-4 w-4" />
  </Button>
  <span className="mezon-week-nav__label">
  {weekStart.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long'})} — {new Date(weekStart.getTime() + 4 * 24 * 60 * 60 * 1000).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long'})}
  </span>
  <Button variant="outline" size="icon" onClick={() => changeWeek(7)} aria-label="Следующая неделя" title="Следующая неделя">
  <ChevronRight className="h-4 w-4" />
  </Button>
  </div>

  <div className="mezon-week">
  {weekDates.map((date) => renderDay(date))}
  </div>

 <Modal
 isOpen={!!kbzhuData}
 onClose={() => setKbzhuData(null)}
 title="Пищевая ценность меню"
 eyebrow="Аналитика рациона"
 description="Калории и нутриенты на выбранный день."
 icon={<Calculator className="h-5 w-5"/>}
 size="lg"
 meta={kbzhuData ? <span className="mezon-badge macos-badge-neutral">{kbzhuData.ageGroup}</span> : null}
 >
 {kbzhuData ? (
 <>
 <ModalGrid>
 <ModalStat label="Калорийность" value={`${kbzhuData.kbju?.calories?.toFixed(1) || 0} ккал`} tone="warning"/>
 <ModalStat label="Белки" value={`${kbzhuData.kbju?.protein?.toFixed(1) || 0} г`} tone="info"/>
 <ModalStat label="Жиры" value={`${kbzhuData.kbju?.fat?.toFixed(1) || 0} г`} tone="warning"/>
 <ModalStat label="Углеводы" value={`${kbzhuData.kbju?.carbs?.toFixed(1) || 0} г`} tone="success"/>
 </ModalGrid>

 <ModalNotice title="Как читать эти данные" tone="info">
 Значения помогают быстро понять, насколько дневной рацион соответствует возрастной группе и не перегружен ли он по калорийности или отдельным нутриентам.
 </ModalNotice>
 </>
 ) : null}
 </Modal>

 <Modal
 isOpen={!!shoppingList}
 onClose={() => setShoppingList(null)}
 title="Список покупок"
 eyebrow="Подготовка закупки"
 description="Список рассчитан по порциям на выбранную дату и сразу показывает, что уже есть на складе, а что нужно докупить."
 icon={<ShoppingCart className="h-5 w-5"/>}
 size="xl"
 meta={shoppingList ? <span className="mezon-badge macos-badge-neutral">{shoppingList.portions} порций</span> : null}
 >
 {shoppingList ? (
 <>
 <ModalSection title="Сводка по заказу">
 <div className="mezon-modal-facts">
 <div className="mezon-modal-fact">
 <span className="mezon-modal-fact__label">Дата</span>
 <span className="mezon-modal-fact__value">{shoppingList.date && new Date(shoppingList.date).toLocaleDateString('ru-RU')}</span>
 </div>
 <div className="mezon-modal-fact">
 <span className="mezon-modal-fact__label">Порций</span>
 <span className="mezon-modal-fact__value">{shoppingList.portions}</span>
 </div>
 <div className="mezon-modal-fact">
 <span className="mezon-modal-fact__label">Позиций</span>
 <span className="mezon-modal-fact__value">{shoppingList.items?.length || 0}</span>
 </div>
 </div>
 </ModalSection>

 <ModalSection title="Позиции для закупки">
 <div className="space-y-3">
 {shoppingList.items?.map((item: any, index: number) => (
 <div key={index} className="rounded-xl border border-border-card bg-bg-inset p-4">
 <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
 <div>
 <p className="text-[15px] font-semibold tracking-[-0.015em] text-primary">{item.ingredientName}</p>
 <p className="mt-1 text-[13px] text-secondary">Единица учета: {item.unit}</p>
 </div>
 <div className="grid min-w-[220px] grid-cols-1 gap-2 text-left sm:text-right">
 <div className="text-sm">
 Нужно: <span className="font-semibold text-primary">{item.requiredQty} {item.unit}</span>
 </div>
 <div className="text-sm text-secondary">
 На складе: {item.inStock} {item.unit}
 </div>
 {item.toBuy > 0 ? (
 <div className="text-sm font-bold text-macos-red">
 Купить: {item.toBuy} {item.unit}
 </div>
 ) : null}
 </div>
 </div>
 </div>
 ))}
 </div>
 </ModalSection>
 </>
 ) : null}
 </Modal>

 {isModalOpen && selectedDate ? (
 <Modal
 isOpen={isModalOpen}
 onClose={() => setIsModalOpen(false)}
 title={`Меню на ${selectedDate.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long'})}`}
 eyebrow="Планирование питания"
 description="Приёмы пищи и блюда на выбранный день."
 size="xl"
 footer={
 <ModalActions>
 <Button type="button"variant="secondary"onClick={() => setIsModalOpen(false)}>
 Отмена
 </Button>
 <Button form={menuFormId} type="submit">Сохранить меню</Button>
 </ModalActions>
 }
 >
 <form id={menuFormId} onSubmit={handleSubmit(onSubmit)} className="mezon-modal-form">
 <ModalSection title="Параметры дня">
 <div className="grid gap-4 md:grid-cols-2">
 <div>
 <label htmlFor="ageGroup"className="mezon-form-label">Возрастная группа</label>
 <select {...register('ageGroup')} id="ageGroup"className="mezon-field w-full">
 <option>7-10 лет</option>
 <option>11-17 лет</option>
 </select>
 {errors.ageGroup ? <FormError message={errors.ageGroup.message} /> : null}
 </div>

 <div>
 <span className="mezon-form-label">Дата меню</span>
 <div className="mezon-field flex items-center bg-[rgba(255,255,255,0.64)] text-primary">
 {selectedDate.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long'})}
 </div>
 </div>
 </div>

 <p className="mezon-form-helper">
 Сначала задайте возрастную группу, затем заполните блюда и калорийность по каждому приёму пищи.
 </p>
 </ModalSection>

 <ModalSection title="Приёмы пищи">
 {fields.map((field, index) => (
 <div key={field.id} className="rounded-xl border border-border-card bg-bg-inset p-4">
 <div className="mb-4 flex items-start justify-between gap-3">
 <div>
 <p className="text-[15px] font-semibold tracking-[-0.015em] text-primary">Приём пищи {index + 1}</p>
 <p className="mt-1 text-[13px] text-secondary">Отдельная карточка помогает быстрее редактировать рацион без путаницы между блюдами.</p>
 </div>
 <Button type="button"variant="destructive"size="sm"onClick={() => remove(index)}>
 Удалить
 </Button>
 </div>

 <div className="grid gap-4 md:grid-cols-2">
 <div>
 <label className="mezon-form-label">Название</label>
 <select {...register(`meals.${index}.name`)} className="mezon-field w-full">
 <option value="">Выберите время приёма</option>
 {MEAL_TIMES.map((time) => (
 <option key={time} value={time}>{time}</option>
 ))}
 </select>
 {errors.meals?.[index]?.name ? <FormError message={errors.meals[index]?.name?.message} /> : null}
 </div>

 <div>
 <label className="mezon-form-label">Калорийность</label>
 <Input type="number"{...register(`meals.${index}.calories`)} placeholder="320"/>
 {errors.meals?.[index]?.calories ? <FormError message={errors.meals[index]?.calories?.message} /> : null}
 </div>

 <div className="md:col-span-2">
 <label className="mezon-form-label">Блюдо</label>
 <select {...register(`meals.${index}.dish`)} className="mezon-field w-full">
 <option value="">Выберите блюдо</option>
 {((Array.isArray(apiDishes) ? apiDishes : []).filter(d => !mealsWatch?.[index]?.name || d.category === mealsWatch[index].name).length > 0 
  ? (Array.isArray(apiDishes) ? apiDishes : []).filter(d => !mealsWatch?.[index]?.name || d.category === mealsWatch[index].name) 
  : (Array.isArray(apiDishes) ? apiDishes : [])).map((dish: any) => (
 <option key={dish.id} value={dish.name}>{dish.name}</option>
 ))}
 </select>
 {errors.meals?.[index]?.dish ? <FormError message={errors.meals[index]?.dish?.message} /> : null}
 </div>
 </div>
 </div>
 ))}

 {errors.meals?.root ? <FormError message={errors.meals.root.message} /> : null}

 <Button type="button"variant="outline"onClick={() => append({ name: '', dish: '', calories: 0})}>
 Добавить прием пищи
 </Button>
 </ModalSection>
 </form>
 </Modal>
 ) : null}

 <Modal
 isOpen={!!deleteConfirm}
 onClose={() => setDeleteConfirm(null)}
 title="Удаление меню"
 eyebrow="Опасное действие"
 description="Меню на выбранный день будет удалено без возможности восстановления. Перед подтверждением проверьте дату и возрастную группу."
 icon={<AlertTriangle className="h-5 w-5"/>}
 tone="danger"
 closeOnBackdrop={!isDeleting}
 closeOnEscape={!isDeleting}
 footer={
 <ModalActions>
 <Button variant="outline"onClick={() => setDeleteConfirm(null)} disabled={isDeleting}>
 Отмена
 </Button>
 <Button variant="destructive"onClick={handleDeleteMenu} disabled={isDeleting}>
 {isDeleting ? 'Удаление...' : 'Удалить'}
 </Button>
 </ModalActions>
 }
 >
 {deleteConfirm ? (
 <>
 <ModalNotice title="Это действие необратимо" tone="danger">
 После удаления меню сотрудники кухни потеряют структуру приёмов пищи, а связанные расчёты потребуется сформировать заново.
 </ModalNotice>

 <ModalSection title="Что будет удалено" description="Проверьте ключевые параметры перед подтверждением.">
 <div className="mezon-modal-facts">
 <div className="mezon-modal-fact">
 <span className="mezon-modal-fact__label">Дата</span>
 <span className="mezon-modal-fact__value">{new Date(deleteConfirm.date).toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long'})}</span>
 </div>
 <div className="mezon-modal-fact">
 <span className="mezon-modal-fact__label">Возрастная группа</span>
 <span className="mezon-modal-fact__value">{deleteConfirm.ageGroup}</span>
 </div>
 <div className="mezon-modal-fact">
 <span className="mezon-modal-fact__label">Приёмов пищи</span>
 <span className="mezon-modal-fact__value">{deleteConfirm.meals?.length || 0}</span>
 </div>
 </div>
 </ModalSection>
 </>
 ) : null}
 </Modal>
  </PageStack>
  );
}
