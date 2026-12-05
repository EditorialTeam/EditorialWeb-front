import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/core/auth/AuthContext';
import { AUTH_NOTICE_STORAGE_KEY } from '@/core/auth/sessionHelpers';
import { authApi } from '@/core/api/authApi';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { EmailVerificationModal } from './EmailVerificationModal';
import { PasswordResetModal } from './PasswordResetModal';
import { ThemeToggle } from '@/components/ui/ThemeToggle';

export function AuthPage() {
  const [params, setParams] = useSearchParams();
  const register = params.get('tab') === 'register';
  const { login, isAuthenticated, authNotice, clearAuthNotice } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const passwordResetEmail = typeof location.state?.passwordResetEmail === 'string'
    ? location.state.passwordResetEmail as string : '';

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState(passwordResetEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(passwordResetEmail
    ? 'Пароль изменён. Войдите в аккаунт с новым паролем.' : null);
  const [resettingPassword, setResettingPassword] = useState(false);

  const [verificationEmail, setVerificationEmail] = useState<string | null>(null);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const [codeSentAt, setCodeSentAt] = useState<Record<string, number>>({});

  const handleCodeSent = (sentEmail: string) => {
    setCodeSentAt((previous) => ({ ...previous, [sentEmail]: Date.now() }));
  };

  useEffect(() => {
    let isBanned = authNotice === 'banned';
    if (!isBanned) {
      try {
        isBanned = sessionStorage.getItem(AUTH_NOTICE_STORAGE_KEY) === 'banned';
      } catch {
        /* ignore */
      }
    }
    if (isBanned) {
      clearAuthNotice();
      setError('Ваш аккаунт заблокирован администратором. Вход невозможен.');
    }
  }, [authNotice, clearAuthNotice]);

  useEffect(() => {
    if (isAuthenticated) navigate('/', { replace: true });
  }, [isAuthenticated, navigate]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    setPendingVerificationEmail(null);

    const normalizedEmail = email.trim().toLowerCase();

    try {
      if (register) {
        const trimmedUsername = username.trim();
        const trimmedDisplayName = displayName.trim();
        if (!trimmedUsername) {
          setError('Введите имя пользователя.');
          return;
        }
        if (!trimmedDisplayName) {
          setError('Введите отображаемое имя.');
          return;
        }

        await authApi.register({
          username: trimmedUsername,
          email: normalizedEmail,
          password,
          displayName: trimmedDisplayName,
        });
        setPassword('');
        handleCodeSent(normalizedEmail);
        setPendingVerificationEmail(normalizedEmail);
        setVerificationEmail(normalizedEmail);
      } else {
        await login({ email: normalizedEmail, password });
      }
    } catch (err) {
      const problem = err as Error & { code?: string; status?: number };
      if (register && problem.code === 'CODE_NOT_SENT' && (problem.status ?? 0) >= 500) {
        setPassword('');
        setPendingVerificationEmail(normalizedEmail);
        setError('Аккаунт создан, но письмо с кодом отправить не удалось. Откройте подтверждение почты и нажмите «Отправить код повторно».');
      } else if (register && problem.code === 'TIMED_OUT') {
        setPendingVerificationEmail(normalizedEmail);
        setError(problem.message);
      } else if (problem.code === 'ACCOUNT_STILL_PENDING') {
        setPendingVerificationEmail(normalizedEmail || null);
        setError(
          'Аккаунт ещё не активирован: подтвердите почту кодом из письма или подождите несколько секунд, пока создаётся профиль.'
        );
      } else if (problem.code === 'BANNED_ACCOUNT') {
        setError('Ваш аккаунт заблокирован администратором. Вход невозможен.');
      } else if (!register && problem.status === 401 && !problem.code) {
        setError('Неверный email или пароль.');
      } else {
        setError(problem.message || 'Не удалось выполнить запрос. Повторите попытку.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleEmailVerified = (verifiedEmail: string) => {
    setVerificationEmail(null);
    setPendingVerificationEmail(null);
    setEmail(verifiedEmail);
    setPassword('');
    setError(null);
    setParams({});
    setSuccess(
      'Почта подтверждена! Создание профиля может занять несколько секунд, после чего можно войти.'
    );
  };

  const handlePasswordReset = (resetEmail: string) => {
    setResettingPassword(false);
    setEmail(resetEmail);
    setPassword('');
    setVerificationEmail(null);
    setPendingVerificationEmail(null);
    setError(null);
    setParams({});
    setSuccess('Пароль изменён. Войдите в аккаунт с новым паролем.');
  };

  return (
    <div className="min-h-screen bg-background flex flex-col px-4 py-8">
      <header className="w-full max-w-5xl mx-auto flex items-center justify-between gap-4">
        <Link to="/" className="text-xl font-bold tracking-tight">
          Editorial
        </Link>
        <ThemeToggle />
      </header>
      <main className="my-auto py-12 w-full max-w-md mx-auto">
        <form
          onSubmit={submit}
          className="bg-surface rounded-xl border border-outline-variant p-6 sm:p-8 space-y-5"
        >
          <h1 className="text-2xl font-bold">
            {register ? 'Создать аккаунт' : 'Войти в аккаунт'}
          </h1>
          {register && (
            <Input
              label="Имя пользователя"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              required
              maxLength={20}
              autoComplete="username"
              disabled={busy}
              helperText="До 20 символов"
            />
          )}
          {register && (
            <Input
              label="Отображаемое имя"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              required
              minLength={1}
              maxLength={40}
              autoComplete="nickname"
              disabled={busy}
              helperText="От 1 до 40 символов"
            />
          )}
          <Input
            label="Электронная почта"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            maxLength={254}
            autoComplete="email"
            disabled={busy}
          />
          <Input
            label="Пароль"
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            minLength={register ? 6 : undefined}
            maxLength={register ? 100 : undefined}
            autoComplete={register ? 'new-password' : 'current-password'}
            disabled={busy}
            helperText={register ? 'От 6 до 100 символов' : undefined}
          />
          <label className="flex items-center gap-2 text-sm text-secondary">
            <input
              type="checkbox"
              checked={showPassword}
              onChange={(event) => setShowPassword(event.target.checked)}
            />
            Показать пароль
          </label>
          <button type="button" disabled={busy} onClick={() => setResettingPassword(true)}
            className="text-sm text-secondary hover:underline">
            Забыли пароль?
          </button>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-error/10 border border-error/20 text-sm text-error space-y-2"
            >
              <p>{error}</p>
              {pendingVerificationEmail && (
                <button
                  type="button"
                  onClick={() => setVerificationEmail(pendingVerificationEmail)}
                  className="font-medium underline underline-offset-2 hover:opacity-80"
                >
                  Ввести код подтверждения для {pendingVerificationEmail}
                </button>
              )}
            </div>
          )}

          {success && (
            <p
              role="status"
              className="p-3 rounded-lg bg-surface-container border border-outline-variant text-sm text-on-surface"
            >
              {success}
            </p>
          )}

          {!error && pendingVerificationEmail && (
            <div className="p-3 rounded-lg bg-surface-container border border-outline-variant text-sm text-secondary flex flex-col gap-1.5">
              <span>
                Ожидается подтверждение почты{' '}
                <strong className="text-on-surface">{pendingVerificationEmail}</strong>.
              </span>
              <button
                type="button"
                onClick={() => setVerificationEmail(pendingVerificationEmail)}
                className="self-start font-medium text-on-surface underline underline-offset-2"
              >
                Открыть окно ввода кода
              </button>
            </div>
          )}

          <Button type="submit" isLoading={busy} className="w-full">
            {register ? 'Зарегистрироваться' : 'Войти'}
          </Button>
          <button
            type="button"
            disabled={busy}
            className="text-sm text-secondary hover:underline"
            onClick={() => {
              setParams(register ? {} : { tab: 'register' });
              setError(null);
              setSuccess(null);
            }}
          >
            {register ? 'Уже есть аккаунт? Войти' : 'Создать аккаунт'}
          </button>
        </form>
      </main>

      <EmailVerificationModal
        email={verificationEmail}
        lastSentAt={verificationEmail ? codeSentAt[verificationEmail] ?? 0 : 0}
        onCodeSent={handleCodeSent}
        onClose={() => setVerificationEmail(null)}
        onVerified={handleEmailVerified}
      />
      <PasswordResetModal isOpen={resettingPassword} initialEmail={email}
        onClose={() => setResettingPassword(false)} onComplete={handlePasswordReset} />
    </div>
  );
}
