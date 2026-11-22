import React, { useState} from"react";
import {
  LayoutDashboard,
  ArrowLeftRight,
  FileText,
  Users,
  BarChart3,
} from"lucide-react";
import DashboardView from"./views/DashboardView";
import TransactionsView from"./views/TransactionsView";
import InvoicesView from"./views/InvoicesView";
import DebtorsView from"./views/DebtorsView";
import FinanceRegistersView from"./views/FinanceRegistersView";
import FinanceStatisticsView from"./views/FinanceStatisticsView";
import { PageHeader, PageStack } from "../../components/ui/page";

type TabId ="dashboard"|"transactions"|"invoices"|"debtors"|"registers"|"statistics";

const tabs: { id: TabId; label: string; icon: React.ReactNode}[] = [
 { id:"dashboard", label:"Обзор", icon: <LayoutDashboard className="h-4 w-4"/>},
 { id:"transactions", label:"Транзакции", icon: <ArrowLeftRight className="h-4 w-4"/>},
 { id:"invoices", label:"Накладные", icon: <FileText className="h-4 w-4"/>},
 { id:"debtors", label:"Дебиторы", icon: <Users className="h-4 w-4"/>},
  { id:"registers", label:"НДС и активы", icon: <BarChart3 className="h-4 w-4"/>},
  { id:"statistics", label:"Статистика расходов", icon: <BarChart3 className="h-4 w-4"/>},
];

export default function FinancePage() {
 const [activeTab, setActiveTab] = useState<TabId>("dashboard");

  return (
  <PageStack>
  <PageHeader
  eyebrow="Операции"
  title="Финансы"
  description="Остатки, транзакции, накладные и дебиторская задолженность."
  icon={<LayoutDashboard className="h-5 w-5"/>}
  meta={<span className="mezon-badge macos-badge-neutral">{tabs.find((tab) => tab.id === activeTab)?.label}</span>}
  />

  <nav className="mezon-tabs" aria-label="Разделы финансов">
 {tabs.map((tab) => (
 <button
 key={tab.id}
 type="button"
 onClick={() => setActiveTab(tab.id)}
 className={`mezon-tab${activeTab === tab.id ? " mezon-tab--active" : ""}`}
 aria-current={activeTab === tab.id ? "page" : undefined}
 >
 {tab.icon}
 {tab.label}
  </button>
  ))}
  </nav>

  <div>
  {activeTab ==="dashboard"&& <DashboardView />}
  {activeTab ==="transactions"&& <TransactionsView />}
  {activeTab ==="invoices"&& <InvoicesView />}
  {activeTab ==="debtors"&& <DebtorsView />}
  {activeTab ==="registers"&& <FinanceRegistersView />}
  {activeTab ==="statistics"&& <FinanceStatisticsView />}
  </div>
  </PageStack>
  );
}
