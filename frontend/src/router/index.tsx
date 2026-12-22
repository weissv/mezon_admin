// src/router/index.tsx
import { lazy, Suspense } from "react";
import { Routes, Route, Navigate, Outlet } from "react-router-dom";
import AuthLayout from "../layouts/AuthLayout";
import MainLayout from "../layouts/MainLayout";
import LmsLayout from "../layouts/LmsLayout";
import { useAuth } from "../hooks/useAuth";
import { FULL_ACCESS_ROLES } from "../types/common";
import { Spinner } from "../components/ui/LoadingState";

// Core Pages (Lazy loaded for optimal bundle size and fast initial load)
const LoginPage = lazy(() => import("../pages/LoginPage"));
const DashboardPage = lazy(() => import("../pages/DashboardPage"));
const ChildrenPage = lazy(() => import("../pages/ChildrenPage"));
const ChildDetailPage = lazy(() => import("../pages/ChildDetailPage"));
const EmployeesPage = lazy(() => import("../pages/EmployeesPage"));
const ClubsPage = lazy(() => import("../pages/ClubsPage"));
const AttendancePage = lazy(() => import("../pages/AttendancePage"));
const FinancePage = lazy(() => import("../pages/Finance"));
const InventoryPage = lazy(() => import("../pages/InventoryPage"));
const MenuPage = lazy(() => import("../pages/MenuPage"));
const MaintenancePage = lazy(() => import("../pages/MaintenancePage"));
const SecurityPage = lazy(() => import("../pages/SecurityPage"));
const ActionLogPage = lazy(() => import("../pages/ActionLogPage"));
const NotificationsPage = lazy(() => import("../pages/NotificationsPage"));
const DocumentsPage = lazy(() => import("../pages/DocumentsPage"));
const CalendarPage = lazy(() => import("../pages/CalendarPage"));
const FeedbackPage = lazy(() => import("../pages/FeedbackPage"));
const ProcurementPage = lazy(() => import("../pages/ProcurementPage"));
const RecipesPage = lazy(() => import("../pages/RecipesPage"));
const IntegrationPage = lazy(() => import("../pages/IntegrationPage"));
const OneCDataPage = lazy(() => import("../pages/OneCDataPage"));
const UsersPage = lazy(() => import("../pages/UsersPage"));
const AiAssistantPage = lazy(() => import("../pages/AiAssistantPage"));
const GroupsPage = lazy(() => import("../pages/GroupsPage"));
const StaffingPage = lazy(() => import("../pages/StaffingPage"));
const SchedulePage = lazy(() => import("../pages/SchedulePage"));
const LeadsPage = lazy(() => import("../pages/LeadsPage"));
const TasksPage = lazy(() => import("../pages/TasksPage"));
const ApplicantsPage = lazy(() => import("../pages/ApplicantsPage"));
const NotFoundPage = lazy(() => import("../pages/NotFoundPage"));

// LMS Pages (Lazy)
const LmsSchoolDashboard = lazy(() => import("../pages/lms/LmsSchoolDashboard"));
const LmsClassesPage = lazy(() => import("../pages/lms/LmsClassesPage"));
const LmsGradebookPage = lazy(() => import("../pages/lms/LmsGradebookPage"));
const LmsSchedulePage = lazy(() => import("../pages/lms/LmsSchedulePage"));
const LmsAssignmentsPage = lazy(() => import("../pages/lms/LmsAssignmentsPage"));
const LmsProgressPage = lazy(() => import("../pages/lms/LmsProgressPage"));
const LmsDiaryPage = lazy(() => import("../pages/lms/LmsDiaryPage"));

// Exam Pages (Lazy)
const ExamsPage = lazy(() => import("../pages/ExamsPage"));
const ExamEditorPage = lazy(() => import("../pages/ExamEditorPage"));
const ExamResultsPage = lazy(() => import("../pages/ExamResultsPage"));
const ExamTakePage = lazy(() => import("../pages/ExamTakePage"));

// Knowledge Base Pages (Lazy)
const ArticleList = lazy(() => import("../pages/KnowledgeBase/ArticleList"));
const ArticleView = lazy(() => import("../pages/KnowledgeBase/ArticleView"));

function LoadingScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-bg-canvas">
      <div className="flex flex-col items-center gap-3">
        <Spinner size="lg" />
        <span className="text-[13px] text-text-tertiary">Загружаем рабочее пространство…</span>
      </div>
    </div>
  );
}

function PrivateRoute() {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return <LoadingScreen />;
  }

  if (!user) {
    return <Navigate to="/auth/login" replace />;
  }
  return <Outlet />;
}

function RoleBasedRoute({ roles }: { roles: string[] }) {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return <LoadingScreen />;
  }

  // DEVELOPER, DIRECTOR, DEPUTY имеют полный доступ ко всему
  if (user && FULL_ACCESS_ROLES.includes(user.role)) {
    return <Outlet />;
  }

  if (!user || !roles.includes(user.role)) {
    return <Navigate to="/dashboard" replace />;
  }
  return <Outlet />;
}

function UserRestrictedRoute({ roles, allowedUsers }: { roles: string[]; allowedUsers: string[] }) {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return <LoadingScreen />;
  }

  // DEVELOPER, DIRECTOR, DEPUTY имеют полный доступ ко всему
  if (user && FULL_ACCESS_ROLES.includes(user.role)) {
    return <Outlet />;
  }

  if (!user || !roles.includes(user.role)) {
    return <Navigate to="/dashboard" replace />;
  }
  
  // Проверяем что пользователь в списке разрешённых
  if (!allowedUsers.includes(user.email)) {
    return <Navigate to="/dashboard" replace />;
  }
  
  return <Outlet />;
}

function TeacherRoute() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return <LoadingScreen />;
  }

  const allowedRoles = ["DEVELOPER", "DIRECTOR", "DEPUTY", "ADMIN", "TEACHER"];
  if (!user || !allowedRoles.includes(user.role)) {
    return <Navigate to="/dashboard" replace />;
  }
  return <Outlet />;
}

export default function Router() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <Routes>
        {/* Публичный роут для прохождения контрольных (без авторизации) */}
        <Route path="/exam/:token" element={<ExamTakePage />} />

        <Route path="/auth" element={<AuthLayout />}>
          <Route index element={<Navigate to="login" replace />} />
          <Route path="login" element={<LoginPage />} />
        </Route>

        <Route element={<PrivateRoute />}>
          {/* ERP Routes - доступны всем ролям включая учителей */}
          <Route path="/" element={<MainLayout />}>
              <Route index element={<Navigate to="dashboard" replace />} />
              <Route path="dashboard" element={<DashboardPage />} />
              <Route path="children" element={<ChildrenPage />} />
              <Route path="children/:id" element={<ChildDetailPage />} />
              <Route path="employees" element={<EmployeesPage />} />
              <Route path="clubs" element={<ClubsPage />} />
              <Route path="attendance" element={<AttendancePage />} />
              <Route path="finance" element={<FinancePage />} />
              <Route path="inventory" element={<InventoryPage />} />
              <Route path="menu" element={<MenuPage />} />
              <Route path="maintenance" element={<MaintenancePage />} />
              <Route path="security" element={<SecurityPage />} />
              <Route path="documents" element={<DocumentsPage />} />
              <Route path="calendar" element={<CalendarPage />} />
              <Route path="feedback" element={<FeedbackPage />} />
              <Route path="procurement" element={<ProcurementPage />} />
              <Route path="recipes" element={<RecipesPage />} />
              <Route path="schedule" element={<SchedulePage />} />
              <Route path="knowledge-base" element={<ArticleList />} />
              <Route path="knowledge-base/:slug" element={<ArticleView />} />

              <Route element={<RoleBasedRoute roles={["DEPUTY", "ADMIN"]} />}>
                <Route path="action-log" element={<ActionLogPage />} />
              </Route>

              <Route element={<RoleBasedRoute roles={["DEPUTY", "ADMIN", "ACCOUNTANT", "ZAVHOZ"]} />}>
                <Route path="tasks" element={<TasksPage />} />
              </Route>

              {/* Заявки с сайта и соискатели — директор, завуч, администратор (DEVELOPER/DIRECTOR — всегда) */}
              <Route element={<RoleBasedRoute roles={["DEPUTY", "ADMIN"]} />}>
                <Route path="leads" element={<LeadsPage />} />
                <Route path="applicants" element={<ApplicantsPage />} />
              </Route>

              <Route element={<RoleBasedRoute roles={["ADMIN"]} />}>
                <Route path="users" element={<UsersPage />} />
              </Route>

              <Route element={<RoleBasedRoute roles={["ADMIN", "DEPUTY"]} />}>
                <Route path="groups" element={<GroupsPage />} />
              </Route>

              <Route element={<UserRestrictedRoute roles={["DIRECTOR", "DEPUTY", "ADMIN"]} allowedUsers={["izumi"]} />}>
                <Route path="staffing" element={<StaffingPage />} />
              </Route>

              <Route element={<RoleBasedRoute roles={["DIRECTOR", "DEPUTY", "ADMIN"]} />}>
                <Route path="notifications" element={<NotificationsPage />} />
              </Route>

              <Route element={<RoleBasedRoute roles={["DIRECTOR", "DEPUTY", "ADMIN"]} />}>
                <Route path="ai-assistant" element={<AiAssistantPage />} />
              </Route>

              <Route element={<RoleBasedRoute roles={["DIRECTOR", "DEPUTY", "ADMIN", "ACCOUNTANT"]} />}>
                <Route path="integration" element={<IntegrationPage />} />
                <Route path="onec-data" element={<OneCDataPage />} />
              </Route>

              {/* Контрольные работы - для учителей и админов */}
              <Route element={<TeacherRoute />}>
                <Route path="exams" element={<ExamsPage />} />
                <Route path="exams/new" element={<ExamEditorPage />} />
                <Route path="exams/:id/edit" element={<ExamEditorPage />} />
                <Route path="exams/:id/results" element={<ExamResultsPage />} />
              </Route>

              <Route path="*" element={<NotFoundPage />} />
            </Route>

          {/* LMS Routes - School Management System */}
          <Route path="/lms" element={<LmsLayout />}>
            <Route index element={<Navigate to="school" replace />} />
            <Route path="dashboard" element={<Navigate to="school" replace />} />
            
            <Route path="school" element={<LmsSchoolDashboard />} />
            <Route path="school/classes" element={<LmsClassesPage />} />
            <Route path="school/classes/:classId" element={<LmsClassesPage />} />
            <Route path="school/gradebook" element={<LmsGradebookPage />} />
            <Route path="school/schedule" element={<LmsSchedulePage />} />
            <Route path="school/homework" element={<LmsAssignmentsPage />} />
            <Route path="school/attendance" element={<LmsProgressPage />} />
            
            <Route path="diary" element={<LmsDiaryPage />} />
            <Route path="ai-assistant" element={<AiAssistantPage />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
