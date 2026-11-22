// src/layouts/LmsLayout.tsx
import { Link, Outlet, useLocation } from "react-router-dom";
import { Menu, LayoutDashboard } from "lucide-react";
import { ErrorBoundary } from "../components/ui/ErrorBoundary";
import LmsSideNav from"../components/LmsSideNav";
import { Toaster} from"sonner";
import { useAuth} from"../hooks/useAuth";

// Самые длинные пути первыми, чтобы /lms/school/classes не совпал с /lms/school
const LMS_TITLES: [string, string][] = [
  ["/lms/school/classes", "Мои классы"],
  ["/lms/school/schedule", "Расписание"],
  ["/lms/school/gradebook", "Журнал оценок"],
  ["/lms/school/homework", "Домашние задания"],
  ["/lms/school/attendance", "Посещаемость"],
  ["/lms/ai-assistant", "ИИ-методист"],
  ["/lms/diary", "Дневник"],
  ["/lms/school", "Главный обзор"],
];

export default function LmsLayout() {
 const { user, isLoading} = useAuth();
 const location = useLocation();
 const currentLabel = LMS_TITLES.find(([path]) => location.pathname.startsWith(path))?.[1] ?? "Обзор";

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-canvas">
        <span className="text-[13px] text-text-tertiary">Загрузка...</span>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-bg-canvas px-6 text-center">
        <div className="max-w-md space-y-4">
          <p className="text-xl font-semibold text-text-primary">Сессия потеряна</p>
          <p className="text-[13px] text-text-tertiary">
            Вы не авторизованы. Войдите для доступа к LMS.
          </p>
          <Link
            to="/auth/login"
            className="inline-flex items-center justify-center rounded-lg bg-accent px-5 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-accent-hover"
          >
            Войти
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mezon-app">
      <LmsSideNav />

      <div className="mezon-workspace">
        <header className="mezon-top-bar">
          <div className="mezon-top-bar__leading">
            <button
              className="mezon-mobile-menu-btn"
              onClick={() => (window as any).toggleMobileMenu?.()}
              aria-label="Открыть меню"
            >
              <Menu className="h-5 w-5" />
            </button>
            <nav className="mezon-breadcrumb" aria-label="Хлебные крошки">
              <span className="hidden sm:inline">Школьная LMS</span>
              <span className="mezon-breadcrumb__sep hidden sm:inline" aria-hidden="true">/</span>
              <span className="mezon-breadcrumb__current">{currentLabel}</span>
            </nav>
          </div>

          <div className="mezon-top-bar__cluster">
            <Link to="/dashboard" className="mezon-top-bar__link" title="Вернуться в ERP">
              <LayoutDashboard className="h-4 w-4" />
              <span>Вернуться в ERP</span>
            </Link>
          </div>
        </header>

        <main className="mezon-main">
          <Toaster position="top-right" closeButton />
          <div className="mezon-main-inner macos-animate-fade-in">
            <ErrorBoundary resetKey={location.pathname}>
              <Outlet />
            </ErrorBoundary>
          </div>
        </main>
      </div>
    </div>
  );
}
