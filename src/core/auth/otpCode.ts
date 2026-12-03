export const OTP_LENGTH = 6;

export interface OtpUpdateResult {
  cells: string[];
  nextFocusIndex: number;
}

function clampIndex(index: number, length: number): number {
  return Math.max(0, Math.min(index, length - 1));
}

function normalizeCells(cells: readonly string[], length: number): string[] {
  return Array.from({ length }, (_, idx) => {
    const value = cells[idx] ?? '';
    return /^\d$/.test(value) ? value : '';
  });
}

export function createEmptyOtpCells(length = OTP_LENGTH): string[] {
  return Array.from({ length }, () => '');
}

export function extractDigits(raw: string): string {
  return raw.replace(/\D/g, '');
}

/**
 * Applies clipboard paste into OTP cells:
 * - Extracts digits only (handles formatted strings like "123 456" or "Ваш код - 123456").
 * - If at least `length` digits are pasted, fills all cells from index 0.
 * - Otherwise fills sequentially starting at `startIndex`.
 */
export function applyOtpPaste(
  cells: readonly string[],
  startIndex: number,
  clipboardText: string,
  length = OTP_LENGTH
): OtpUpdateResult {
  const digits = extractDigits(clipboardText);
  const next = normalizeCells(cells, length);
  if (!digits) {
    return { cells: next, nextFocusIndex: clampIndex(startIndex, length) };
  }

  const writeFrom = digits.length >= length ? 0 : clampIndex(startIndex, length);
  let lastWritten = writeFrom;
  for (let i = 0; i < digits.length && writeFrom + i < length; i++) {
    next[writeFrom + i] = digits[i];
    lastWritten = writeFrom + i;
  }

  const nextFocusIndex = Math.min(lastWritten + 1, length - 1);
  return { cells: next, nextFocusIndex };
}

/**
 * Handles `onChange` on a single OTP cell:
 * - Empty value clears the cell.
 * - Multiple digits (OS one-time-code autofill / mobile paste) distribute across cells.
 * - Single digit sets the cell and advances focus.
 * - Non-digit input is ignored without altering existing cells.
 */
export function applyOtpInput(
  cells: readonly string[],
  index: number,
  rawValue: string,
  length = OTP_LENGTH
): OtpUpdateResult {
  const targetIndex = clampIndex(index, length);
  const next = normalizeCells(cells, length);

  if (rawValue === '') {
    next[targetIndex] = '';
    return { cells: next, nextFocusIndex: targetIndex };
  }

  const digits = extractDigits(rawValue);
  if (!digits) {
    return { cells: next, nextFocusIndex: targetIndex };
  }

  if (digits.length > 1) {
    return applyOtpPaste(next, targetIndex, digits, length);
  }

  next[targetIndex] = digits;
  return {
    cells: next,
    nextFocusIndex: Math.min(targetIndex + 1, length - 1),
  };
}

/**
 * Handles Backspace:
 * - Clears current cell if non-empty.
 * - Otherwise moves back to `index - 1` and clears that cell.
 */
export function applyOtpBackspace(
  cells: readonly string[],
  index: number,
  length = OTP_LENGTH
): OtpUpdateResult {
  const targetIndex = clampIndex(index, length);
  const next = normalizeCells(cells, length);

  if (next[targetIndex]) {
    next[targetIndex] = '';
    return { cells: next, nextFocusIndex: targetIndex };
  }

  if (targetIndex > 0) {
    next[targetIndex - 1] = '';
    return { cells: next, nextFocusIndex: targetIndex - 1 };
  }

  return { cells: next, nextFocusIndex: 0 };
}

export function applyOtpDelete(
  cells: readonly string[],
  index: number,
  length = OTP_LENGTH
): OtpUpdateResult {
  const targetIndex = clampIndex(index, length);
  const next = normalizeCells(cells, length);
  next[targetIndex] = '';
  return { cells: next, nextFocusIndex: targetIndex };
}

export function joinOtpCells(cells: readonly string[]): string {
  return cells.join('');
}

export function isOtpComplete(cells: readonly string[], length = OTP_LENGTH): boolean {
  return cells.length === length && cells.every((cell) => /^\d$/.test(cell));
}
