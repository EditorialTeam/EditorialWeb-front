import React, { useEffect, useRef } from 'react';
import {
  OTP_LENGTH,
  applyOtpBackspace,
  applyOtpDelete,
  applyOtpInput,
  applyOtpPaste,
  isOtpComplete,
  joinOtpCells,
} from '@/core/auth/otpCode';
import { cn } from '@/core/utils/cn';

export interface OtpCodeInputProps {
  value: string[];
  onChange: (cells: string[]) => void;
  length?: number;
  disabled?: boolean;
  hasError?: boolean;
  autoFocus?: boolean;
  onComplete?: (code: string) => void;
}

export const OtpCodeInput: React.FC<OtpCodeInputProps> = ({
  value,
  onChange,
  length = OTP_LENGTH,
  disabled = false,
  hasError = false,
  autoFocus = true,
  onComplete,
}) => {
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!autoFocus || disabled) return;
    // Defer so it runs after Modal's initial focus on the dialog container.
    const frameId = requestAnimationFrame(() => {
      inputsRef.current[0]?.focus();
      inputsRef.current[0]?.select();
    });
    return () => cancelAnimationFrame(frameId);
  }, [autoFocus, disabled]);

  const focusCell = (index: number) => {
    const clamped = Math.max(0, Math.min(index, length - 1));
    const el = inputsRef.current[clamped];
    if (el) {
      el.focus();
      el.select();
    }
  };

  const commitUpdate = (nextCells: string[], nextFocusIndex: number) => {
    onChange(nextCells);
    focusCell(nextFocusIndex);
    if (isOtpComplete(nextCells, length)) {
      onCompleteRef.current?.(joinOtpCells(nextCells));
    }
  };

  const handleChange = (index: number, event: React.ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;
    const raw = event.target.value;
    const result = applyOtpInput(value, index, raw, length);
    onChange(result.cells);
    if (result.nextFocusIndex !== index || raw.length > 1) {
      focusCell(result.nextFocusIndex);
    }
    if (isOtpComplete(result.cells, length)) {
      onCompleteRef.current?.(joinOtpCells(result.cells));
    }
  };

  const handlePaste = (index: number, event: React.ClipboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    event.preventDefault();
    const pasted = event.clipboardData.getData('text');
    const result = applyOtpPaste(value, index, pasted, length);
    commitUpdate(result.cells, result.nextFocusIndex);
  };

  const handleKeyDown = (index: number, event: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;

    if (event.key === 'Backspace') {
      event.preventDefault();
      const result = applyOtpBackspace(value, index, length);
      onChange(result.cells);
      focusCell(result.nextFocusIndex);
      return;
    }

    if (event.key === 'Delete') {
      event.preventDefault();
      const result = applyOtpDelete(value, index, length);
      onChange(result.cells);
      focusCell(result.nextFocusIndex);
      return;
    }

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      focusCell(index - 1);
      return;
    }

    if (event.key === 'ArrowRight') {
      event.preventDefault();
      focusCell(index + 1);
      return;
    }

    if (event.key === 'Home') {
      event.preventDefault();
      focusCell(0);
      return;
    }

    if (event.key === 'End') {
      event.preventDefault();
      focusCell(length - 1);
    }
  };

  return (
    <div
      role="group"
      aria-label={`Код подтверждения из ${length} цифр`}
      className="flex items-center justify-center gap-1.5 sm:gap-2.5"
    >
      {Array.from({ length }, (_, index) => {
        const cellValue = value[index] ?? '';
        const filled = /^\d$/.test(cellValue);

        return (
          <input
            key={index}
            ref={(el) => {
              inputsRef.current[index] = el;
            }}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            enterKeyHint={index === length - 1 ? 'done' : 'next'}
            autoComplete={index === 0 ? 'one-time-code' : 'off'}
            maxLength={length}
            disabled={disabled}
            value={cellValue}
            aria-label={`Цифра ${index + 1} из ${length}`}
            aria-invalid={hasError || undefined}
            onChange={(event) => handleChange(index, event)}
            onPaste={(event) => handlePaste(index, event)}
            onKeyDown={(event) => handleKeyDown(index, event)}
            onFocus={(event) => event.currentTarget.select()}
            className={cn(
              'w-10 h-12 sm:w-12 sm:h-14 rounded-xl border bg-surface text-center font-mono text-xl sm:text-2xl font-semibold tabular-nums text-on-surface transition-colors focus:outline-none focus:ring-1 disabled:opacity-50 disabled:bg-surface-container-low',
              hasError
                ? 'border-error bg-error/5 text-error focus:border-error focus:ring-error'
                : filled
                  ? 'border-primary/60 focus:border-primary focus:ring-primary'
                  : 'border-outline/70 focus:border-primary focus:ring-primary'
            )}
          />
        );
      })}
    </div>
  );
};
