import { FormEvent, useEffect, useRef, useState } from 'react';
import { authApi } from '@/core/api/authApi';
import { useAuth } from '@/core/auth/AuthContext';
import { createEmptyOtpCells, isOtpComplete, joinOtpCells } from '@/core/auth/otpCode';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { OtpCodeInput } from '@/components/ui/OtpCodeInput';

interface Props {
  isOpen: boolean;
  initialEmail?: string;
  emailReadOnly?: boolean;
  title?: string;
  onClose: () => void;
  onComplete: (email: string) => void;
}

export function PasswordResetModal({
  isOpen, initialEmail = '', emailReadOnly = false,
  title = 'Восстановление пароля', onClose, onComplete,
}: Props) {
  const { resetPassword } = useAuth();
  const [email, setEmail] = useState(initialEmail);
  const [verificationEmail, setVerificationEmail] = useState<string | null>(null);
  const [cells, setCells] = useState(createEmptyOtpCells);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [operation, setOperation] = useState<'send' | 'resend' | 'reset' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmationError, setConfirmationError] = useState<string | undefined>();
  const [retryAt, setRetryAt] = useState<Record<string, number>>({});
  const [blockedUntil, setBlockedUntil] = useState<Record<string, number>>({});
  const [codeExpired, setCodeExpired] = useState(false);
  const [now, setNow] = useState(Date.now);
  const inFlight = useRef(false);
  const emailInput = useRef<HTMLInputElement>(null);

  const targetEmail = (verificationEmail ?? email).trim().toLowerCase();
  const busy = operation !== null;
  const blocked = (blockedUntil[targetEmail] ?? 0) > now;
  const seconds = Math.max(0, Math.ceil((Math.max(retryAt[targetEmail] ?? 0, blockedUntil[targetEmail] ?? 0) - now) / 1000));

  useEffect(() => {
    setEmail(isOpen ? initialEmail : '');
    setVerificationEmail(null);
    setCells(createEmptyOtpCells());
    setPassword('');
    setConfirmation('');
    setShowPassword(false);
    setError(null);
    setMessage(null);
    setConfirmationError(undefined);
    setCodeExpired(false);
    setNow(Date.now());
  }, [isOpen, initialEmail]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isOpen]);

  const handleFailure = (err: unknown, action: 'send' | 'resend' | 'reset') => {
    const problem = err as Error & { code?: string; status?: number };
    if (problem.code === 'CODE_NOT_SENT' && problem.status === 400) {
      setBlockedUntil(previous => ({ ...previous, [targetEmail]: Date.now() + 600_000 }));
    } else if (problem.code === 'CODE_EXPIRED') {
      setCodeExpired(true);
    } else if (problem.code === 'TIMED_OUT' && action !== 'reset') {
      // The server does not report the remaining cooldown or lockout duration.
      setRetryAt(previous => ({ ...previous, [targetEmail]: Date.now() + 60_000 }));
    }
    setError(problem.message || 'Не удалось выполнить запрос. Попробуйте позже.');
  };

  const sendCode = async (resend: boolean) => {
    if (inFlight.current || seconds > 0) return;
    const action = resend ? 'resend' : 'send';
    inFlight.current = true;
    setOperation(action);
    setError(null);
    setMessage(null);
    try {
      if (resend) await authApi.resendPasswordReset({ email: targetEmail });
      else await authApi.requestPasswordReset({ email: targetEmail });
      setVerificationEmail(targetEmail);
      setRetryAt(previous => ({ ...previous, [targetEmail]: Date.now() + 60_000 }));
      setNow(Date.now());
      setCells(createEmptyOtpCells());
      setCodeExpired(false);
      setMessage(resend
        ? 'Новый код отправлен. Используйте последнее письмо: предыдущий код больше не действует.'
        : 'Код отправлен на вашу почту. Проверьте также папку «Спам».');
    } catch (err) {
      handleFailure(err, action);
    } finally {
      inFlight.current = false;
      setOperation(null);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (inFlight.current) return;
    if (!verificationEmail) {
      await sendCode(false);
      return;
    }
    if (blocked || codeExpired || !isOtpComplete(cells)) return;
    setError(null);
    setMessage(null);
    if (!password.trim() || password.length < 6) {
      setError('Новый пароль должен содержать не менее 6 символов.');
      return;
    }
    if (password !== confirmation) {
      setConfirmationError('Пароли не совпадают.');
      return;
    }
    setConfirmationError(undefined);
    inFlight.current = true;
    setOperation('reset');
    try {
      await resetPassword({ email: targetEmail, emailCode: joinOtpCells(cells), password });
      setPassword('');
      setConfirmation('');
      setCells(createEmptyOtpCells());
      setRetryAt(previous => ({ ...previous, [targetEmail]: 0 }));
      onComplete(targetEmail);
    } catch (err) {
      handleFailure(err, 'reset');
    } finally {
      inFlight.current = false;
      setOperation(null);
    }
  };

  const useExistingCode = () => {
    if (!emailInput.current?.reportValidity()) return;
    setVerificationEmail(targetEmail);
    setError(null);
    setMessage(null);
  };

  const backToEmail = () => {
    setVerificationEmail(null);
    setPassword('');
    setConfirmation('');
    setCells(createEmptyOtpCells());
    setCodeExpired(false);
    setError(null);
    setMessage(null);
    setConfirmationError(undefined);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} disableClose={busy} closeOnBackdropClick={false}>
      <form onSubmit={submit} className="space-y-5">
        <p className="text-sm text-secondary">
          Подтвердите доступ к почте кодом из письма и задайте новый пароль. После смены пароля потребуется войти заново.
        </p>
        {!verificationEmail ? (
          <Input ref={emailInput} id="password-reset-email" label="Электронная почта" type="email" value={email}
            onChange={event => { setEmail(event.target.value); setError(null); }} required maxLength={254}
            autoComplete="email" disabled={busy} readOnly={emailReadOnly} />
        ) : (
          <>
            <p className="text-sm text-secondary break-words">Код для смены пароля: <strong className="text-on-surface">{verificationEmail}</strong></p>
            <div className="space-y-2">
              <OtpCodeInput value={cells} onChange={setCells} disabled={busy || blocked || codeExpired} autoFocus={isOpen} hasError={Boolean(error)} />
              <p className="text-xs text-secondary">Код из 6 цифр действует 15 минут.</p>
            </div>
            <Input id="password-reset-new" label="Новый пароль" type={showPassword ? 'text' : 'password'}
              value={password} onChange={event => { setPassword(event.target.value); setConfirmationError(undefined); }}
              required minLength={6} autoComplete="new-password" disabled={busy} helperText="Не менее 6 символов" />
            <Input id="password-reset-confirm" label="Повторите новый пароль" type={showPassword ? 'text' : 'password'}
              value={confirmation} onChange={event => { setConfirmation(event.target.value); setConfirmationError(undefined); }}
              required minLength={6} autoComplete="new-password" disabled={busy} error={confirmationError}
              aria-invalid={Boolean(confirmationError)} />
            <label className="flex items-center gap-2 text-sm text-secondary">
              <input type="checkbox" checked={showPassword} onChange={event => setShowPassword(event.target.checked)} disabled={busy} />
              Показать пароль
            </label>
          </>
        )}
        {error && <p role="alert" className="p-3 rounded-lg bg-error/10 border border-error/20 text-sm text-error">{error}</p>}
        {message && <p role="status" className="p-3 rounded-lg bg-surface-container text-sm">{message}</p>}
        {seconds > 0 && <p className="text-center text-xs text-secondary">Повторить запрос через {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</p>}
        {verificationEmail && (
          <Button variant="outline" className="w-full" onClick={() => void sendCode(true)} isLoading={operation === 'resend'} disabled={busy || seconds > 0}>
            Отправить код повторно
          </Button>
        )}
        <Button type="submit" className="w-full" isLoading={operation === 'send' || operation === 'reset'}
          disabled={busy || (verificationEmail ? !isOtpComplete(cells) || blocked || codeExpired : seconds > 0)}>
          {verificationEmail ? 'Сохранить новый пароль' : 'Отправить код'}
        </Button>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="ghost" onClick={onClose} disabled={busy}>Отмена</Button>
          <button type="button" className="text-sm text-secondary hover:underline" disabled={busy}
            onClick={verificationEmail ? backToEmail : useExistingCode}>
            {verificationEmail ? 'Назад к email' : 'У меня уже есть код'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
