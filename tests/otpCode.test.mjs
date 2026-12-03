import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadTs } from './loadTs.mjs';

const {
  OTP_LENGTH,
  createEmptyOtpCells,
  extractDigits,
  applyOtpPaste,
  applyOtpInput,
  applyOtpBackspace,
  applyOtpDelete,
  joinOtpCells,
  isOtpComplete,
} = await loadTs('../src/core/auth/otpCode.ts');

test('createEmptyOtpCells creates 6 empty cells', () => {
  assert.deepEqual(createEmptyOtpCells(), ['', '', '', '', '', '']);
  assert.equal(OTP_LENGTH, 6);
});

test('extractDigits strips non-digit characters and preserves leading zeroes', () => {
  assert.equal(extractDigits('Ваш код - 004 209!'), '004209');
  assert.equal(extractDigits('abc'), '');
});

test('applyOtpInput writes a single digit and advances focus', () => {
  const step1 = applyOtpInput(createEmptyOtpCells(), 0, '7');
  assert.deepEqual(step1.cells, ['7', '', '', '', '', '']);
  assert.equal(step1.nextFocusIndex, 1);

  const last = applyOtpInput(['1', '2', '3', '4', '5', ''], 5, '9');
  assert.deepEqual(last.cells, ['1', '2', '3', '4', '5', '9']);
  assert.equal(last.nextFocusIndex, 5);
});

test('applyOtpInput ignores non-digits and clears on empty string', () => {
  const initial = ['1', '2', '', '', '', ''];
  const nonDigit = applyOtpInput(initial, 2, 'a');
  assert.deepEqual(nonDigit.cells, initial);
  assert.equal(nonDigit.nextFocusIndex, 2);

  const cleared = applyOtpInput(initial, 1, '');
  assert.deepEqual(cleared.cells, ['1', '', '', '', '', '']);
  assert.equal(cleared.nextFocusIndex, 1);
});

test('applyOtpPaste distributes full 6-digit code even when pasted into middle cell', () => {
  const result = applyOtpPaste(['9', '', '', '', '', ''], 3, '004209');
  assert.deepEqual(result.cells, ['0', '0', '4', '2', '0', '9']);
  assert.equal(result.nextFocusIndex, 5);
  assert.equal(joinOtpCells(result.cells), '004209');
  assert.equal(isOtpComplete(result.cells), true);
});

test('applyOtpPaste handles formatted email text and truncates extra digits', () => {
  const fromEmail = applyOtpPaste(createEmptyOtpCells(), 0, 'Ваш код - 482 910');
  assert.deepEqual(fromEmail.cells, ['4', '8', '2', '9', '1', '0']);

  const tooLong = applyOtpPaste(createEmptyOtpCells(), 0, '123456789');
  assert.deepEqual(tooLong.cells, ['1', '2', '3', '4', '5', '6']);
});

test('applyOtpPaste handles partial paste starting at target index', () => {
  const initial = ['1', '', '', '', '', '6'];
  const partial = applyOtpPaste(initial, 2, '78');
  assert.deepEqual(partial.cells, ['1', '', '7', '8', '', '6']);
  assert.equal(partial.nextFocusIndex, 4);
  assert.equal(isOtpComplete(partial.cells), false);
});

test('applyOtpInput distributes multi-digit autofill across cells', () => {
  const autofill = applyOtpInput(createEmptyOtpCells(), 0, '654321');
  assert.deepEqual(autofill.cells, ['6', '5', '4', '3', '2', '1']);
  assert.equal(autofill.nextFocusIndex, 5);
});

test('applyOtpBackspace clears filled cell first, then steps back', () => {
  const filled = applyOtpBackspace(['1', '2', '3', '', '', ''], 2);
  assert.deepEqual(filled.cells, ['1', '2', '', '', '', '']);
  assert.equal(filled.nextFocusIndex, 2);

  const emptyMiddle = applyOtpBackspace(['1', '2', '', '', '', ''], 2);
  assert.deepEqual(emptyMiddle.cells, ['1', '', '', '', '', '']);
  assert.equal(emptyMiddle.nextFocusIndex, 1);

  const emptyFirst = applyOtpBackspace(createEmptyOtpCells(), 0);
  assert.deepEqual(emptyFirst.cells, ['', '', '', '', '', '']);
  assert.equal(emptyFirst.nextFocusIndex, 0);
});

test('applyOtpDelete clears current cell without moving focus', () => {
  const deleted = applyOtpDelete(['1', '2', '3', '4', '5', '6'], 2);
  assert.deepEqual(deleted.cells, ['1', '2', '', '4', '5', '6']);
  assert.equal(deleted.nextFocusIndex, 2);
});
