// src/pages/NotFoundPage.tsx
// 404 в фирменном стиле: крупный знак «//» вместо пустоты и понятный путь обратно
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Home, Search } from 'lucide-react';
import { Button } from '../components/ui/button';
import { openCommandPalette } from '../components/CommandPalette';

export default function NotFoundPage() {
  const navigate = useNavigate();

  return (
    <div className="mezon-lost">
      <span className="mezon-lost__mark" aria-hidden="true">//</span>
      <p className="mezon-lost__code">404</p>
      <h1 className="mezon-lost__title">Такой страницы нет</h1>
      <p className="mezon-lost__text">
        Ссылка устарела или в адресе опечатка. Найдите нужный раздел через поиск или вернитесь на главную.
      </p>
      <div className="mezon-lost__actions">
        <Button variant="outline" onClick={() => navigate(-1)}>
          <ArrowLeft className="h-4 w-4" />
          Назад
        </Button>
        <Button variant="outline" onClick={openCommandPalette}>
          <Search className="h-4 w-4" />
          Найти раздел
        </Button>
        <Button onClick={() => navigate('/dashboard')}>
          <Home className="h-4 w-4" />
          На главную
        </Button>
      </div>
    </div>
  );
}
