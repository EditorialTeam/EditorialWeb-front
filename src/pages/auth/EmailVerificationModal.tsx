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
  onClose: () => void;
  onVerified: (verifiedEmail: string) => void;
}

export const EmailVerificationModal: React.FC<EmailVerificationModalProps> = ({
  email,
  onClose,
  onVerified,
}) => {
  const isOpen = Boolean(email);
  const [cells, setCells] = useState<string[]>(() => createEmptyOtpCells());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attemptsExhausted, setAttemptsExhausted] = useState(false);

  const submittingRef = useRef(false);
  const lastSubmittedCodeRef = useRef<string | null>(null);

  useEffect(() => {
    setCells(createEmptyOtpCells());
    setError(null);
    setBusy(false);
    setAttemptsExhausted(false);
    submittingRef.current = false;
    lastSubmittedCodeRef.current = null;
  }, [email]);

  const submitCode = useCallback(
    async (codeToVerify: string) => {
      if (!email || submittingRef.current || attemptsExhausted) return;
      if (!/^\d{6}$/.test(codeToVerify)) return;

      submittingRef.current = true;
      lastSubmittedCodeRef.current = codeToVerify;
      setBusy(true);
      setError(null);

      try {
        await authApi.verifyEmail({
          email,
          emailCode: codeToVerify,
        });
        onVerified(email);
      } catch (err) {
        const problem = err as Error & { code?: string; status?: number };
        if (problem.code === 'CODE_NOT_SENT' && problem.status === 400) {
          setAttemptsExhausted(true);
        }
        setError(problem.message || 'Не удалось подтвердить код. Попробуйте ещё раз.');
      } finally {
        submittingRef.current = false;
        setBusy(false);
      }
    },
    [attemptsExhausted, email, onVerified]
  );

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
      disableClose={busy}
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-surface-container flex items-center justify-center shrink-0 text-on-surface mt-0.5">
            <MailCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1 space-y-1.5 text-sm text-secondary leading-relaxed">
            <p>Мы отправили 6-значный код на адрес:</p>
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
            disabled={busy || attemptsExhausted}
            hasError={Boolean(error)}
            autoFocus={isOpen}
            onComplete={handleAutoComplete}
          />
          <div className="flex items-center justify-between text-xs text-on-surface-variant">
            <span>Код действует 15 минут. Проверьте также «Спам».</span>
            {hasDigits && !busy && !attemptsExhausted && (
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

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={busy}
          >
            Закрыть
          </Button>
          <Button
            type="submit"
            isLoading={busy}
            disabled={!isOtpComplete(cells) || attemptsExhausted}
          >
            Подтвердить
          </Button>
        </div>
      </form>
    </Modal>
  );
};
