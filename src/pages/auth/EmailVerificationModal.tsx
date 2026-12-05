import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MailCheck } from 'lucide-react';
import { authApi } from '@/core/api/authApi';
import {
  createEmptyOtpCells,
  isOtpComplete,
  joinOtpCells,
} from '@/core/auth/otpCode';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { OtpCodeInput } from '@/components/ui/OtpCodeInput';

export interface EmailVerificationModalProps {
  email: string | null;
  lastSentAt: number;
  onCodeSent: (email: string) => void;
  onClose: () => void;
  onVerified: (verifiedEmail: string) => void;
}

export const EmailVerificationModal: React.FC<EmailVerificationModalProps> = ({
  email,
  lastSentAt,
  onCodeSent,
  onClose,
  onVerified,
}) => {
  const isOpen = Boolean(email);
  const [cells, setCells] = useState<string[]>(() => createEmptyOtpCells());
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [blockedUntilByEmail, setBlockedUntilByEmail] = useState<Record<string, number>>({});
  const [retryAfterByEmail, setRetryAfterByEmail] = useState<Record<string, number>>({});
  const [codeExpired, setCodeExpired] = useState(false);
  const [now, setNow] = useState(Date.now);

  const blockedUntil = email ? blockedUntilByEmail[email] ?? 0 : 0;
  const retryAfter = email ? retryAfterByEmail[email] ?? 0 : 0;
  const blocked = blockedUntil > now;
  const resendSeconds = Math.max(0, Math.ceil((Math.max(lastSentAt + 60_000, retryAfter, blockedUntil) - now) / 1000));
  const working = busy || resending;

  const submittingRef = useRef(false);
  const lastSubmittedCodeRef = useRef<string | null>(null);

  useEffect(() => {
    setCells(createEmptyOtpCells());
    setError(null);
    setBusy(false);
    setResending(false);
    setSuccess(null);
    setCodeExpired(false);
    setNow(Date.now());
    submittingRef.current = false;
    lastSubmittedCodeRef.current = null;
  }, [email]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isOpen]);

  const submitCode = useCallback(
    async (codeToVerify: string) => {
      if (!email || submittingRef.current || blocked || codeExpired) return;
      if (!/^\d{6}$/.test(codeToVerify)) return;

      submittingRef.current = true;
      lastSubmittedCodeRef.current = codeToVerify;
      setBusy(true);
      setError(null);
      setSuccess(null);

      try {
        await authApi.verifyEmail({
          email,
          emailCode: codeToVerify,
        });
        onVerified(email);
      } catch (err) {
        const problem = err as Error & { code?: string; status?: number };
        if (problem.code === 'CODE_NOT_SENT' && problem.status === 400) {
          setBlockedUntilByEmail((previous) => ({ ...previous, [email]: Date.now() + 600_000 }));
        } else if (problem.code === 'CODE_EXPIRED') {
          setCodeExpired(true);
        }
        setError(problem.message || 'Не удалось подтвердить код. Попробуйте ещё раз.');
      } finally {
        submittingRef.current = false;
        setBusy(false);
      }
    },
    [blocked, codeExpired, email, onVerified]
  );

  const resendCode = async () => {
    if (!email || submittingRef.current || resendSeconds > 0) return;
    submittingRef.current = true;
    setResending(true);
    setError(null);
    setSuccess(null);
    try {
      await authApi.resendEmail({ email });
      onCodeSent(email);
      setNow(Date.now());
      setCells(createEmptyOtpCells());
      lastSubmittedCodeRef.current = null;
      setCodeExpired(false);
      setSuccess('Новый код отправлен. Используйте последнее письмо: предыдущий код больше не действует.');
    } catch (err) {
      const problem = err as Error & { code?: string };
      if (problem.code === 'TIMED_OUT') {
        setRetryAfterByEmail((previous) => ({ ...previous, [email]: Date.now() + 60_000 }));
      }
      setError(problem.message || 'Не удалось отправить код. Попробуйте позже.');
    } finally {
      submittingRef.current = false;
      setResending(false);
    }
  };

  const handleCellsChange = (nextCells: string[]) => {
    setCells(nextCells);
    if (error) {
      setError(null);
    }
    const joined = joinOtpCells(nextCells);
    if (joined !== lastSubmittedCodeRef.current) {
      lastSubmittedCodeRef.current = null;
    }
  };

  const handleAutoComplete = useCallback(
    (code: string) => {
      if (lastSubmittedCodeRef.current === code) return;
      void submitCode(code);
    },
    [submitCode]
  );

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!isOtpComplete(cells)) return;
    void submitCode(joinOtpCells(cells));
  };

  const handleClear = () => {
    setCells(createEmptyOtpCells());
    setError(null);
    lastSubmittedCodeRef.current = null;
  };

  const hasDigits = cells.some(Boolean);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Подтверждение почты"
      maxWidth="sm"
      closeOnBackdropClick={false}
      disableClose={working}
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-surface-container flex items-center justify-center shrink-0 text-on-surface mt-0.5">
            <MailCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1 space-y-1.5 text-sm text-secondary leading-relaxed">
            <p>Для подтверждения почты введите 6-значный код из письма на адрес:</p>
            <p className="inline-block max-w-full rounded-lg bg-surface-container px-2.5 py-1 font-medium text-on-surface [overflow-wrap:anywhere]">
              {email}
            </p>
            <p className="text-xs text-on-surface-variant">
              Введите код ниже или вставьте его целиком из письма.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <OtpCodeInput
            value={cells}
            onChange={handleCellsChange}
            disabled={working || blocked || codeExpired}
            hasError={Boolean(error)}
            autoFocus={isOpen}
            onComplete={handleAutoComplete}
          />
          <div className="flex items-center justify-between text-xs text-on-surface-variant">
            <span>Код действует 15 минут. Проверьте также «Спам».</span>
            {hasDigits && !working && !blocked && !codeExpired && (
              <button
                type="button"
                onClick={handleClear}
                className="font-medium text-secondary hover:text-on-surface hover:underline shrink-0 ml-2"
              >
                Очистить
              </button>
            )}
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="p-3 rounded-lg bg-error/10 border border-error/20 text-sm text-error"
          >
            {error}
          </p>
        )}

        {success && (
          <p role="status" className="p-3 rounded-lg bg-surface-container border border-outline-variant text-sm text-on-surface">
            {success}
          </p>
        )}

        <div className="space-y-2">
          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={() => void resendCode()}
            isLoading={resending}
            disabled={busy || resendSeconds > 0}
          >
            Отправить код повторно
          </Button>
          {resendSeconds > 0 && (
            <p className="text-center text-xs text-secondary">
              {blocked ? 'Повторить можно через' : 'Повторная отправка через'} {Math.floor(resendSeconds / 60)}:{String(resendSeconds % 60).padStart(2, '0')}
            </p>
          )}
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={working}
          >
            Закрыть
          </Button>
          <Button
            type="submit"
            isLoading={busy}
            disabled={resending || !isOtpComplete(cells) || blocked || codeExpired}
          >
            Подтвердить
          </Button>
        </div>
      </form>
    </Modal>
  );
};
