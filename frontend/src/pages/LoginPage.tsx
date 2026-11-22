import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import { Check, ShieldCheck } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { FormError } from '../components/ui/FormError';

const loginSchema = z.object({
  login: z.string().min(1, 'Логин обязателен'),
  password: z.string().min(1, 'Пароль обязателен'),
});

type LoginFormData = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const navigate = useNavigate();
  const { login } = useAuth();
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (data: LoginFormData) => {
    try {
      await login(data.login, data.password);
      toast.success('Вход выполнен успешно');
      navigate('/');
    } catch (error: any) {
      const msg = error?.message || 'Неверные учетные данные';
      toast.error('Ошибка входа', { description: msg });
    }
  };

  const sellingPoints = [
    'Цифровые дашборды и аналитика в реальном времени',
    'Контуры питания, склада и закупок',
    'Расписание, контрольные и документооборот',
  ];

  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {/* Brand panel */}
      <aside
        className="relative hidden lg:flex flex-col justify-between overflow-hidden p-12 text-white"
        style={{
          background:
            'radial-gradient(120% 120% at 0% 0%, var(--brand-plum) 0%, rgba(154, 63, 124, 0) 60%), var(--brand-plum-deep)',
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -bottom-28 select-none font-[family-name:var(--font-brand)] text-[460px] font-semibold leading-none tracking-[-0.12em] text-white/[0.07]"
        >
          //
        </div>

        <p className="relative text-[13px] font-medium text-white/70">inspiring.School</p>

        <div className="relative max-w-md">
          <h1 className="font-[family-name:var(--font-brand)] text-[40px] font-medium leading-[1.12] tracking-[-0.045em] [text-wrap:balance]">
            Управляйте школой из одного окна
          </h1>
          <ul className="mt-8 space-y-3">
            {sellingPoints.map((point) => (
              <li key={point} className="flex items-start gap-3 text-[15px] text-white/90">
                <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/15">
                  <Check className="h-3 w-3" strokeWidth={3} />
                </span>
                {point}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-[12px] text-white/60">© {new Date().getFullYear()} Mezon</p>
      </aside>

      {/* Form */}
      <main className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-[380px]">
          <img src="/logo.png" alt="Mezon — inspiring.School" className="h-12 w-auto" />

          <h2 className="mt-10 font-[family-name:var(--font-brand)] text-[26px] font-medium tracking-[-0.04em] text-text-primary">Вход в систему</h2>
          <p className="mt-1.5 text-[14px] text-text-secondary">Используйте логин, выданный администратором школы.</p>

          <form onSubmit={handleSubmit(onSubmit)} className="mt-8 space-y-4" autoComplete="off">
            <div>
              <label className="mezon-form-label" htmlFor="login">
                Логин или e-mail
              </label>
              <Input
                id="login"
                type="text"
                autoComplete="off"
                placeholder="Введите логин"
                className="h-11 px-3.5 text-[14px]"
                {...register('login')}
              />
              <FormError message={errors.login?.message} />
            </div>

            <div>
              <label className="mezon-form-label" htmlFor="password">
                Пароль
              </label>
              <Input
                id="password"
                type="password"
                autoComplete="new-password"
                placeholder="••••••••"
                className="h-11 px-3.5 text-[14px]"
                {...register('password')}
              />
              <FormError message={errors.password?.message} />
            </div>

            <Button type="submit" className="w-full !mt-6" size="lg" isLoading={isSubmitting}>
              {isSubmitting ? 'Входим…' : 'Войти'}
            </Button>
          </form>

          <p className="mt-8 inline-flex items-center gap-1.5 text-[12px] text-text-tertiary">
            <ShieldCheck className="h-4 w-4 text-macos-green" />
            Соединение защищено
          </p>
        </div>
      </main>
    </div>
  );
}
