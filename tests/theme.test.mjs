import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { test } from 'node:test';
import { loadTs } from './loadTs.mjs';

const { readThemePreference, resolveTheme, THEME_STORAGE_KEY } = await loadTs('../src/core/theme/theme.ts');
const startup = await readFile(new URL('../public/theme-init.js', import.meta.url), 'utf8');

function initializeTheme(saved, systemDark, storageDisabled = false) {
  const classes = new Set(['light']);
  const root = {
    classList: { toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name) },
    style: {},
  };
  vm.runInNewContext(startup, {
    document: { documentElement: root },
    window: { matchMedia: () => ({ matches: systemDark }) },
    localStorage: { getItem: key => {
      assert.equal(key, THEME_STORAGE_KEY);
      if (storageDisabled) throw new Error('Storage disabled');
      return saved;
    } },
  });
  return { classes: [...classes], colorScheme: root.style.colorScheme };
}

test('before first paint, theme follows the system unless an explicit choice was saved', () => {
  assert.deepEqual(initializeTheme(null, true), { classes: ['dark'], colorScheme: 'dark' });
  assert.deepEqual(initializeTheme('dark', false), { classes: ['dark'], colorScheme: 'dark' });
  assert.deepEqual(initializeTheme('light', true), { classes: ['light'], colorScheme: 'light' });
  assert.deepEqual(initializeTheme(null, false), { classes: ['light'], colorScheme: 'light' });
});

test('invalid preferences and disabled storage fall back to the system theme', () => {
  assert.equal(initializeTheme('invalid', true).colorScheme, 'dark');
  assert.equal(initializeTheme(null, true, true).colorScheme, 'dark');
  assert.equal(initializeTheme(null, false, true).colorScheme, 'light');
});

test('runtime theme resolution agrees with startup and handles inaccessible storage', () => {
  for (const saved of ['dark', 'light', null, 'invalid']) {
    globalThis.localStorage = { getItem: () => saved };
    const preference = readThemePreference();
    for (const systemDark of [false, true]) {
      assert.equal(resolveTheme(preference, systemDark), initializeTheme(saved, systemDark).colorScheme);
    }
  }
  globalThis.localStorage = { getItem: () => { throw new Error('Storage disabled'); } };
  assert.equal(readThemePreference(), null);
});
