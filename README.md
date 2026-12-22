# Mezon Admin — School ERP & LMS

[![React](https://img.shields.io/badge/Frontend-React_18_%7C_Vite_%7C_TypeScript-61DAFB?logo=react)](frontend)
[![Node.js](https://img.shields.io/badge/Backend-Node.js_22_%7C_Express_%7C_Prisma-339933?logo=nodedotjs)](backend)
[![PostgreSQL](https://img.shields.io/badge/Database-PostgreSQL_17_%2B_pgvector-4169E1?logo=postgresql)](backend/prisma)
[![Tailwind CSS](https://img.shields.io/badge/Styling-TailwindCSS_3.4-38B2AC?logo=tailwindcss)](frontend)

Mezon Admin is the operational platform I build and maintain for Mezon Inspiring School in Tashkent. It brings school administration and learning workflows into a React and TypeScript application backed by an Express API and PostgreSQL.

My work spans requirements with school staff, frontend implementation, API and data-model changes, deployment, and production support. I use AI-assisted development tools; the repository history retains contributor and co-author attribution.

## Frontend overview

- **Operational interfaces:** student and employee records, attendance, finance, inventory, maintenance and procurement workflows.
- **Learning and assessment:** course, lesson and assignment screens, with an exams workflow and AI-assisted assessment features.
- **Interaction design:** shared navigation, forms, tables, filters, dashboards and responsive layouts; React Hook Form and Zod for form validation.
- **End-to-end context:** role-based access, typed API integration, Prisma/PostgreSQL models and Docker deployment.

## Explore the implementation

| Area | Source |
|---|---|
| React screens and workflows | [frontend/src/pages](https://github.com/weissv/mezon_admin/tree/main/frontend/src/pages) |
| Shared components and forms | [frontend/src/components](https://github.com/weissv/mezon_admin/tree/main/frontend/src/components) |
| Layouts and navigation | [frontend/src/layouts](https://github.com/weissv/mezon_admin/tree/main/frontend/src/layouts) |
| Authentication and permissions state | [frontend/src/contexts](https://github.com/weissv/mezon_admin/tree/main/frontend/src/contexts) |
| API clients and utilities | [frontend/src/lib](https://github.com/weissv/mezon_admin/tree/main/frontend/src/lib) |
| Test setup and browser tests | [frontend/src/test](https://github.com/weissv/mezon_admin/tree/main/frontend/src/test) · [frontend/cypress](https://github.com/weissv/mezon_admin/tree/main/frontend/cypress) |

Two concrete changes to review:

- [Unified frontend design system](https://github.com/weissv/mezon_admin/commit/357852fe06e6fb7513540736dbdfd5a927ed013a): common page structure, navigation, attendance interactions and responsive tables.
- [Lead-management UI refinement](https://github.com/weissv/mezon_admin/commit/c52821c39f9fa101fa13811d25b3a75e5d85f0eb): shared filters, table/board workflows, lead details and analytics.

For code review, follow a screen through its components, API client and permission checks. For local validation, use an isolated database with synthetic data and the scripts below. See frontend/package.json and backend/package.json for the available build, lint and test commands.

## Documentation / Документация

The detailed setup and module reference below is in Russian.

---

## 📑 Оглавление

1. [🚀 Быстрый старт](#-быстрый-старт)
2. [🏗 Архитектура и стек технологий](#-архитектура-и-стек-технологий)
3. [📁 Структура проекта](#-структура-проекта)
4. [🧩 Функциональные модули (ERP)](#-функциональные-модули-erp)
5. [🎓 Учебная платформа (LMS)](#-учебная-платформа-lms)
6. [📝 Платформа контрольных работ (Exams)](#-платформа-контрольных-работ-exams)
7. [🤖 AI-экосистема и настройка API ключей](#-ai-экосистема-и-настройка-api-ключей)
8. [🗄 База данных и ролевая модель (RBAC)](#-база-данных-и-ролевая-модель-rbac)
9. [📱 Адаптивный дизайн и Mobile-First](#-адаптивный-дизайн-и-mobile-first)
10. [Выгрузка заявок](#выгрузка-заявок-read-only)
11. [🔧 Деплой и скрипты](#-деплой-и-скрипты)

---

## 🚀 Быстрый старт

### Требования к окружению
- **Node.js**: `v20.x` или новее
- **npm**: `v10.x` или новее

### 1️⃣ Клонирование и установка зависимостей

```bash
git clone https://github.com/weissv/mezon_admin.git
cd mezon_admin

# Установка зависимостей фронтенда
cd frontend
npm install

# Установка зависимостей бэкенда (в отдельном окне)
cd ../backend
npm install
```

### 2️⃣ Настройка файлов окружения (`.env`)

Скопируйте примеры конфигураций:
```bash
# В папке frontend
cp frontend/.env.example frontend/.env.local

# В папке backend
cp backend/.env.example backend/.env
```

**`frontend/.env.local`**:
```env
VITE_API_URL=http://localhost:4000/api
VITE_ENABLE_FIGMA_CAPTURE=true
```

### 3️⃣ Запуск локальных серверов

1. **Запуск Бэкенда (API):**
   ```bash
   cd backend
   npx prisma generate
   npx prisma db push
   npm run dev
   ```
   *Бэкенд будет доступен по адресу:* `http://localhost:4000/api`

2. **Запуск Фронтенда (Vite SPA):**
   ```bash
   cd frontend
   npm run dev
   ```
   *Фронтенд будет доступен по адресу:* `http://localhost:5173/`

### 🔐 Данные для входа в систему (Test Accounts)
- **Директор:** `director@mezon.uz` / `admin123`
- **Завуч:** `deputy@mezon.uz` / `admin123`
- **Учитель:** `teacher@mezon.uz` / `admin123`
- **Бухгалтер:** `accountant@mezon.uz` / `admin123`
- **Завхоз:** `zavhoz@mezon.uz` / `admin123`

---

## 🏗 Архитектура и стек технологий

Проект организован как монорепозиторий со строгим разделением SPA-фронтенда и REST API бэкенда.

### Frontend (SPA & Multi-App Build)
- **Фреймворк:** React 18, Vite, TypeScript
- **Маршрутизация:** React Router DOM v6 (раздельный роутинг ERP и `/lms`)
- **Стилизация:** Tailwind CSS 3.4, Vanilla CSS variables, Glassmorphic UI Tokens
- **Иконки:** Lucide React
- **Формы и валидация:** React Hook Form, Zod Resolvers (`zod`), `@hookform/resolvers`
- **Аналитика и графики:** Recharts
- **Печать и экспорт:** `jspdf`, `html2canvas`, `papaparse`
- **Локализация:** `i18next`, `react-i18next`

### Backend (REST API & RAG Gateway)
- **Core:** Node.js 22, Express.js, TypeScript
- **База данных:** PostgreSQL 17 с расширением `pgvector`
- **ORM:** Prisma ORM (v6) с 30+ связанными таблицами
- **Безопасность & Авторизация:** JWT (RBAC ролевая модель), `bcryptjs`, CORS, Zod 4 validation
- **ИИ Службы:** Google Gemini Embeddings (`@google/generative-ai`), Groq LLM Inference (`openai` SDK for Groq)
- **Интеграции:** Telegraf (Telegram Bot), node-cron, mammoth (DOCX parsing), SheetJS 0.20 (`backend/vendor`)

---

## 📁 Структура проекта

```
mezon_admin/
├── frontend/                     # Frontend SPA (React + Vite)
│   ├── public/                   # Статические ресурсы
│   ├── src/
│   │   ├── main.tsx              # Точка входа для основного ERP приложения
│   │   ├── lms-main.tsx          # Точка входа для LMS суб-приложения
│   │   ├── components/           # Переиспользуемые UI компоненты (Button, Input, Modal...)
│   │   │   ├── forms/            # Формы создания/редактирования объектов
│   │   │   └── ui/               # Базовые UI-атомы
│   │   ├── layouts/              # Макеты страниц (MainLayout, LmsLayout)
│   │   ├── pages/                # Страницы ERP системы (Dashboard, Contingent, Finances...)
│   │   │   └── lms/              # Страницы LMS (Courses, Lessons, Assignments...)
│   │   ├── features/             # Модульные фичи (onec integration, knowledge base...)
│   │   ├── context/              # React Contexts (AuthContext, PermissionsContext)
│   │   ├── lib/                  # Клиентские утилиты, API-клиенты (api.ts, lms-api.ts)
│   │   └── types/                # TypeScript типы и интерфейсы (lms.ts, erp.ts...)
│   ├── index.html                # HTML шаблон ERP
│   ├── lms.html                  # HTML шаблон LMS
│   ├── tailwind.config.js        # Конфигурация Tailwind CSS
│   └── vite.config.js            # Конфигурация сборки Vite (Multi-page build)
│
├── backend/                      # Backend REST API (Node.js + Express)
│   ├── prisma/
│   │   ├── schema.prisma         # Главная Prisma схема БД
│   │   ├── migrations/           # SQL миграции базы данных
│   │   └── seed.ts               # Базовый сидер (пользователи, роли, структуры)
│   ├── src/
│   │   ├── controllers/          # Контроллеры запросов
│   │   ├── routes/               # API Маршруты (/api/lms, /api/exams, /api/1c...)
│   │   ├── services/             # Бизнес-логика (AiService, OneCService...)
│   │   ├── middleware/           # Auth, RBAC, Error handling middleware
│   │   └── index.ts              # Точка входа сервера Express
│   └── .env.example
│
└── README.md                     # Единая документация проекта
```

---

## 🧩 Функциональные модули (ERP)

1. **Дашборд аналитики (`/`):** Виджеты финансов, посещаемости, инцидентов безопасности, кадрового состава. Настройка расположения виджетов (`PersonalizationPanel`).
2. **Контингент учеников и воспитанников (`/children`):** Личные дела, история переводов (`ACTIVE`, `LEFT`, `ARCHIVED`), справки, медицинские карты.
3. **Группы и классы (`/groups`):** Распределение детей по классам (1-11 классы, ясли, дошкольные группы), закрепление классных руководителей.
4. **Кадры и сотрудники (`/employees`):** Учёт персонала, штатное расписание, отслеживание медицинских книжек и трудовых договоров.
5. **Финансы и Биллинг (`/finance`):** Движение денежных средств (ПКО/РКО), безналичные расчёты, ведение статей расходов/доходов, учёт договоров обучения (Student Contracts), автоматическая генерация ежемесячных инвойсов, отслеживание задолженностей учеников (индикаторы должников `balance` & `hasDebt`).
6. **Склад и ТМЦ (`/inventory`):** Партионный учёт складов (Продукты, Хозтовары, Канцелярия), контроль сроков годности, приход/расход/списание.
7. **Кухня и меню (`/menu`, `/recipes`):** Технологические карты блюд с расчётом КБЖУ, автоматическая генерация меню по возрастным категориям, списание ингредиентов.
8. **Заявки на ремонт и обслуживание (`/maintenance`):** Электронный журнал заявок на ремонт/выдачу инвентаря. Состояния: *Создана → Утверждена (Директор) → В работе (Завхоз) → Выполнена*.
9. **Закупки (`/procurement`):** Плановые и оперативные заказы, база поставщиков, отслеживание статусов поставок.
10. **Документооборот и Календарь (`/documents`, `/calendar`):** Шаблоны приказов, договоров, планирование мероприятий.
11. **Безопасность (`/security`):** Журнал посещений, инциденты, проверки пожарной безопасности.

---

## 🎓 Учебная платформа (LMS)

LMS встроен в единый репозиторий, но выделен в изоляцию с точкой входа `/lms/` (`lms.html` & `lms-main.tsx`).

### Фронтенд-структура LMS:
- `frontend/src/lms-main.tsx` — отдельная точка входа LMS.
- `frontend/src/layouts/LmsLayout.tsx` — сайдбар и макет LMS.
- `frontend/src/pages/lms/` — страницы: `LmsDashboard`, `LmsCoursesPage`, `LmsCourseDetailPage`, `LmsLessonPage`, `LmsMyLearningPage`, `LmsAssignmentsPage`, `LmsDiscussionsPage`, `LmsProgressPage`, `LmsCourseEditorPage`.
- `frontend/src/lib/lms-api.ts` — API-клиент LMS.

### Основные эндпоинты LMS API:
- `GET /api/lms/courses` — каталог курсов (фильтры: категория, уровень)
- `GET /api/lms/courses/:id` — детали курса с модулями и уроками
- `POST /api/lms/courses/:id/enroll` — запись на курс
- `GET /api/lms/my-learning` — мои активные и пройденные курсы
- `POST /api/lms/lessons/:id/progress` — сохранение прогресса по уроку
- `POST /api/lms/assignments/:id/submit` — сдача задания

### Конфигурация Nginx для Production:
```nginx
location /lms {
    alias /app/dist;
    try_files $uri /lms.html;
}

location /lms/ {
    alias /app/dist/;
    try_files $uri /lms.html;
}
```

---

## 📝 Платформа контрольных работ (Exams)

Позволяет учителям и администрации создавать контрольные работы с поддержкой автоматической и AI-проверки.

### Типы вопросов:
- `SINGLE_CHOICE` / `MULTIPLE_CHOICE` — автопроверка
- `TRUE_FALSE` / `TEXT_SHORT` — автопроверка
- `TEXT_LONG` — развёрнутый ответ (проверяется AI на основе рубрик)
- `PROBLEM` — математическая/экономическая задача (проверяется AI)

### Публичные ссылки для учеников (без авторизации):
1. Преподаватель публикует контрольную (`POST /api/exams/:id/publish`).
2. Генерируется токен: `https://erp.mezon.uz/exam/:token`.
3. Ученик открывает ссылку, выполняет работу с таймером и отправляет результат.
4. AI в фоновом режиме оценивает развёрнутые ответы, выставляет `aiScore` и формирует текстовый отзыв `aiFeedback`.

---

## 🤖 AI-экосистема и настройка API ключей

В систему встроены два ИИ-механизма:
1. **RAG База знаний (Google Drive + Gemini Embeddings):** Крон-задача сканирует папку Google Drive, векторные представления (768d) сохраняются в PostgreSQL (`pgvector`). ИИ-ассистент отвечает на вопросы сотрудников строго по внутренней документации.
2. **AI Проверка контрольных (Groq API / Qwen3-32B):** Мгновенная проверка открытых вопросов.

### Переменные окружения в `backend/.env`:
```env
# Обязательный ключ для векторного поиска
GEMINI_API_KEY="AIzaSy..."

# Обязательный ключ для ИИ-ассистента и проверки работ
GROQ_API_KEY="gsk_..."

# Опционально: Google Drive RAG
GOOGLE_DRIVE_API_KEY=""
GOOGLE_DRIVE_FOLDER_ID=""
```

*Примечание: При отсутствии ключей система корректно переключается на обычный LIKE-поиск по тексту.*

---

## 🗄 База данных и ролевая модель (RBAC)

Схема описана в `backend/prisma/schema.prisma` (более 1600+ строк, 30+ таблиц).

### Роли пользователей (`Role`):
- `DEVELOPER` — полный доступ к отладке и настройкам
- `DIRECTOR` — административный и финансовый контроль
- `DEPUTY` — завуч, доступ к упреждению учебного процесса
- `ADMIN` — системный администратор
- `TEACHER` — преподаватель (журнал, курсы LMS, контрольные)
- `ACCOUNTANT` — бухгалтер (финансы, ПКО/РКО, зарплата)
- `ZAVHOZ` — завхоз (склад, заявки на ремонт)

### Аудит действий (`ActionLog`):
Все значимые изменения данных логгируются в модели `ActionLog` с сохранением JSON-дампа изменённых полей (`payload`).

---

## 📱 Адаптивный дизайн и Mobile-First

Фронтенд спроектирован с поддержкой всех мобильных устройств и планшетов:

- **Touch targets:** Минимальный размер интерактивных элементов — 44px (предотвращает зум на iOS).
- **Сайдбар:** Адаптивное Slide-Out меню с эффектами Backdrop Blur (`SideNav.tsx`).
- **Сетка:** Используется утилита `.mezon-grid` для отзывчивой раскладки карточек (1 колонка на моб., 2-4 на десктопе).
- **Таблицы:** Компонент `DataTable` с встроенной горизонтальной прокруткой и липкими заголовками.

---

## Выгрузка заявок (read-only)

`GET /api/public/leads/export` отдаёт маркетинговые поля заявок для серверной синхронизации. Маршрут зарегистрирован рядом с приёмом заявок и не проходит через JWT.

Авторизация — заголовок `X-Leads-Export-Key`. Сервер сравнивает его с `LEADS_EXPORT_API_KEY` через `crypto.timingSafeEqual`. Если переменная не задана или пустая, эндпоинт отвечает `503` и ничего не отдаёт. Неверный или отсутствующий ключ — `401`. Другие методы — `405`.

В Coolify задайте `LEADS_EXPORT_API_KEY` у backend-приложения (отдельное значение, не ключ приёма заявок). Пока переменной нет, выгрузка закрыта.

Параметры запроса необязательны:

| Параметр | Значение |
|---|---|
| `from`, `to` | ISO-дата или дата-время по `createdAt`. Дата без времени — календарный день UTC; `to` в таком виде включает весь день. Дата-время должно содержать `Z` или смещение. |
| `status` | Статус заявки: `NEW`, `CONTACTED`, `MEETING_SCHEDULED`, `MEETING_DONE`, `ENROLLED`, `LOST`, `SPAM` |
| `channel` | `WEBSITE` (по умолчанию), `MANUAL`, `META` (формы в рекламе Facebook/Instagram) или `all` |
| `updatedSince` | ISO-дата-время по `updatedAt`, для пошаговой синхронизации |
| `limit` | Размер страницы, по умолчанию 1000, максимум 5000 |
| `cursor` | Непрозрачный курсор из `nextCursor`. Если передан, `offset` игнорируется |
| `offset` | Смещение для первой страницы |
| `format` | `json` (по умолчанию) или `csv` |

Порядок: `createdAt` по возрастанию, затем `id`. Запрос только читает эти поля: `id`, `createdAt`, `updatedAt`, `source`, `channel`, `utmSource`, `utmMedium`, `utmCampaign`, `utmContent`, `utmTerm`, `referrer`, `status`, `lostReason`, `repeatCount`. Имена, телефон, IP, user agent, адрес страницы, ответы квиза и исполнитель в выгрузку не попадают.

JSON: `{ "items": [], "nextCursor": null, "count": 0 }`. `count` — число строк на этой странице. `nextCursor` равен `null`, если страниц больше нет. CSV начинается со строки заголовков; курсор следующей страницы лежит в заголовке ответа `X-Next-Cursor`.

```bash
curl -sS \
  -H "X-Leads-Export-Key: YOUR_LEADS_EXPORT_API_KEY" \
  "https://api.mezon.uz/api/public/leads/export?from=2026-01-01&to=2026-01-31&channel=WEBSITE&limit=1000"
```

---

## Заявки из рекламы Meta (Facebook / Instagram)

ERP раз в минуту сам читает лиды указанных форм через Graph API и кладёт их в «Заявки» с каналом `META`. Вебхук и публичный адрес не нужны: после простоя пропущенные лиды загрузятся сами. Код — `backend/src/modules/meta-leads`.

Включается двумя переменными backend-приложения; без любой из них загрузка выключена:

| Переменная | Значение |
|---|---|
| `META_LEADS_ACCESS_TOKEN` | Токен с правами `leads_retrieval`, `ads_management`, `pages_show_list`, `pages_read_engagement`, `pages_manage_ads`. Лучше бессрочный токен системного пользователя с доступом к странице и лидам |
| `META_LEAD_FORM_IDS` | ID форм через запятую |
| `META_GRAPH_VERSION` | Необязательно, по умолчанию `v25.0` |
| `META_LEADS_POLL_SECONDS` | Необязательно, по умолчанию 60, минимум 30 |

- При первом запуске загружаются **все** лиды указанных форм, которые отдаёт Meta. О лидах старше суток придёт одно общее сообщение в Telegram, о свежих — обычные карточки.
- Повтор с того же номера дописывается в открытую заявку, если классы не противоречат друг другу.
- Удалённая в ERP заявка повторно не загружается: номера забранных лидов хранит таблица `MetaLeadImport`.
- Если загрузка не работает несколько проходов подряд или Meta отклонила токен, в Telegram приходит предупреждение.

---

## 🔧 Деплой и скрипты

### Скрипты фронтенда (`frontend/package.json`):
```bash
npm run dev        # Локальный сервер Vite (Development)
npm run build      # Оптимизированная сборка (TypeScript + Vite)
npm run lint       # Проверка ESLint
npm run test       # Витест юнит-тесты
```

### Скрипты бэкенда (`backend/package.json`):
```bash
npm run dev        # Сервер разработки (ts-node-dev)
npm run build      # Компиляция TypeScript в dist/
npm start          # Запуск закомпилированного сервера
npm run test       # Тестирование Vitest
```

---

*Авторы: Mezon Development Team | Лицензия: ISC*
