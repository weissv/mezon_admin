import { useState } from 'react';
import { Lock, Shield, Users } from 'lucide-react';
import { PageHeader, PageStack } from '../components/ui/page';
import { Button } from '../components/ui/button';
import { RolesPermissionsView } from './users/RolesPermissionsView';
import { UsersDirectoryView } from './users/UsersDirectoryView';

type ViewTab = 'users' | 'roles';

export default function UsersPage() {
  const [activeTab, setActiveTab] = useState<ViewTab>('users');

  return (
    <PageStack>
      <PageHeader
        eyebrow="Доступ и безопасность"
        title="Пользователи"
        icon={<Shield className="h-5 w-5" />}
        meta={
          <span className="mezon-badge macos-badge-neutral">
            {activeTab === 'users' ? 'Каталог учётных записей' : 'Матрица ролей'}
          </span>
        }
        description="Учётные записи сотрудников, роли и права доступа к модулям."
      />

      <div>
        <div className="mezon-tabs">
          <button type="button" className={`mezon-tab${activeTab === 'users' ? ' mezon-tab--active' : ''}`}
            onClick={() => setActiveTab('users')}
          >
            <Users className="h-4 w-4" />
            Пользователи
          </button>
          <button type="button" className={`mezon-tab${activeTab === 'roles' ? ' mezon-tab--active' : ''}`}
            onClick={() => setActiveTab('roles')}
          >
            <Lock className="h-4 w-4" />
            Роли и права
          </button>
        </div>
      </div>

      {activeTab === 'users' ? <UsersDirectoryView /> : <RolesPermissionsView />}
    </PageStack>
  );
}
