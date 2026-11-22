// src/components/LmsSideNav.tsx
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import clsx from "clsx";
import {
  Bot,
  BookOpenText,
  CalendarRange,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  NotebookPen,
  NotebookTabs,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { ROLE_LABELS } from "../types/auth";
import type { UserRole } from "../types/auth";

type LmsLink = { path: string; label: string; section: string; roles: string[]; icon: LucideIcon };

const STAFF = ["DEVELOPER", "ADMIN", "DIRECTOR", "DEPUTY", "TEACHER"];
const EVERYONE = [...STAFF, "ACCOUNTANT", "ZAVHOZ"];

const LINKS: LmsLink[] = [
  { path: "/lms/school", label: "Главный обзор", section: "workspace", roles: EVERYONE, icon: LayoutDashboard },
  { path: "/lms/ai-assistant", label: "ИИ-методист", section: "workspace", roles: STAFF, icon: Bot },
  { path: "/lms/school/classes", label: "Мои классы", section: "learning", roles: STAFF, icon: UsersRound },
  { path: "/lms/school/schedule", label: "Расписание", section: "learning", roles: EVERYONE, icon: CalendarRange },
  { path: "/lms/school/gradebook", label: "Журнал оценок", section: "learning", roles: STAFF, icon: NotebookTabs },
  { path: "/lms/school/homework", label: "Домашние задания", section: "learning", roles: STAFF, icon: NotebookPen },
  { path: "/lms/school/attendance", label: "Посещаемость", section: "learning", roles: STAFF, icon: ClipboardList },
  { path: "/lms/diary", label: "Дневник", section: "student", roles: ["STUDENT", "PARENT"], icon: BookOpenText },
];

const SECTIONS = [
  { id: "workspace", label: "Рабочее место" },
  { id: "learning", label: "Учебный процесс" },
  { id: "student", label: "Личное" },
];

const getInitials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "?";

export default function LmsSideNav() {
  const { user, logout } = useAuth();
  const loc = useLocation();
  const navigate = useNavigate();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [logoClicks, setLogoClicks] = useState(0);
  const [isLogoSpinning, setIsLogoSpinning] = useState(false);
  const clickTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const role = (user?.role || "TEACHER") as UserRole;
  const userName = user?.employee
    ? [user.employee.firstName, user.employee.lastName].filter(Boolean).join(" ")
    : user?.email ?? "Пользователь";

  const closeMobileMenu = () => setIsMobileMenuOpen(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    (window as any).toggleMobileMenu = () => setIsMobileMenuOpen((prev) => !prev);
    return () => {
      delete (window as any).toggleMobileMenu;
    };
  }, []);

  useEffect(() => setIsMobileMenuOpen(false), [loc.pathname]);

  useEffect(() => {
    return () => {
      if (clickTimeoutRef.current) clearTimeout(clickTimeoutRef.current);
    };
  }, []);

  const handleLogoClick = (e: React.MouseEvent) => {
    e.preventDefault();
    const next = logoClicks + 1;
    setLogoClicks(next);
    if (clickTimeoutRef.current) clearTimeout(clickTimeoutRef.current);
    clickTimeoutRef.current = setTimeout(() => setLogoClicks(0), 2000);
    if (next === 10) {
      setIsLogoSpinning(true);
      setLogoClicks(0);
      setTimeout(() => setIsLogoSpinning(false), 1000);
    }
  };

  const handleLogout = () => {
    logout();
    navigate("/auth/login");
  };

  const filteredLinks = LINKS.filter((l) => l.roles.includes(role) || l.roles.includes("STUDENT"));
  const groupedLinks = SECTIONS.map((section) => ({
    ...section,
    links: filteredLinks.filter((link) => link.section === section.id),
  })).filter((group) => group.links.length > 0);

  return (
    <>
      {isMobileMenuOpen && <div className="mezon-mobile-overlay" onClick={closeMobileMenu} />}

      <aside
        className={clsx("mezon-sidenav", isMobileMenuOpen && "mezon-sidenav--mobile-open")}
        aria-label="Навигация LMS"
      >
        <div className="mezon-sidenav__brand">
          <div className="flex items-center gap-2.5">
            <img
              src="/logo.png"
              alt="Mezon"
              onClick={handleLogoClick}
              className={clsx(isLogoSpinning && "animate-spin-flip")}
              style={{ transformStyle: "preserve-3d" }}
            />
            <span className="mezon-sidenav__product">LMS</span>
          </div>
          <button className="mezon-mobile-close" onClick={closeMobileMenu} aria-label="Закрыть меню">
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="mezon-sidenav__nav">
          {groupedLinks.map((group) => (
            <div key={group.id} className="mezon-nav-group">
              <p className="mezon-nav-label">{group.label}</p>
              {group.links.map((l) => {
                const Icon = l.icon;
                const isActive =
                  loc.pathname === l.path || (l.path !== "/lms/school" && loc.pathname.startsWith(l.path));
                return (
                  <Link
                    key={l.path}
                    to={l.path}
                    className={clsx("mezon-nav-link", isActive && "mezon-nav-link--active")}
                    aria-current={isActive ? "page" : undefined}
                    onClick={closeMobileMenu}
                  >
                    <Icon className="mezon-nav-link__icon" strokeWidth={isActive ? 2.1 : 1.8} />
                    <span className="mezon-nav-link__label">{l.label}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="mezon-sidenav__footer">
          <div className="mezon-user">
            <span className="mezon-user__avatar" aria-hidden="true">{getInitials(userName)}</span>
            <span className="mezon-user__meta">
              <span className="mezon-user__name" title={userName}>{userName}</span>
              <span className="mezon-user__role">{ROLE_LABELS[role] ?? role}</span>
            </span>
            <button type="button" className="mezon-icon-btn" onClick={handleLogout} aria-label="Выйти" title="Выйти">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
